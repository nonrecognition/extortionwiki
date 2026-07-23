import { z } from "zod";

export const LINEAGE_SCHEMA_VERSION = 1;

export const CONFIDENCE_VALUES = [
  "Confirmed",
  "High confidence",
  "Moderate confidence",
  "Low confidence",
  "Disputed",
  "Unknown"
];

export const RELATIONSHIP_TYPE_VALUES = [
  "predecessor",
  "successor",
  "rebrand",
  "split-from",
  "split-into",
  "merged-with",
  "affiliate-of",
  "shared-affiliates",
  "shared-operators",
  "suspected-overlap",
  "infrastructure-overlap",
  "code-overlap",
  "operation-associated-with",
  "law-enforcement-attributed-link"
];

export const EVENT_TYPE_VALUES = [
  "first-observed",
  "operation-launched",
  "alias-observed",
  "rebrand",
  "affiliate-program-launched",
  "major-campaign",
  "asset-seizure",
  "infrastructure-disrupted",
  "arrest",
  "indictment",
  "sanction",
  "leak-site-seized",
  "operation-shutdown",
  "operation-returned",
  "split",
  "merger",
  "successor-emerged",
  "last-observed",
  "disputed-event"
];

export const ALIAS_TYPE_VALUES = [
  "alternate-name",
  "former-name",
  "rebrand",
  "malware-name",
  "operation-name",
  "vendor-name",
  "suspected-alias"
];

export const SOURCE_TYPE_VALUES = [
  "government-advisory",
  "law-enforcement",
  "court-document",
  "sanctions-record",
  "MITRE-ATTACK",
  "vendor-research",
  "academic-paper",
  "incident-report",
  "reputable-journalism",
  "actor-claim",
  "forum-post",
  "unverified-community-report",
  "dataset-provenance",
  "publisher-terms"
];

const SlugSchema = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
const IdSchema = z.string().regex(/^[a-z][a-z0-9]+(?:-[a-z0-9]+)*$/);
const PartialDateSchema = z.string()
  .regex(/^\d{4}(?:-(?:0[1-9]|1[0-2])(?:-(?:0[1-9]|[12]\d|3[01]))?)?$/)
  .refine((value) => {
    if (value.length < 10) return true;
    const parsed = new Date(`${value}T00:00:00.000Z`);
    return !Number.isNaN(parsed.valueOf()) && parsed.toISOString().slice(0, 10) === value;
  }, "Invalid calendar date");
const IsoDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((value) => {
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.valueOf()) && parsed.toISOString().slice(0, 10) === value;
}, "Invalid calendar date");
const SourceIdArraySchema = z.array(IdSchema).min(1);

export const LineageSourceSchema = z.object({
  id: IdSchema,
  title: z.string().min(1),
  publisher: z.string().min(1),
  url: z.string().url(),
  publishedAt: IsoDateSchema.nullable(),
  accessedAt: IsoDateSchema,
  sourceType: z.enum(SOURCE_TYPE_VALUES),
  archivedUrl: z.string().url().nullable(),
  reliabilityTier: z.enum([
    "primary-authoritative",
    "authoritative-secondary",
    "established-research",
    "context-only"
  ]),
  notes: z.string().min(1).nullable()
});

export const LineageAliasSchema = z.object({
  id: IdSchema,
  name: z.string().min(1),
  type: z.enum(ALIAS_TYPE_VALUES),
  firstObserved: PartialDateSchema.nullable(),
  lastObserved: PartialDateSchema.nullable(),
  sourceIds: SourceIdArraySchema,
  confidence: z.enum(CONFIDENCE_VALUES),
  notes: z.string().min(1)
});

export const LineageActorSchema = z.object({
  actorId: IdSchema,
  actorSlug: SlugSchema,
  archiveActorSlug: SlugSchema.nullable(),
  canonicalName: z.string().min(1),
  entityType: z.enum(["actor-cluster", "operation", "ransomware-family", "unknown"]),
  aliases: z.array(LineageAliasSchema),
  firstObserved: PartialDateSchema.nullable(),
  lastObserved: PartialDateSchema.nullable(),
  status: z.enum(["active", "inactive", "disrupted", "unknown"]),
  summary: z.string().min(1),
  sourceIds: SourceIdArraySchema,
  externalReferences: z.array(z.object({
    sourceId: IdSchema,
    label: z.string().min(1)
  })),
  updatedAt: IsoDateSchema
});

