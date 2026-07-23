import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { LineageDatasetSchema } from "../src/lib/lineage/schema.mjs";

const readJson = async (relativePath) => JSON.parse(await readFile(new URL(relativePath, import.meta.url), "utf8"));
const actors = await readJson("../data/lineage/actors.json");
const relationships = await readJson("../data/lineage/relationships.json");
const events = await readJson("../data/lineage/events.json");
const sources = await readJson("../data/lineage/sources.json");
const mitre = await readJson("../data/mappings/mitre-actors.json");
const mitreEnrichment = await readJson("../data/generated/mitre-lineage.json");
const source = {
  schemaVersion: 1,
  actors: actors.actors,
  relationships: relationships.relationships,
  events: events.events,
  sources: sources.sources,
  mitre,
  mitreEnrichment
};

test("lineage snapshot validates with unique, source-linked records", () => {
  const parsed = LineageDatasetSchema.parse(source);
  assert(parsed.actors.length > 0);
  assert(parsed.relationships.every((relationship) => relationship.evidence.length > 0 && relationship.sourceIds.length > 0));
  assert(parsed.events.every((event) => event.sourceIds.length > 0));
  assert(parsed.actors.every((actor) => actor.aliases.every((alias) => alias.sourceIds.length > 0)));
});

test("conditional attribution remains conditional", () => {
  const darkside = relationships.relationships.find((relationship) => relationship.id === "relationship-darkside-blackmatter-possible-rebrand");
  assert.equal(darkside?.confidence, "Moderate confidence");
  assert.equal(darkside?.status, "suspected");
  assert.match(darkside?.summary ?? "", /possible/i);

  const knight = relationships.relationships.find((relationship) => relationship.id === "relationship-knight-ransomhub-code-overlap");
  assert.equal(knight?.relationshipType, "code-overlap");
  assert.notEqual(knight?.relationshipType, "rebrand");
  assert.match(knight?.summary ?? "", /may|does not establish/i);
});

test("MITRE mappings are explicit and software names do not become fuzzy group matches", () => {
  const mapped = mitre.mappings.filter((mapping) => mapping.mitreGroupId);
  assert.deepEqual(mapped.map((mapping) => [mapping.extortionWikiActorId, mapping.mitreGroupId]), [["actor-qilin", "G1050"]]);
  assert(mitre.mappings.filter((mapping) => mapping.mappingStatus === "not-mapped").every((mapping) => mapping.mitreGroupId === null));
  assert.equal(mitreEnrichment.groups[0]?.mitreGroupId, "G1050");
  assert.equal(mitreEnrichment.source.releaseTag, mitre.releaseTag);
});

test("schema rejects unsupported confidence promotion and invalid exact dates", () => {
  const promoted = structuredClone(source);
  promoted.relationships[1].confidence = "Confirmed";
  assert.equal(LineageDatasetSchema.safeParse(promoted).success, false);

  const inventedDate = structuredClone(source);
  inventedDate.events[0].date = "2023-02-31";
  inventedDate.events[0].datePrecision = "exact-date";
  assert.equal(LineageDatasetSchema.safeParse(inventedDate).success, false);
});

test("lineage-only entities retain stable routes without changing archive actor slugs", () => {
  const evidenceOnly = actors.actors.filter((actor) => actor.archiveActorSlug === null);
  assert.deepEqual(evidenceOnly.map((actor) => actor.actorSlug).sort(), ["abcd-ransomware", "knight-ransomware"]);
  const lockbit = actors.actors.find((actor) => actor.actorId === "actor-lockbit");
  assert.equal(lockbit?.archiveActorSlug, "lockbit3-0");
});
