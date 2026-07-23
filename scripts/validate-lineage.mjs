import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { LineageDatasetSchema } from "../src/lib/lineage/schema.mjs";
import { ActorMediaDatasetSchema } from "../src/lib/media/schema.mjs";

const projectRoot = process.cwd();
const readJson = (path) => JSON.parse(readFileSync(resolve(projectRoot, path), "utf8"));
const actors = readJson("data/lineage/actors.json");
const relationships = readJson("data/lineage/relationships.json");
const events = readJson("data/lineage/events.json");
const sources = readJson("data/lineage/sources.json");
const mitre = readJson("data/mappings/mitre-actors.json");
const mitreEnrichment = readJson("data/generated/mitre-lineage.json");
const media = readJson("data/media/actor-media.json");
const notes = readJson("data/generated/ransomware-notes.json");
const chatIndex = readJson("chat_index.json");

const parsed = LineageDatasetSchema.safeParse({
  schemaVersion: 1,
  actors: actors.actors,
  relationships: relationships.relationships,
  events: events.events,
  sources: sources.sources,
  mitre,
  mitreEnrichment
});

const failures = [];
const UNCERTAINTY_PATTERN = /possible|may|could|suspect|reported|assessment|not (?:establish|confirm)|uncertain/i;
const assert = (condition, message) => {
  if (!condition) failures.push(message);
};

if (!parsed.success) {
  failures.push(...parsed.error.issues.map((issue) => issue.path.join(".") + ": " + issue.message));
} else {
  const dataset = parsed.data;
  const mediaParsed = ActorMediaDatasetSchema.safeParse(media);
  assert(mediaParsed.success, "Actor-media manifest must validate before lineage references are checked.");
  const mediaIds = new Set(mediaParsed.success ? mediaParsed.data.media.map((record) => record.id) : []);
  const noteIds = new Set(notes.notes.map((note) => note.id));
  const negotiationIds = new Set();
  for (const [actorName, group] of Object.entries(chatIndex.groups)) {
    for (const chat of group.chats) {
      negotiationIds.add(`${actorName}/${chat.filename}`);
      if (chat.chat_id !== undefined) negotiationIds.add(String(chat.chat_id));
    }
  }

  const archiveActorSlugs = new Set(Object.keys(chatIndex.groups).map((name) =>
    name.normalize("NFKD").toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80) || "record"
  ));
  for (const actor of dataset.actors) {
    if (actor.archiveActorSlug) {
      assert(archiveActorSlugs.has(actor.archiveActorSlug), `${actor.actorId}: archive actor slug does not exist: ${actor.archiveActorSlug}`);
    }
    for (const alias of actor.aliases) {
      if (["Moderate confidence", "Low confidence", "Disputed", "Unknown"].includes(alias.confidence)) {
        assert(UNCERTAINTY_PATTERN.test(alias.notes), `${alias.id}: uncertain alias wording does not preserve uncertainty.`);
      }
    }
  }

  for (const relationship of dataset.relationships) {
    assert(relationship.evidence.length > 0, `${relationship.id}: relationship has no evidence.`);
    assert(relationship.sourceIds.length > 0, `${relationship.id}: relationship has no sources.`);
    if (["Moderate confidence", "Low confidence", "Disputed", "Unknown"].includes(relationship.confidence)) {
      assert(
        UNCERTAINTY_PATTERN.test(relationship.summary),
        `${relationship.id}: uncertain relationship wording does not preserve uncertainty.`
      );
    }
    if (relationship.confidence === "Confirmed") {
      const strongSources = relationship.sourceIds
        .map((sourceId) => dataset.sources.find((source) => source.id === sourceId))
        .filter((source) => source && source.reliabilityTier !== "context-only");
      assert(
        strongSources.some((source) => source.reliabilityTier === "primary-authoritative") || strongSources.length >= 2,
        `${relationship.id}: Confirmed relationship lacks authoritative or multiple strong sources.`
      );
    }
  }

  for (const event of dataset.events) {
    if (["Moderate confidence", "Low confidence", "Disputed", "Unknown"].includes(event.confidence)) {
      assert(UNCERTAINTY_PATTERN.test(event.summary), `${event.id}: uncertain event wording does not preserve uncertainty.`);
    }
    for (const mediaId of event.mediaIds) assert(mediaIds.has(mediaId), `${event.id}: unknown media ID ${mediaId}`);
    for (const noteId of event.relatedNoteIds) assert(noteIds.has(noteId), `${event.id}: unknown note ID ${noteId}`);
    for (const negotiationId of event.relatedNegotiationIds) {
      assert(negotiationIds.has(negotiationId), `${event.id}: unknown negotiation ID ${negotiationId}`);
    }
  }

  const enrichmentIds = new Set(dataset.mitreEnrichment.groups.map((group) => group.mitreGroupId));
  for (const mapping of dataset.mitre.mappings) {
    if (mapping.mitreGroupId) {
      assert(enrichmentIds.has(mapping.mitreGroupId), `${mapping.extortionWikiActorId}: MITRE enrichment missing ${mapping.mitreGroupId}`);
    }
  }

  assert(existsSync(resolve(projectRoot, "src/pages/lineage/index.astro")), "Global /lineage/ route source is missing.");
  assert(existsSync(resolve(projectRoot, "src/pages/lineage/[actor]/index.astro")), "Evidence-only lineage detail route source is missing.");
  assert(existsSync(resolve(projectRoot, "src/components/ActorLineage.astro")), "Shared ActorLineage component is missing.");
  const negotiationPage = readFileSync(resolve(projectRoot, "src/pages/negotiations/[actor]/[conversation]/index.astro"), "utf8");
  const notePage = readFileSync(resolve(projectRoot, "src/pages/notes/[family]/[note]/index.astro"), "utf8");
  const navigation = readFileSync(resolve(projectRoot, "src/components/SiteNavigation.astro"), "utf8");
  assert(negotiationPage.includes('data-pagefind-meta="canonical-actor"'), "Negotiation Pagefind canonical-actor metadata is missing.");
  assert(notePage.includes('data-pagefind-meta="canonical-actor"'), "Ransomware-note Pagefind canonical-actor metadata is missing.");
  assert(navigation.includes('{ href: "/lineage/", label: "Actor lineage" }'), "Primary lineage navigation item is missing.");
}

if (failures.length > 0) {
  console.error(`Actor-lineage validation failed with ${failures.length} issue(s):`);
  failures.forEach((failure) => console.error("- " + failure));
  process.exit(1);
}

console.log(`Actor-lineage validation passed: ${actors.actors.length} curated entities, ${relationships.relationships.length} evidence-backed relationships, ${events.events.length} sourced events, ${sources.sources.length} normalized sources, MITRE ATT&CK ${mitre.attackVersion}.`);