export const RelationshipEvidenceSchema = z.object({
  summary: z.string().min(1),
  sourceIds: SourceIdArraySchema
});

export const LineageRelationshipSchema = z.object({
  id: IdSchema,
  sourceActorId: IdSchema,
  targetActorId: IdSchema,
  relationshipType: z.enum(RELATIONSHIP_TYPE_VALUES),
  direction: z.enum(["directed", "undirected"]),
  confidence: z.enum(CONFIDENCE_VALUES),
  status: z.enum(["confirmed", "supported", "suspected", "disputed", "unknown"]),
  startDate: PartialDateSchema.nullable(),
  endDate: PartialDateSchema.nullable(),
  summary: z.string().min(1),
  evidence: z.array(RelationshipEvidenceSchema).min(1),
  sourceIds: SourceIdArraySchema,
  disputedBySourceIds: z.array(IdSchema),
  updatedAt: IsoDateSchema
}).superRefine((relationship, ctx) => {
  if (relationship.confidence === "Confirmed" && relationship.status !== "confirmed") {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Confirmed confidence requires confirmed status." });
  }
  if (relationship.status === "confirmed" && relationship.confidence !== "Confirmed") {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Confirmed status requires Confirmed confidence." });
  }
  if ((relationship.confidence === "Disputed" || relationship.status === "disputed") && relationship.disputedBySourceIds.length === 0) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Disputed relationships require a conflicting source." });
  }
  if (relationship.startDate && relationship.endDate && relationship.startDate > relationship.endDate) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Relationship end date precedes start date." });
  }
});

export const LineageEventSchema = z.object({
  id: IdSchema,
  actorId: IdSchema,
  date: PartialDateSchema.nullable(),
  datePrecision: z.enum(["exact-date", "month", "quarter", "year", "approximate", "unknown"]),
  quarter: z.enum(["Q1", "Q2", "Q3", "Q4"]).nullable(),
  eventType: z.enum(EVENT_TYPE_VALUES),
  title: z.string().min(1),
  summary: z.string().min(1),
  confidence: z.enum(CONFIDENCE_VALUES),
  sourceIds: SourceIdArraySchema,
  relatedActorIds: z.array(IdSchema),
  relatedNegotiationIds: z.array(z.string().min(1)),
  relatedNoteIds: z.array(z.string().min(1)),
  mediaIds: z.array(IdSchema)
}).superRefine((event, ctx) => {
  if (event.datePrecision === "quarter" && (!event.date || !event.quarter)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Quarter events require a year and quarter." });
  }
  if (event.datePrecision === "unknown" && event.date !== null) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Unknown-date events must use a null date." });
  }
  const expectedLength = event.datePrecision === "exact-date"
    ? 10
    : event.datePrecision === "month"
      ? 7
      : event.datePrecision === "year" || event.datePrecision === "quarter"
        ? 4
        : null;
  if (event.date && expectedLength && event.date.length !== expectedLength) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: `${event.datePrecision} precision does not match event date.` });
  }
});

export const MitreMappingSchema = z.object({
  extortionWikiActorId: IdSchema,
  mitreGroupId: z.string().regex(/^G\d{4}$/).nullable(),
  mappingStatus: z.enum(["confirmed", "probable", "disputed", "not-mapped"]),
  confidence: z.enum(CONFIDENCE_VALUES),
  sourceIds: z.array(IdSchema),
  notes: z.string().min(1)
}).superRefine((mapping, ctx) => {
  if (mapping.mappingStatus === "not-mapped" && mapping.mitreGroupId !== null) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: "not-mapped entries cannot have a MITRE group ID." });
  }
  if (mapping.mappingStatus !== "not-mapped" && (!mapping.mitreGroupId || mapping.sourceIds.length === 0)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Mapped entries require a MITRE group ID and sources." });
  }
});

