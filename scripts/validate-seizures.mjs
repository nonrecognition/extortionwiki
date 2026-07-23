import {
  existsSync,
  lstatSync,
  readFileSync,
  readdirSync,
  realpathSync
} from "node:fs";
import { resolve, sep } from "node:path";
import {
  SeizedFyiUpstreamRecordSchema,
  SeizureCrosslinkSchema,
  SeizureDatasetSchema,
  SeizureImportReportSchema,
  SeizureReleasesSchema
} from "../src/lib/seizures/schema.mjs";
import {
  detectMediaType,
  normalizedDomain,
  requiresHighResolutionPoster,
  SEIZURE_POSTER_MAX_WIDTH,
  SEIZURE_THUMBNAIL_MAX_WIDTH,
  sha256
} from "./lib/seized-fyi-sync.mjs";

const root = process.cwd();
const canonicalRoot = realpathSync(root);
const failures = [];
const warnings = [];
const assert = (condition, message) => {
  if (!condition) failures.push(message);
};
const readJson = (path) => JSON.parse(readFileSync(resolve(root, path), "utf8"));
const rawBytes = readFileSync(resolve(root, "data/sources/seized-fyi/banners.json"));
let raw;
try {
  raw = JSON.parse(rawBytes.toString("utf8"));
} catch (error) {
  console.error(`Seizure validation failed: raw snapshot is not valid UTF-8 JSON: ${error.message}`);
  process.exit(1);
}

const datasetResult = SeizureDatasetSchema.safeParse(readJson("data/generated/seizure-banners.json"));
const reportResult = SeizureImportReportSchema.safeParse(readJson("data/generated/seized-fyi-import-report.json"));
const releasesResult = SeizureReleasesSchema.safeParse(readJson("data/generated/seized-fyi-releases.json"));
const crosslinksResult = SeizureCrosslinkSchema.safeParse(readJson("data/mappings/seizure-crosslinks.json"));
if (!datasetResult.success) failures.push(...datasetResult.error.issues.map((issue) => `dataset.${issue.path.join(".")}: ${issue.message}`));
if (!reportResult.success) failures.push(...reportResult.error.issues.map((issue) => `report.${issue.path.join(".")}: ${issue.message}`));
if (!releasesResult.success) failures.push(...releasesResult.error.issues.map((issue) => `releases.${issue.path.join(".")}: ${issue.message}`));
if (!crosslinksResult.success) failures.push(...crosslinksResult.error.issues.map((issue) => `crosslinks.${issue.path.join(".")}: ${issue.message}`));

function safeLocalFile(publicPath, label) {
  assert(typeof publicPath === "string" && publicPath.startsWith("/assets/seizures/"), `${label}: invalid local public path.`);
  if (typeof publicPath !== "string" || !publicPath.startsWith("/assets/seizures/")) return null;
  assert(!publicPath.includes("..") && !publicPath.includes("\\") && !/[\u0000-\u001f\u007f]/u.test(publicPath), `${label}: unsafe local path.`);
  const fullPath = resolve(root, "public", publicPath.slice(1));
  assert(fullPath.startsWith(`${resolve(root)}${sep}`), `${label}: path escapes project root.`);
  assert(existsSync(fullPath), `${label}: local file is missing: ${publicPath}`);
  if (!existsSync(fullPath)) return null;
  assert(!lstatSync(fullPath).isSymbolicLink(), `${label}: symlinked media is prohibited.`);
  const canonical = realpathSync(fullPath);
  assert(canonical.startsWith(`${canonicalRoot}${sep}`), `${label}: resolved file escapes project root.`);
  return readFileSync(fullPath);
}

