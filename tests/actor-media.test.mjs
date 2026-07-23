import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { ActorMediaDatasetSchema, RejectedMediaDatasetSchema } from "../src/lib/media/schema.mjs";

const published = JSON.parse(await readFile(new URL("../data/media/actor-media.json", import.meta.url), "utf8"));
const rejected = JSON.parse(await readFile(new URL("../data/media/rejected-media.json", import.meta.url), "utf8"));

function fixtureFrom(record, id, hashCharacter = "a") {
  const fixture = structuredClone(record);
  fixture.id = id;
  fixture.actorIds = ["actor-lockbit"];
  fixture.eventIds = [];
  fixture.localPath = `/assets/media/derived/${id}-720.webp`;
  fixture.archivalOriginalPath = `data/media/originals/${id}/original.pdf`;
  fixture.contentHash = `sha256:${hashCharacter.repeat(64)}`;
  fixture.derivatives = [{
    path: fixture.localPath,
    width: 720,
    height: 932,
    format: "webp",
    contentHash: `sha256:${(hashCharacter === "a" ? "b" : "c").repeat(64)}`
  }];
  fixture.width = 720;
  fixture.height = 932;
  return fixture;
}

const advisory = published.media.find((record) => record.id === "media-cisa-akira-advisory");
const wanted = published.media.find((record) => record.id === "media-fbi-matveev-wanted");
const seizure = published.media.find((record) => record.id === "media-nca-lockbit-cronos-seizure");

test("production and rejection manifests validate with non-zero visual coverage", () => {
  const media = ActorMediaDatasetSchema.parse(published);
  const candidates = RejectedMediaDatasetSchema.parse(rejected);
  assert.equal(media.media.length, 12);
  assert.equal(media.fallbacks.length, 1);
  assert.equal(candidates.candidates.length, 4);
  assert.equal(media.fallbacks[0].fallbackType, "unknown-person");
  assert.equal(media.fallbacks[0].localPath, "/assets/media/fallback/unknown-person.png");
  assert.equal(media.fallbacks[0].format, "png");
  assert.equal(media.fallbacks[0].altText, "Neutral archive placeholder silhouette");
  assert.equal(media.fallbacks[0].attributionText, "No verified documentary image available.");
  assert(media.media.every((record) => record.aiGenerated === false && record.reviewStatus === "approved"));
});

test("media schema rejects legacy or additional visible fallback assets", () => {
  for (const mutate of [
    (fixture) => { fixture.fallbacks[0].fallbackType = "actor-monogram"; },
    (fixture) => { fixture.fallbacks[0].localPath = "/assets/media/fallback/unknown-person.svg"; },
    (fixture) => { fixture.fallbacks[0].format = "svg"; },
    (fixture) => { fixture.fallbacks.push(structuredClone(fixture.fallbacks[0])); }
  ]) {
    const fixture = structuredClone(published);
    mutate(fixture);
    assert.equal(ActorMediaDatasetSchema.safeParse(fixture).success, false);
  }
});

test("documentary-excerpt-reviewed is allowed without a Creative Commons label when review fields are complete", () => {
  const fixture = structuredClone(published);
  const record = fixtureFrom(advisory, "media-reviewed-excerpt");
  assert.equal(record.publicationStatus, "documentary-excerpt-reviewed");
  assert.match(record.license, /no blanket reuse license claimed/i);
  fixture.media.push(record);
  assert.equal(ActorMediaDatasetSchema.safeParse(fixture).success, true);
});

test("media schema fails closed for AI, rejected status, search thumbnails, active display formats, placeholders, and undeclared fields", () => {
  for (const mutate of [
    (record) => { record.aiGenerated = true; },
    (record) => { record.publicationStatus = "rejected"; },
    (record) => { record.originalUrl = "https://images.googleusercontent.com/thumb.jpg"; },
    (record) => { record.localPath = "/assets/media/derived/media-fixture.svg"; record.derivatives[0].path = record.localPath; },
    (record) => { record.license = "unknown"; },
    (record) => { record.humanReviewNotes = ""; },
    (record) => { record.generatedByAI = "fixture"; }
  ]) {
    const fixture = structuredClone(published);
    const record = fixtureFrom(advisory, "media-invalid-fixture");
    mutate(record);
    fixture.media.push(record);
    assert.equal(ActorMediaDatasetSchema.safeParse(fixture).success, false);
  }
});

test("identified-person media requires exact procedural status metadata and matching caption wording", () => {
  const validFixture = structuredClone(published);
  const validPerson = fixtureFrom(wanted, "media-person-fixture", "d");
  validFixture.media.push(validPerson);
  assert.equal(ActorMediaDatasetSchema.safeParse(validFixture).success, true);

  for (const mutate of [
    (record) => { record.personName = null; },
    (record) => { record.personStatus = null; },
    (record) => { record.statusAsOf = null; },
    (record) => { record.subjectType = "actor"; },
    (record) => { record.caption = "Official poster with no procedural wording."; }
  ]) {
    const fixture = structuredClone(published);
    const record = fixtureFrom(wanted, "media-invalid-person", "e");
    mutate(record);
    fixture.media.push(record);
    assert.equal(ActorMediaDatasetSchema.safeParse(fixture).success, false);
  }
});

test("a seizure banner must remain connected to a sourced event", () => {
  const fixture = structuredClone(published);
  const record = fixtureFrom(seizure, "media-invalid-seizure", "f");
  record.eventIds = [];
  fixture.media.push(record);
  assert.equal(ActorMediaDatasetSchema.safeParse(fixture).success, false);
});

test("approved records require traceability, captions, attribution, review basis, and hashes", () => {
  for (const field of [
    "caption",
    "altText",
    "publisher",
    "rightsStatement",
    "editorialReviewBasis",
    "inclusionRationale",
    "transformationNotes",
    "attributionText",
    "contentHash"
  ]) {
    const fixture = structuredClone(published);
    const record = fixtureFrom(advisory, `media-missing-${field.toLocaleLowerCase()}`);
    record[field] = "";
    fixture.media.push(record);
    assert.equal(ActorMediaDatasetSchema.safeParse(fixture).success, false, field);
  }
});