export const MitreEnrichmentSchema = z.object({
  schemaVersion: z.literal(LINEAGE_SCHEMA_VERSION),
  source: z.object({
    repository: z.string().url(),
    releaseTag: z.string().regex(/^v\d+\.\d+$/),
    attackVersion: z.string().regex(/^\d+\.\d+$/),
    synchronizedAt: z.string().datetime({ offset: true })
  }),
  groups: z.array(z.object({
    mitreGroupId: z.string().regex(/^G\d{4}$/),
    name: z.string().min(1),
    aliases: z.array(z.string().min(1)),
    description: z.string().min(1),
    url: z.string().url(),
    version: z.string().min(1).nullable(),
    modifiedAt: z.string().datetime({ offset: true }).nullable(),
    software: z.array(z.object({
      id: z.string().regex(/^[ST]\d{4}$/),
      name: z.string().min(1),
      url: z.string().url()
    })),
    campaigns: z.array(z.object({
      id: z.string().regex(/^C\d{4}$/),
      name: z.string().min(1),
      url: z.string().url()
    })),
    techniques: z.array(z.object({
      id: z.string().regex(/^T\d{4}(?:\.\d{3})?$/),
      name: z.string().min(1),
      url: z.string().url()
    }))
  }))
});

function duplicates(values) {
  const seen = new Set();
  return values.filter((value) => seen.has(value) || !seen.add(value));
}

export const LineageDatasetSchema = z.object({
  schemaVersion: z.literal(LINEAGE_SCHEMA_VERSION),
  sources: z.array(LineageSourceSchema),
  actors: z.array(LineageActorSchema),
  relationships: z.array(LineageRelationshipSchema),
  events: z.array(LineageEventSchema),
  mitre: z.object({
    schemaVersion: z.literal(LINEAGE_SCHEMA_VERSION),
    attackVersion: z.string().regex(/^\d+\.\d+$/),
    releaseTag: z.string().regex(/^v\d+\.\d+$/),
    synchronizedAt: z.string().datetime({ offset: true }),
    sourceRepository: z.string().url(),
    mappings: z.array(MitreMappingSchema)
  }),
  mitreEnrichment: MitreEnrichmentSchema
}).superRefine((dataset, ctx) => {
  for (const [label, values] of [
    ["source ID", dataset.sources.map((source) => source.id)],
    ["actor ID", dataset.actors.map((actor) => actor.actorId)],
    ["actor slug", dataset.actors.map((actor) => actor.actorSlug)],
    ["relationship ID", dataset.relationships.map((relationship) => relationship.id)],
    ["event ID", dataset.events.map((event) => event.id)],
    ["alias ID", dataset.actors.flatMap((actor) => actor.aliases.map((alias) => alias.id))]
  ]) {
    for (const value of new Set(duplicates(values))) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: `Duplicate ${label}: ${value}` });
    }
  }

  const sourceIds = new Set(dataset.sources.map((source) => source.id));
  const actorIds = new Set(dataset.actors.map((actor) => actor.actorId));
  const allSourceReferences = [
    ...dataset.actors.flatMap((actor) => [
      ...actor.sourceIds,
      ...actor.externalReferences.map((reference) => reference.sourceId),
      ...actor.aliases.flatMap((alias) => alias.sourceIds)
    ]),
    ...dataset.relationships.flatMap((relationship) => [
      ...relationship.sourceIds,
      ...relationship.disputedBySourceIds,
      ...relationship.evidence.flatMap((evidence) => evidence.sourceIds)
    ]),
    ...dataset.events.flatMap((event) => event.sourceIds),
    ...dataset.mitre.mappings.flatMap((mapping) => mapping.sourceIds)
  ];

  for (const sourceId of allSourceReferences) {
    if (!sourceIds.has(sourceId)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: `Unknown source reference: ${sourceId}` });
    }
  }

  for (const relationship of dataset.relationships) {
    if (!actorIds.has(relationship.sourceActorId) || !actorIds.has(relationship.targetActorId)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: `Relationship ${relationship.id} references an unknown actor.` });
    }
    if (relationship.sourceActorId === relationship.targetActorId) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: `Relationship ${relationship.id} cannot be self-referential.` });
    }
  }

  for (const event of dataset.events) {
    if (!actorIds.has(event.actorId) || event.relatedActorIds.some((id) => !actorIds.has(id))) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: `Event ${event.id} references an unknown actor.` });
    }
  }

  for (const mapping of dataset.mitre.mappings) {
    if (!actorIds.has(mapping.extortionWikiActorId)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: `MITRE mapping references unknown actor: ${mapping.extortionWikiActorId}` });
    }
  }

  if (
    dataset.mitre.attackVersion !== dataset.mitreEnrichment.source.attackVersion ||
    dataset.mitre.releaseTag !== dataset.mitreEnrichment.source.releaseTag
  ) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: "MITRE mapping and enrichment versions differ." });
  }
});
