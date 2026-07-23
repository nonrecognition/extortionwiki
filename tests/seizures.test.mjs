import test from "node:test";
import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  SeizedFyiUpstreamRecordSchema,
  SeizedFyiSnapshotSchema,
  SeizureDatasetSchema,
  SeizureRecordSchema
} from "../src/lib/seizures/schema.mjs";
import {
  classifySnapshotChanges,
  detectMediaType,
  MAX_SEIZED_FYI_JSON_BYTES,
  normalizedDomain,
  assertSafeWriteTarget,
  synchronizeSeizedFyi,
  upstreamIdForFilename
} from "../scripts/lib/seized-fyi-sync.mjs";

const readJson = async (relativePath) => JSON.parse(await readFile(new URL(relativePath, import.meta.url), "utf8"));
const raw = await readJson("../data/sources/seized-fyi/banners.json");
const dataset = await readJson("../data/generated/seizure-banners.json");
const report = await readJson("../data/generated/seized-fyi-import-report.json");
const crosslinks = await readJson("../data/mappings/seizure-crosslinks.json");
const domainIndex = await readJson("../public/assets/data/seizure-domains.json");
const parsedDataset = SeizureDatasetSchema.parse(dataset);
const activeRecords = parsedDataset.records.filter((record) => record.activeUpstream);

test("complete upstream snapshot and normalized dataset reconcile without a topic filter", () => {
  const upstream = SeizedFyiSnapshotSchema.parse(raw);
  assert.equal(upstream.length, dataset.statistics.upstreamRecords);
  assert.equal(activeRecords.length, upstream.length);
  assert.equal(report.summary.importedMetadata + report.summary.failed, upstream.length);
  assert.equal(report.summary.locallyArchivedMedia + report.summary.metadataOnly, report.summary.importedMetadata);
  assert.equal(activeRecords.reduce((total, record) => total + record.domainCount, 0), dataset.statistics.associatedDomains);
  assert.equal(domainIndex.records.reduce((total, record) => total + record.domains.length, 0), dataset.statistics.associatedDomains);
  assert(domainIndex.records.every((record) => record.activeUpstream === true));
  assert.equal(dataset.statistics.categories.unclassified + dataset.statistics.categories.ransomware, activeRecords.length);
  assert.equal(dataset.statistics.categories.unclassified, 275);
});

test("all discovered raster, animation, and video formats have archived examples", async () => {
  const expectedTypes = ["image/png", "image/jpeg", "image/webp", "image/gif", "video/mp4", "video/webm"];
  assert.deepEqual(Object.keys(dataset.statistics.mediaTypes).sort(), expectedTypes.sort());

  for (const mediaType of expectedTypes) {
    const record = activeRecords.find((candidate) => candidate.mediaType === mediaType);
    assert(record?.localOriginalPath, `${mediaType} fixture is missing`);
    const bytes = await readFile(new URL(`../public${record.localOriginalPath}`, import.meta.url));
    assert.equal(detectMediaType(bytes), mediaType);
  }
});

test("animated images and videos have local high-resolution static posters", async () => {
  const animatedRecords = activeRecords.filter((record) =>
    record.mediaType === "image/gif"
    || record.mediaType === "video/mp4"
    || record.mediaType === "video/webm"
  );
  assert.equal(animatedRecords.length, 38);
  for (const record of animatedRecords) {
    assert(record.localPosterPath, `${record.id}: high-resolution poster path is missing`);
    assert(record.posterHash, `${record.id}: high-resolution poster hash is missing`);
    assert(record.posterWidth >= record.previewWidth, `${record.id}: poster is smaller than its thumbnail`);
    assert(record.posterWidth <= 1920, `${record.id}: poster exceeds the width policy`);
    const bytes = await readFile(new URL(`../public${record.localPosterPath}`, import.meta.url));
    assert.equal(detectMediaType(bytes), "image/webp");
  }
});

test("HTML seizure pages are represented only by inert upstream screenshots", async () => {
  const htmlCaptures = activeRecords.filter((record) => record.sourceContentType === "text/html");
  assert.equal(htmlCaptures.length, 34);
  for (const record of htmlCaptures) {
    assert.equal(record.isScreenshot, true);
    assert(record.localOriginalPath);
    assert(!record.localOriginalPath.endsWith(".html"));
    const bytes = await readFile(new URL(`../public${record.localOriginalPath}`, import.meta.url));
    assert.notEqual(detectMediaType(bytes), "text/html");
    assert.match(record.notes.join(" "), /no active upstream HTML is embedded/i);
  }
});

