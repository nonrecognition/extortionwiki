import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import {
  buildRansomwareNotesDataset,
  decodeNoteBuffer,
  isSafeRelativePath,
  normalizeNoteSearchText
} from "../scripts/lib/ransomware-notes-sync.mjs";
import { RansomwareNotesDatasetSchema } from "../src/lib/ransomware-notes-schema.mjs";
import {
  NOTE_FAMILY_TO_NEGOTIATION_ACTOR,
  negotiationActorSlugForNoteFamily,
  noteFamilySlugForNegotiationActor
} from "../src/lib/corpus-links.mjs";

const COMMIT = "a".repeat(40);
const SNAPSHOT_AT = "2026-01-02T03:04:05.000Z";
const IMPORTED_AT = "2026-01-03T04:05:06.000Z";

async function writeFixture() {
  const root = await mkdtemp(join(tmpdir(), "extortion-notes-test-"));
  const outside = await mkdtemp(join(tmpdir(), "extortion-notes-outside-"));
  await writeFile(join(root, "LICENSE"), "MIT License\n\nCopyright (c) 2022 Zscaler ThreatLabz\n", "utf8");
  await writeFile(join(root, "README.md"), "Fixture repository\n", "utf8");
  await mkdir(join(root, "solo"));
  await mkdir(join(root, "multi"));
  await mkdir(join(root, "broken"));

  const longAddress = "1" + "A".repeat(96);
  const soloText = [
    "README",
    "",
    "Visit http://example.invalid/payment only from an isolated system.",
    "Mirror: examplehiddenservice.onion",
    "Address: " + longAddress
  ].join("\n");
  const htmlText = [
    "<!doctype html>",
    "<html><head><style>body{background:url(https://tracker.invalid/x)}</style>",
    "<script>window.evil = true</script></head>",
    "<body onload=\"steal()\"><form action=\"https://tracker.invalid/pay\"><input></form>",
    "<img src=\"https://tracker.invalid/pixel\">Pay using https://pay.invalid/</body></html>"
  ].join("\n");

  await writeFile(join(root, "solo", "README.txt"), soloText, "utf8");
  await writeFile(join(root, "multi", "first.txt"), "First note\r\nSecond paragraph\r\n", "utf8");
  await writeFile(join(root, "multi", "second.html"), htmlText, "utf8");
  await writeFile(join(root, "broken", "empty.txt"), "", "utf8");
  await writeFile(join(root, "broken", "blob.pdf"), Buffer.from("%PDF fixture"), undefined);
  await writeFile(join(root, "broken", "oversized.txt"), Buffer.alloc(2048, 0x41), undefined);
  await writeFile(join(root, "broken", "legacy.txt"), Buffer.from([0x93, 0x4c, 0x65, 0x67, 0x61, 0x63, 0x79, 0x94]), undefined);
  await writeFile(join(outside, "outside.txt"), "outside", "utf8");
  await symlink(join(outside, "outside.txt"), join(root, "broken", "outside-link.txt"));

  return { root, outside, soloText, htmlText, longAddress };
}

async function buildFixture() {
  const fixture = await writeFixture();
  const result = await buildRansomwareNotesDataset({
    sourceRoot: fixture.root,
    commit: COMMIT,
    snapshotAt: SNAPSHOT_AT,
    importedAt: IMPORTED_AT,
    maxBytes: 1024
  });
  return { ...fixture, result };
}

test("fixture imports one-note and multi-note families while reporting every rejected file", async (t) => {
  const fixture = await buildFixture();
  t.after(async () => {
    await rm(fixture.root, { recursive: true, force: true });
    await rm(fixture.outside, { recursive: true, force: true });
  });

  const { dataset, report } = fixture.result;
  const solo = dataset.families.find((family) => family.slug === "solo");
  const multi = dataset.families.find((family) => family.slug === "multi");
  assert.equal(solo?.supportedFiles, 1);
  assert.equal(multi?.supportedFiles, 2);
  assert.equal(dataset.statistics.notes, 4);
  assert.equal(report.summary.skipped, 4);
  assert.equal(report.summary.warnings, 1);

  const codes = new Set(dataset.issues.map((issue) => issue.code));
  assert(codes.has("empty-file"));
  assert(codes.has("unsupported-format"));
  assert(codes.has("oversized-file"));
  assert(codes.has("symlink-outside-root"));
  assert(codes.has("non-utf8-decoding"));
});

test("plain text, URLs, onion addresses, long values, and HTML source are preserved", async (t) => {
  const fixture = await buildFixture();
  t.after(async () => {
    await rm(fixture.root, { recursive: true, force: true });
    await rm(fixture.outside, { recursive: true, force: true });
  });

  const solo = fixture.result.dataset.notes.find((note) => note.filename === "README.txt");
  const html = fixture.result.dataset.notes.find((note) => note.filename === "second.html");
  const crlf = fixture.result.dataset.notes.find((note) => note.filename === "first.txt");
  assert.equal(solo?.rawContent, fixture.soloText);
  assert(solo?.rawContent.includes("examplehiddenservice.onion"));
  assert(solo?.rawContent.includes(fixture.longAddress));
  assert.equal(html?.rawContent, fixture.htmlText);
  assert.equal(html?.format, "html");
  assert(!html?.normalizedSearchText.includes("window.evil"));
  assert(!html?.normalizedSearchText.includes("body{background"));
  assert(html?.normalizedSearchText.includes("Pay using https://pay.invalid/"));
  assert.equal(crlf?.rawContent, "First note\r\nSecond paragraph\r\n");
});