function webpDimensions(bytes) {
  if (bytes.length < 30 || bytes.subarray(0, 4).toString("ascii") !== "RIFF" || bytes.subarray(8, 12).toString("ascii") !== "WEBP") return null;
  const kind = bytes.subarray(12, 16).toString("ascii");
  if (kind === "VP8 " && bytes[23] === 0x9d && bytes[24] === 0x01 && bytes[25] === 0x2a) {
    return { width: bytes.readUInt16LE(26) & 0x3fff, height: bytes.readUInt16LE(28) & 0x3fff };
  }
  if (kind === "VP8X") {
    return {
      width: 1 + bytes[24] + (bytes[25] << 8) + (bytes[26] << 16),
      height: 1 + bytes[27] + (bytes[28] << 8) + (bytes[29] << 16)
    };
  }
  if (kind === "VP8L" && bytes.length >= 25) {
    const bits = bytes.readUInt32LE(21);
    return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
  }
  return null;
}

if (datasetResult.success && reportResult.success && releasesResult.success && crosslinksResult.success) {
  const dataset = datasetResult.data;
  const report = reportResult.data;
  const releases = releasesResult.data;
  const crosslinks = crosslinksResult.data;
  const actors = readJson("data/lineage/actors.json").actors;
  const events = readJson("data/lineage/events.json").events;
  const sources = readJson("data/lineage/sources.json").sources;
  const actorIds = new Set(actors.map((actor) => actor.actorId));
  const eventIds = new Set(events.map((event) => event.id));
  const sourceIds = new Set(sources.map((source) => source.id));
  const normalizedById = new Map(dataset.records.map((record) => [record.upstreamId, record]));
  const validUpstreamIds = new Set();
  const malformedIndexes = new Set(report.malformed.map((item) => item.upstreamIndex));

  assert(Array.isArray(raw), "Raw snapshot root is not an array.");
  if (Array.isArray(raw)) {
    raw.forEach((candidate, index) => {
      const parsed = SeizedFyiUpstreamRecordSchema.safeParse(candidate);
      if (!parsed.success) {
        assert(malformedIndexes.has(index), `Raw record ${index} is malformed but absent from the import report.`);
        return;
      }
      const upstream = parsed.data;
      const upstreamId = upstream.filename.replace(/\.[^.]+$/u, "");
      validUpstreamIds.add(upstreamId);
      const record = normalizedById.get(upstreamId);
      assert(Boolean(record), `${upstreamId}: valid upstream record disappeared from normalized output.`);
      if (!record) return;
      assert(record.activeUpstream, `${upstreamId}: current upstream record is not active.`);
      assert(record.upstreamFilename === upstream.filename, `${upstreamId}: upstream filename changed.`);
      assert(record.upstreamName === upstream.name, `${upstreamId}: upstream name changed.`);
      assert(record.upstreamMediaType === upstream.mime, `${upstreamId}: upstream MIME declaration was not preserved.`);
      assert(record.width === upstream.width && record.height === upstream.height, `${upstreamId}: upstream dimensions changed.`);
      assert(record.upstreamFirstSeen === upstream.data.first_seen, `${upstreamId}: upstream timestamp changed.`);
      assert(record.seizureDate === upstream.data.first_seen.slice(0, 10), `${upstreamId}: seizure date derivation changed.`);
      assert(record.articleUrls.length === upstream.article_urls.length && record.articleUrls.every((url, urlIndex) => url === upstream.article_urls[urlIndex]), `${upstreamId}: article URL order or content changed.`);
      const expectedDomains = [];
      const seenDomains = new Set();
      for (const rawDomain of upstream.data.domains) {
        const normalized = normalizedDomain(rawDomain);
        if (seenDomains.has(normalized)) continue;
        seenDomains.add(normalized);
        expectedDomains.push({ raw: rawDomain, normalized });
      }
      assert(record.domainCount === expectedDomains.length, `${upstreamId}: unique per-record domain count changed.`);
      assert(record.affectedDomains.every((domain, domainIndex) =>
        domain.raw === expectedDomains[domainIndex]?.raw
        && domain.normalized === expectedDomains[domainIndex]?.normalized
      ), `${upstreamId}: raw or normalized domain value/order changed.`);
      assert(record.sourceContentType === (upstream.screenshot ? "text/html" : upstream.mime), `${upstreamId}: source content type does not reflect the upstream screenshot flag.`);
      assert(record.upstreamMediaUrl === `https://seized.fyi/b/${encodeURIComponent(upstream.filename)}`, `${upstreamId}: upstream media URL changed.`);
      assert(record.upstreamRecordUrl.startsWith("https://seized.fyi/"), `${upstreamId}: upstream record attribution URL is missing.`);
      assert(record.upstreamFingerprint === sha256(Buffer.from(JSON.stringify(upstream), "utf8")), `${upstreamId}: upstream metadata fingerprint mismatch.`);
    });
  }

  const activeRecords = dataset.records.filter((record) => record.activeUpstream);
  assert(validUpstreamIds.size === activeRecords.length, "Valid upstream and active normalized record counts differ.");
  assert(report.summary.upstreamRecords === raw.length, "Report upstream count differs from raw snapshot length.");
  assert(report.summary.upstreamRecords === report.summary.importedMetadata + report.summary.failed, "Import reconciliation does not equal imported metadata plus explicit failures.");
  assert(report.summary.importedMetadata === report.summary.locallyArchivedMedia + report.summary.metadataOnly, "Imported metadata does not equal locally archived plus metadata-only.");
  assert(report.malformed.length === report.summary.failed, "Malformed report entries do not equal failed record count.");
  assert(report.metadataOnly.length === report.summary.metadataOnly, "Metadata-only report list does not equal summary count.");
  assert(sha256(rawBytes) === dataset.source.rawSnapshotHash, "Raw banners.json hash mismatch.");
  assert(dataset.source.upstreamClaims.recordCount === raw.length, "Source claim record count mismatch.");
  const rawDomainCount = Array.isArray(raw)
    ? raw.reduce((total, candidate) => {
      const parsed = SeizedFyiUpstreamRecordSchema.safeParse(candidate);
      return total + (parsed.success ? parsed.data.data.domains.length : 0);
    }, 0)
    : 0;
  assert(dataset.source.upstreamClaims.domainCount === rawDomainCount, "Source claim raw domain count mismatch.");
  assert(dataset.source.reuseReview.databaseLicense === null && dataset.source.reuseReview.mediaLicense === null, "Absent upstream licenses must remain null.");
  assert(/no blanket media license/i.test(dataset.source.reuseReview.rightsStatement), "Rights statement omits the lack of a blanket media license.");
  assert(releases.releases[0]?.rawSnapshotHash === dataset.source.rawSnapshotHash, "Latest release does not match current raw snapshot.");

  let mismatchedMime = 0;
  for (const record of dataset.records) {
    const hasLocalMedia = Boolean(record.localOriginalPath && record.localPreviewPath);
    assert(record.evidenceStatus === "upstream-archival-record", `${record.id}: invalid evidence status.`);
    assert(record.rightsStatus === (hasLocalMedia ? "documentary-archive-reviewed" : "metadata-only"), `${record.id}: rights/archive status mismatch.`);
    assert(record.path === `/seizures/${record.upstreamId}/`, `${record.id}: unstable generated route.`);
    assert(record.affectedDomains.every((domain) => domain.normalized.length > 0), `${record.id}: empty normalized domain.`);
    assert(!record.affectedDomains.some((domain) => /[\u0000-\u001f\u007f]/u.test(domain.normalized)), `${record.id}: normalized domain contains control characters.`);
    assert(record.affectedDomains.every((domain) => domain.isOnion === domain.normalized.endsWith(".onion")), `${record.id}: onion classification mismatch.`);
    assert(record.category !== null || record.categoryBasis === null, `${record.id}: unclassified record has an unsupported category basis.`);
    assert(record.officialSources.length + record.secondarySources.length === record.articleUrls.length, `${record.id}: upstream article URLs were not fully partitioned.`);
    assert(record.agencies.every((agency) => record.officialSources.some((source) => source.url === agency.sourceUrl && source.publisher === agency.name)), `${record.id}: agency enrichment lacks its official upstream source.`);
    assert(
      ![record.localOriginalPath, record.localPreviewPath, record.localPosterPath].some((path) => /^https?:/iu.test(path ?? "")),
      `${record.id}: remote hotlink in local path.`
    );
    assert(
      ![record.localOriginalPath, record.localPreviewPath, record.localPosterPath].some((path) => /\.svg$/iu.test(path ?? "")),
      `${record.id}: unsafe SVG entered seizure media.`
    );

    if (hasLocalMedia) {
      const original = safeLocalFile(record.localOriginalPath, record.id);
      const preview = safeLocalFile(record.localPreviewPath, record.id);
      const requiresPoster = requiresHighResolutionPoster(record.mediaType);
      assert(
        !requiresPoster || Boolean(record.localPosterPath && record.posterHash && record.posterWidth && record.posterHeight),
        `${record.id}: animated or video media lacks a high-resolution static poster.`
      );
      if (original) {
        assert(sha256(original) === record.contentHash, `${record.id}: original hash mismatch.`);
        assert(original.length === record.byteLength, `${record.id}: original byte length mismatch.`);
        const detected = detectMediaType(original);
        assert(detected === record.mediaType, `${record.id}: detected MIME differs from normalized MIME.`);
        assert(detected !== "text/html", `${record.id}: active HTML entered public assets.`);
        if (record.mediaType !== record.upstreamMediaType) {
          mismatchedMime += 1;
          assert(record.notes.some((note) => /Upstream declares .*byte-signature inspection identifies/iu.test(note)), `${record.id}: MIME mismatch lacks an explicit note.`);
        }
      }
      if (preview) {
        assert(sha256(preview) === record.previewHash, `${record.id}: preview hash mismatch.`);
        const dimensions = webpDimensions(preview);
        assert(Boolean(dimensions), `${record.id}: preview is not a safe WebP.`);
        if (dimensions) {
          assert(dimensions.width === record.previewWidth && dimensions.height === record.previewHeight, `${record.id}: preview dimensions mismatch.`);
          assert(dimensions.width <= SEIZURE_THUMBNAIL_MAX_WIDTH, `${record.id}: preview exceeds the thumbnail width policy.`);
        }
      }
      if (record.localPosterPath) {
        const poster = safeLocalFile(record.localPosterPath, `${record.id} poster`);
        assert(requiresPoster, `${record.id}: static media has an unnecessary high-resolution poster.`);
        if (poster) {
          assert(sha256(poster) === record.posterHash, `${record.id}: poster hash mismatch.`);
          const dimensions = webpDimensions(poster);
          assert(Boolean(dimensions), `${record.id}: poster is not a safe WebP.`);
          if (dimensions) {
            assert(dimensions.width === record.posterWidth && dimensions.height === record.posterHeight, `${record.id}: poster dimensions mismatch.`);
            assert(dimensions.width <= SEIZURE_POSTER_MAX_WIDTH, `${record.id}: poster exceeds the high-resolution width policy.`);
            assert(dimensions.width >= record.previewWidth, `${record.id}: high-resolution poster is smaller than its thumbnail.`);
          }
        }
      }
    } else {
      assert(Boolean(record.metadataOnlyReason), `${record.id}: metadata-only record lacks a reason.`);
    }
    if (record.sourceContentType === "text/html") {
      assert(record.isScreenshot, `${record.id}: HTML-page classification lacks the upstream screenshot flag.`);
      assert(!record.localOriginalPath?.endsWith(".html"), `${record.id}: active HTML is publicly served.`);
    }
  }

  for (const mapping of crosslinks.mappings) {
    assert(normalizedById.has(mapping.upstreamId), `${mapping.upstreamId}: crosslink references no retained archive record.`);
    mapping.actorIds.forEach((id) => assert(actorIds.has(id), `${mapping.upstreamId}: unknown actor mapping ${id}.`));
    mapping.lineageEventIds.forEach((id) => assert(eventIds.has(id), `${mapping.upstreamId}: unknown lineage event mapping ${id}.`));
    mapping.sourceIds.forEach((id) => assert(sourceIds.has(id), `${mapping.upstreamId}: unknown evidence source mapping ${id}.`));
    const record = normalizedById.get(mapping.upstreamId);
    assert(record?.category === mapping.category, `${mapping.upstreamId}: normalized category differs from explicit mapping.`);
    assert(record?.categoryBasis?.includes(mapping.rationale), `${mapping.upstreamId}: normalized category basis omits the reviewed mapping rationale.`);
    assert(JSON.stringify(record?.relatedActorIds) === JSON.stringify(mapping.actorIds), `${mapping.upstreamId}: normalized actor links differ from explicit mapping.`);
    assert(JSON.stringify(record?.relatedLineageEventIds) === JSON.stringify(mapping.lineageEventIds), `${mapping.upstreamId}: normalized event links differ from explicit mapping.`);
  }

  const domainIndex = readJson("public/assets/data/seizure-domains.json");
  assert(domainIndex.snapshotAt === dataset.source.snapshotAt, "Browser domain index uses a different snapshot.");
  assert(domainIndex.records.length === dataset.records.length, "Browser domain index does not retain every published current and historical record.");
  assert(
    domainIndex.records
      .filter((record) => record.activeUpstream)
      .reduce((total, record) => total + record.domains.length, 0)
      === dataset.statistics.associatedDomains,
    "Browser domain index current-snapshot domain count mismatch."
  );
  assert(!JSON.stringify(domainIndex).match(/<script|javascript:/iu), "Browser domain index contains active markup.");

  const originalFiles = readdirSync(resolve(root, "public/assets/seizures/original"));
  const previewFiles = readdirSync(resolve(root, "public/assets/seizures/derived"));
  assert(originalFiles.length === dataset.records.filter((record) => record.localOriginalPath).length, "Original asset directory contains missing or orphaned files.");
  assert(
    previewFiles.length === dataset.records.filter((record) => record.localPreviewPath).length
      + dataset.records.filter((record) => record.localPosterPath).length,
    "Derived asset directory contains missing or orphaned files."
  );
  assert(mismatchedMime === dataset.records.filter((record) => record.localOriginalPath && record.mediaType !== record.upstreamMediaType).length, "MIME mismatch accounting failed.");
  warnings.push(`${mismatchedMime} upstream MIME/extension declarations differ from byte signatures; both values are preserved.`);
}

if (failures.length > 0) {
  console.error(`Seizure-banner validation failed with ${failures.length} issue(s):`);
  failures.forEach((failure) => console.error(`- ${failure}`));
  process.exit(1);
}

const dataset = datasetResult.data;
console.log(`Seizure-banner validation passed: ${dataset.statistics.upstreamRecords} upstream record(s), ${dataset.statistics.importedMetadata} metadata record(s), ${dataset.statistics.locallyArchivedMedia} local media record(s), ${dataset.records.filter((record) => record.localPosterPath).length} high-resolution poster(s), ${dataset.statistics.metadataOnly} metadata-only, ${dataset.statistics.failed} failed, ${dataset.statistics.associatedDomains} associated domain(s), ${Object.keys(dataset.statistics.mediaTypes).length} detected media type(s); reconciliation, raw snapshot, paths, byte signatures, hashes, previews, posters, attribution, HTML safety, optional crosslinks, and no-topic-filter policy verified.`);
warnings.forEach((warning) => console.log(`Warning: ${warning}`));