test("domain preservation covers single, large, onion, earliest, and latest records", () => {
  assert(activeRecords.some((record) => record.domainCount === 1));
  assert(activeRecords.some((record) => record.domainCount > 100));
  assert(activeRecords.some((record) => record.affectedDomains.some((domain) => domain.isOnion)));
  assert(activeRecords.some((record) => record.seizureDate === dataset.statistics.earliestRecord));
  assert(activeRecords.some((record) => record.seizureDate === dataset.statistics.latestRecord));
  assert(activeRecords.every((record) => new Set(record.affectedDomains.map((domain) => domain.normalized)).size === record.domainCount));
  assert.equal(normalizedDomain(" EXAMPLE.COM. "), "example.com");
});

test("metadata-only records require an exact reason and valid accounting fields", () => {
  const fixture = structuredClone(activeRecords[0]);
  fixture.localOriginalPath = null;
  fixture.localPreviewPath = null;
  fixture.contentHash = null;
  fixture.byteLength = null;
  fixture.previewHash = null;
  fixture.previewWidth = null;
  fixture.previewHeight = null;
  fixture.localPosterPath = null;
  fixture.posterHash = null;
  fixture.posterWidth = null;
  fixture.posterHeight = null;
  fixture.rightsStatus = "metadata-only";
  fixture.archiveStatus = "metadata-only";
  fixture.metadataOnlyReason = "Upstream media was unavailable during the synchronization fixture.";
  assert.equal(SeizureRecordSchema.safeParse(fixture).success, true);
  fixture.metadataOnlyReason = null;
  assert.equal(SeizureRecordSchema.safeParse(fixture).success, false);
});

test("malformed upstream records and unsafe filenames fail closed", () => {
  const valid = structuredClone(raw[0]);
  assert.equal(SeizedFyiUpstreamRecordSchema.safeParse(valid).success, true);

  for (const mutate of [
    (record) => { record.filename = "../escape.png"; },
    (record) => { record.filename = "not-a-stable-id.png"; },
    (record) => { record.name = ""; },
    (record) => { record.name = "   "; },
    (record) => { record.width = 0; },
    (record) => { record.width = 100_001; },
    (record) => { record.mime = "image/svg+xml"; },
    (record) => { record.article_urls = ["javascript:alert(1)"]; },
    (record) => { record.data.domains = []; },
    (record) => { record.data.first_seen = "not-a-date"; },
    (record) => { record.data.first_seen = "2026-02-31T12:00:00"; },
    (record) => { record.unexpected = true; }
  ]) {
    const fixture = structuredClone(valid);
    mutate(fixture);
    assert.equal(SeizedFyiUpstreamRecordSchema.safeParse(fixture).success, false);
  }
});

test("oversized structured snapshots fail before parsing or media requests", async () => {
  await assert.rejects(
    synchronizeSeizedFyi({
      projectRoot: process.cwd(),
      rawBytes: Buffer.alloc(MAX_SEIZED_FYI_JSON_BYTES + 1),
      importedAt: "2026-07-23T00:00:00.000Z",
      snapshotAt: "2026-07-23T00:00:00.000Z",
      fetchImpl: () => {
        throw new Error("media fetch must not run");
      }
    }),
    /banners\.json exceeds/
  );
});

test("synchronization refuses parent-directory and file symlinks outside the project", async (context) => {
  const temporaryRoot = await mkdtemp(join(tmpdir(), "seizure-sync-test-"));
  const projectRoot = join(temporaryRoot, "project");
  const outside = join(temporaryRoot, "outside");
  await mkdir(projectRoot);
  await mkdir(outside);
  context.after(() => rm(temporaryRoot, { recursive: true, force: true }));

  await symlink(outside, join(projectRoot, "linked-parent"));
  await assert.rejects(
    assertSafeWriteTarget(projectRoot, join(projectRoot, "linked-parent", "asset.png")),
    /outside the project root/
  );

  const ordinaryDirectory = join(projectRoot, "ordinary");
  await mkdir(ordinaryDirectory);
  const outsideFile = join(outside, "asset.png");
  await writeFile(outsideFile, "outside");
  await symlink(outsideFile, join(ordinaryDirectory, "asset.png"));
  await assert.rejects(
    assertSafeWriteTarget(projectRoot, join(ordinaryDirectory, "asset.png")),
    /overwrite a symlink/
  );
});

test("duplicate routes, IDs, and source paths are rejected by the normalized schema", () => {
  const fixture = structuredClone(dataset);
  fixture.records.push(structuredClone(fixture.records[0]));
  assert.equal(SeizureDatasetSchema.safeParse(fixture).success, false);
});