test("invalid UTF-8 is decoded deterministically without changing the source-byte hash", () => {
  const source = Buffer.from([0x93, 0x54, 0x65, 0x73, 0x74, 0x94]);
  const decoded = decodeNoteBuffer(source);
  assert.equal(decoded.encoding, "windows-1252");
  assert(decoded.warning);
  assert.equal(decoded.text, "“Test”");

  const apostrophe = decodeNoteBuffer(Buffer.from([0x63, 0x61, 0x6e, 0x92, 0x74]));
  assert.equal(apostrophe.encoding, "windows-1252");
  assert.equal(apostrophe.text, "can’t");
});

test("unsafe relative paths are rejected", () => {
  assert.equal(isSafeRelativePath("family/note.txt"), true);
  assert.equal(isSafeRelativePath("../note.txt"), false);
  assert.equal(isSafeRelativePath("/absolute/note.txt"), false);
  assert.equal(isSafeRelativePath("family/../../note.txt"), false);
  assert.equal(isSafeRelativePath("family/note\u0000.txt"), false);
});

test("schema rejects duplicate identifiers, slugs, source paths, routes, and missing family names", async (t) => {
  const fixture = await buildFixture();
  t.after(async () => {
    await rm(fixture.root, { recursive: true, force: true });
    await rm(fixture.outside, { recursive: true, force: true });
  });

  const duplicate = structuredClone(fixture.result.dataset);
  duplicate.notes.push(structuredClone(duplicate.notes[0]));
  duplicate.statistics.notes += 1;
  duplicate.statistics.supportedFiles += 1;
  duplicate.statistics.filesDiscovered += 1;
  const duplicateResult = RansomwareNotesDatasetSchema.safeParse(duplicate);
  assert.equal(duplicateResult.success, false);
  if (!duplicateResult.success) {
    const messages = duplicateResult.error.issues.map((issue) => issue.message).join("\n");
    assert.match(messages, /Duplicate note ID/);
    assert.match(messages, /Duplicate note route slug/);
    assert.match(messages, /Duplicate note source path/);
    assert.match(messages, /Duplicate note route/);
  }

  const missingFamily = structuredClone(fixture.result.dataset);
  missingFamily.families[0].name = "";
  assert.equal(RansomwareNotesDatasetSchema.safeParse(missingFamily).success, false);
});

test("generated IDs and routes remain stable for identical source and metadata", async (t) => {
  const fixture = await writeFixture();
  t.after(async () => {
    await rm(fixture.root, { recursive: true, force: true });
    await rm(fixture.outside, { recursive: true, force: true });
  });

  const options = {
    sourceRoot: fixture.root,
    commit: COMMIT,
    snapshotAt: SNAPSHOT_AT,
    importedAt: IMPORTED_AT,
    maxBytes: 1024
  };
  const first = await buildRansomwareNotesDataset(options);
  const second = await buildRansomwareNotesDataset(options);
  assert.deepEqual(
    first.dataset.notes.map(({ id, path, sourcePath, contentHash }) => ({ id, path, sourcePath, contentHash })),
    second.dataset.notes.map(({ id, path, sourcePath, contentHash }) => ({ id, path, sourcePath, contentHash }))
  );
  assert.deepEqual(
    first.dataset.families.map(({ slug, path }) => ({ slug, path })),
    second.dataset.families.map(({ slug, path }) => ({ slug, path }))
  );
});

test("HTML normalization is derived plain text and never rewrites raw input", () => {
  const raw = "<script>alert(1)</script><p>Pay&nbsp;now at test.onion</p>\u0000";
  const normalized = normalizeNoteSearchText(raw, "html", "Example", "note.html");
  assert(!normalized.includes("alert(1)"));
  assert(!normalized.includes("\u0000"));
  assert(normalized.includes("Pay now at test.onion"));
  assert(raw.endsWith("\u0000"));
});

test("cross-corpus relationships are explicit, reversible, and target existing snapshot labels", async () => {
  assert.equal(negotiationActorSlugForNoteFamily("lockbit"), "lockbit3-0");
  assert.equal(noteFamilySlugForNegotiationActor("lockbit3-0"), "lockbit");
  assert.equal(negotiationActorSlugForNoteFamily("not-mapped"), null);

  const generated = JSON.parse(await readFile(new URL("../data/generated/ransomware-notes.json", import.meta.url), "utf8"));
  const familySlugs = new Set(generated.families.map((family) => family.slug));
  const chatIndex = JSON.parse(await readFile(new URL("../chat_index.json", import.meta.url), "utf8"));
  const actorSlugs = new Set(Object.keys(chatIndex.groups).map((name) =>
    name.normalize("NFKD").toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80)
  ));

  for (const [familySlug, actorSlug] of Object.entries(NOTE_FAMILY_TO_NEGOTIATION_ACTOR)) {
    assert(familySlugs.has(familySlug), "missing mapped note family " + familySlug);
    assert(actorSlugs.has(actorSlug), "missing mapped negotiation actor " + actorSlug);
    assert.equal(noteFamilySlugForNegotiationActor(actorSlug), familySlug);
  }
});
