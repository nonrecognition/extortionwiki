import actorsSource from "../../../data/lineage/actors.json";
import eventsSource from "../../../data/lineage/events.json";
import relationshipsSource from "../../../data/lineage/relationships.json";
import sourcesSource from "../../../data/lineage/sources.json";
import mitreEnrichmentSource from "../../../data/generated/mitre-lineage.json";
import mitreMappingsSource from "../../../data/mappings/mitre-actors.json";
import { aliasActiveOnDate, sortEvents } from "./normalize";
import { LineageDatasetSchema } from "./schema.mjs";
import type {
  LineageActor,
  LineageAlias,
  LineageEvent,
  LineageRelationship,
  LineageSource,
  MitreGroupEnrichment,
  MitreMapping
} from "./schema";

export interface LineageDataset {
  schemaVersion: number;
  sources: LineageSource[];
  actors: LineageActor[];
  relationships: LineageRelationship[];
  events: LineageEvent[];
  mitre: {
    schemaVersion: number;
    attackVersion: string;
    releaseTag: string;
    synchronizedAt: string;
    sourceRepository: string;
    mappings: MitreMapping[];
  };
  mitreEnrichment: {
    schemaVersion: number;
    source: {
      repository: string;
      releaseTag: string;
      attackVersion: string;
      synchronizedAt: string;
    };
    groups: MitreGroupEnrichment[];
  };
}

export interface ActorRelationshipView {
  relationship: LineageRelationship;
  otherActor: LineageActor;
  perspective: "source" | "target";
}

export interface ActorLineageView {
  actor: LineageActor;
  events: LineageEvent[];
  relationships: ActorRelationshipView[];
  sources: LineageSource[];
  mitreMapping: MitreMapping | null;
  mitreGroup: MitreGroupEnrichment | null;
}

export interface DatedLineageContext {
  actor: LineageActor;
  activeAliases: LineageAlias[];
  latestRebrand: LineageEvent | null;
}

let cachedDataset: LineageDataset | undefined;

export function getLineageDataset(): LineageDataset {
  if (!cachedDataset) {
    const parsed = LineageDatasetSchema.safeParse({
      schemaVersion: 1,
      sources: sourcesSource.sources,
      actors: actorsSource.actors,
      relationships: relationshipsSource.relationships,
      events: eventsSource.events,
      mitre: mitreMappingsSource,
      mitreEnrichment: mitreEnrichmentSource
    });
    if (!parsed.success) {
      throw new Error(`Invalid actor-lineage dataset: ${parsed.error.message}`);
    }
    const data = parsed.data as LineageDataset;
    data.actors.sort((left, right) => left.canonicalName.localeCompare(right.canonicalName));
    data.events = sortEvents(data.events);
    data.relationships.sort((left, right) =>
      left.relationshipType.localeCompare(right.relationshipType) || left.id.localeCompare(right.id)
    );
    cachedDataset = data;
  }
  return cachedDataset;
}

export function getLineageActorById(actorId: string): LineageActor | null {
  return getLineageDataset().actors.find((actor) => actor.actorId === actorId) ?? null;
}

export function getLineageActorByArchiveSlug(archiveActorSlug: string): LineageActor | null {
  return getLineageDataset().actors.find((actor) => actor.archiveActorSlug === archiveActorSlug) ?? null;
}

export function getLineageSources(sourceIds: string[]): LineageSource[] {
  const wanted = new Set(sourceIds);
  return getLineageDataset().sources.filter((source) => wanted.has(source.id));
}

export function getActorLineageView(archiveActorSlug: string): ActorLineageView | null {
  const actor = getLineageActorByArchiveSlug(archiveActorSlug);
  return actor ? buildActorLineageView(actor) : null;
}

export function getActorLineageViewById(actorId: string): ActorLineageView | null {
  const actor = getLineageActorById(actorId);
  return actor ? buildActorLineageView(actor) : null;
}

function buildActorLineageView(actor: LineageActor): ActorLineageView {
  const dataset = getLineageDataset();

  const relationships = dataset.relationships.reduce<ActorRelationshipView[]>((items, relationship) => {
    if (relationship.sourceActorId === actor.actorId) {
      const otherActor = getLineageActorById(relationship.targetActorId);
      if (otherActor) items.push({ relationship, otherActor, perspective: "source" });
    }
    else if (relationship.targetActorId === actor.actorId) {
      const otherActor = getLineageActorById(relationship.sourceActorId);
      if (otherActor) items.push({ relationship, otherActor, perspective: "target" });
    }
    return items;
  }, []);

  const events = dataset.events.filter((event) => event.actorId === actor.actorId);
  const sourceIds = new Set([
    ...actor.sourceIds,
    ...actor.aliases.flatMap((alias) => alias.sourceIds),
    ...relationships.flatMap(({ relationship }) => [
      ...relationship.sourceIds,
      ...relationship.disputedBySourceIds,
      ...relationship.evidence.flatMap((evidence) => evidence.sourceIds)
    ]),
    ...events.flatMap((event) => event.sourceIds)
  ]);
  const mitreMapping = dataset.mitre.mappings.find((mapping) => mapping.extortionWikiActorId === actor.actorId) ?? null;
  if (mitreMapping) mitreMapping.sourceIds.forEach((sourceId) => sourceIds.add(sourceId));
  const mitreGroup = mitreMapping?.mitreGroupId
    ? dataset.mitreEnrichment.groups.find((group) => group.mitreGroupId === mitreMapping.mitreGroupId) ?? null
    : null;

  return {
    actor,
    events,
    relationships,
    sources: dataset.sources.filter((source) => sourceIds.has(source.id)),
    mitreMapping,
    mitreGroup
  };
}

export function getDatedLineageContext(
  archiveActorSlug: string,
  date: string | null
): DatedLineageContext | null {
  const view = getActorLineageView(archiveActorSlug);
  if (!view) return null;
  const activeAliases = view.actor.aliases.filter((alias) => aliasActiveOnDate(alias, date));
  const latestRebrand = date
    ? [...view.events]
      .filter((event) => event.eventType === "rebrand" && event.date && event.date <= date)
      .sort((left, right) => (right.date ?? "").localeCompare(left.date ?? ""))[0] ?? null
    : null;
  return { actor: view.actor, activeAliases, latestRebrand };
}

export function actorArchivePath(actor: LineageActor): string {
  return actor.archiveActorSlug ? `/actors/${actor.archiveActorSlug}/` : `/lineage/${actor.actorSlug}/`;
}