test("incremental comparison reports additions, changes, removals, and unchanged records", () => {
  const previousA = structuredClone(activeRecords[0]);
  const previousB = structuredClone(activeRecords[1]);
  const unchanged = structuredClone(previousA);
  const changed = structuredClone(previousB);
  changed.contentHash = `sha256:${"f".repeat(64)}`;
  const added = structuredClone(activeRecords[2]);

  const changes = classifySnapshotChanges([unchanged, changed, added], [previousA, previousB, activeRecords[3]]);
  assert.deepEqual(changes.new, [added.upstreamId]);
  assert.deepEqual(changes.changed, [changed.upstreamId]);
  assert.deepEqual(changes.unchanged, [unchanged.upstreamId]);
  assert.deepEqual(changes.removedUpstream, [activeRecords[3].upstreamId]);
});

test("removed upstream records retain static detail and export route generation", async () => {
  const [detailRoute, jsonRoute, csvRoute, textRoute, loader] = await Promise.all([
    readFile(new URL("../src/pages/seizures/[record]/index.astro", import.meta.url), "utf8"),
    readFile(new URL("../src/pages/seizures/[record]/domains.json.ts", import.meta.url), "utf8"),
    readFile(new URL("../src/pages/seizures/[record]/domains.csv.ts", import.meta.url), "utf8"),
    readFile(new URL("../src/pages/seizures/[record]/domains.txt.ts", import.meta.url), "utf8"),
    readFile(new URL("../src/lib/seizures/load.ts", import.meta.url), "utf8")
  ]);
  assert.match(loader, /getPublishedSeizureRecords/);
  for (const source of [detailRoute, jsonRoute, csvRoute, textRoute]) {
    assert.match(source, /getPublishedSeizureRecords\(\)\.map/);
    assert.doesNotMatch(source, /getActiveSeizureRecords\(\)\.map/);
  }
  assert.match(detailRoute, /Removed from current upstream snapshot/);
});

test("stable routes derive from upstream IDs rather than mutable titles", () => {
  for (const record of activeRecords) {
    assert.equal(upstreamIdForFilename(record.upstreamFilename), record.upstreamId);
    assert.equal(record.slug, record.upstreamId);
    assert.equal(record.path, `/seizures/${record.upstreamId}/`);
  }
});

test("actor enrichment is explicit and unrelated records remain independently published", () => {
  assert.equal(crosslinks.mappings.length, 1);
  const mapping = crosslinks.mappings[0];
  assert.deepEqual(mapping.actorIds, ["actor-hive"]);
  assert.deepEqual(mapping.lineageEventIds, ["event-hive-infrastructure-seized"]);
  const mapped = activeRecords.find((record) => record.upstreamId === mapping.upstreamId);
  assert.deepEqual(mapped?.relatedActorIds, mapping.actorIds);
  assert(activeRecords.filter((record) => record.relatedActorIds.length === 0).length > 250);
});

test("browser renderers use local data, bounded pagination, and safe DOM APIs", async () => {
  const [domainBrowser, recordLoader, searchClient, source, mediaRenderer, pageStyles] = await Promise.all([
    readFile(new URL("../public/scripts/seizure-domains.js", import.meta.url), "utf8"),
    readFile(new URL("../public/scripts/seizure-record.js", import.meta.url), "utf8"),
    readFile(new URL("../public/scripts/search.js", import.meta.url), "utf8"),
    readFile(new URL("../scripts/lib/seized-fyi-sync.mjs", import.meta.url), "utf8"),
    readFile(new URL("../src/components/SeizureMedia.astro", import.meta.url), "utf8"),
    readFile(new URL("../src/styles/pages.css", import.meta.url), "utf8")
  ]);
  assert.match(domainBrowser, /const pageSize = 100/);
  assert.match(domainBrowser, /textContent/);
  assert.match(domainBrowser, /\/assets\/data\/seizure-domains\.json/);
  assert.match(recordLoader, /textContent/);
  assert.match(recordLoader, /parsed\.origin !== location\.origin/);
  assert.match(searchClient, /Seizure banner/);
  assert.doesNotMatch(`${domainBrowser}\n${recordLoader}`, /innerHTML|insertAdjacentHTML/);
  assert.doesNotMatch(source, /ransomwareAllowlist|actorAllowlist|topicFilter/);
  assert.match(source, /representativeFrame \? \["thumbnail=100"\]/);
  assert.match(mediaRenderer, /useFullResolutionImage = detailed && !video && !animated/);
  assert.match(mediaRenderer, /useHighResolutionPoster = detailed && \(video \|\| animated\)/);
  assert.match(mediaRenderer, /record\.localPreviewPath[\s\S]*record\.localOriginalPath/);
  assert.match(mediaRenderer, /srcset=\{imageSrcset\}/);
  assert.match(pageStyles, /\.seizure-media--detailed \.seizure-media__asset\s*\{[\s\S]*width: auto;[\s\S]*max-width: 100%;[\s\S]*aspect-ratio: auto;/);
});
