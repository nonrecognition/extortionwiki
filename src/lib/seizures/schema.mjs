import { z } from "zod";

export const SEIZURE_SCHEMA_VERSION = 1;
export const SEIZED_FYI_URL = "https://seized.fyi/";
export const SEIZED_FYI_ABOUT_URL = "https://seized.fyi/about";
export const SEIZED_FYI_DATA_URL = "https://seized.fyi/banners.json";
export const SEIZURE_MEDIA_TYPES = [
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
  "video/mp4",
  "video/webm",
  "text/html"
];

function isCalendarDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/u.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.valueOf()) && parsed.toISOString().slice(0, 10) === value;
}

const IsoTimestampSchema = z.string().datetime({ offset: true });
const IsoDateSchema = z.string().refine(isCalendarDate, "Invalid calendar date.");
const Sha256Schema = z.string().regex(/^sha256:[a-f0-9]{64}$/);
const UpstreamIdSchema = z.string().regex(/^[a-f0-9]{32}$/);
const SafeFilenameSchema = z.string().regex(/^[a-f0-9]{32}\.(?:png|jpe?g|gif|webp|mp4|webm|html)$/);
const HttpUrlSchema = z.string().url().refine((value) => /^https?:\/\//iu.test(value), "Only HTTP(S) source URLs are supported.");
const PixelDimensionSchema = z.number().int().positive().max(100_000);

export const SeizedFyiUpstreamRecordSchema = z.object({
  filename: SafeFilenameSchema,
  name: z.string().min(1).refine((value) => value.trim().length > 0, "Name cannot contain only whitespace.").nullable(),
  mime: z.enum(SEIZURE_MEDIA_TYPES),
  article_urls: z.array(HttpUrlSchema),
  video: z.boolean(),
  screenshot: z.boolean(),
  width: PixelDimensionSchema,
  height: PixelDimensionSchema,
  data: z.object({
    domains: z.array(z.string().min(1)).min(1),
    first_seen: z.string()
      .regex(/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?$/)
      .refine((value) => isCalendarDate(value.slice(0, 10)), "Invalid calendar date.")
  })
}).strict();

export const SeizedFyiSnapshotSchema = z.array(SeizedFyiUpstreamRecordSchema);

export const SeizureDomainSchema = z.object({
  raw: z.string().min(1),
  normalized: z.string().min(1),
  isOnion: z.boolean()
});

export const SeizureOfficialSourceSchema = z.object({
  url: HttpUrlSchema,
  publisher: z.string().min(1),
  sourceType: z.literal("official-publisher"),
  derivedFrom: z.literal("upstream-article-url")
});

export const SeizureSecondarySourceSchema = z.object({
  url: HttpUrlSchema,
  publisherHost: z.string().min(1),
  sourceType: z.literal("upstream-reference")
});

export const SeizureAgencySchema = z.object({
  name: z.string().min(1),
  sourceUrl: HttpUrlSchema,
  basis: z.literal("official-source-publisher")
});

export const SeizureRecordSchema = z.object({
  id: z.string().regex(/^seizure-[a-f0-9]{32}$/),
  slug: UpstreamIdSchema,
  upstreamId: UpstreamIdSchema,
  upstreamFilename: SafeFilenameSchema,
  upstreamName: z.string().min(1).nullable(),
  title: z.string().min(1),
  titleSource: z.enum(["upstream-name", "first-domain"]),
  seizureDate: IsoDateSchema,
  datePrecision: z.literal("exact-date"),
  upstreamFirstSeen: z.string().min(1),
  affectedDomains: z.array(SeizureDomainSchema).min(1),
  domainCount: z.number().int().positive(),
  upstreamMediaType: z.enum(SEIZURE_MEDIA_TYPES),
  mediaType: z.enum(SEIZURE_MEDIA_TYPES),
  sourceContentType: z.enum(SEIZURE_MEDIA_TYPES),
  width: PixelDimensionSchema,
  height: PixelDimensionSchema,
  isVideo: z.boolean(),
  isScreenshot: z.boolean(),
  upstreamRecordUrl: HttpUrlSchema,
  upstreamMediaUrl: HttpUrlSchema,
  articleUrls: z.array(HttpUrlSchema),
  localOriginalPath: z.string().regex(/^\/assets\/seizures\/original\/[a-f0-9]{32}\.[a-z0-9]+$/).nullable(),
  localPreviewPath: z.string().regex(/^\/assets\/seizures\/derived\/[a-f0-9]{32}-640\.webp$/).nullable(),
  contentHash: Sha256Schema.nullable(),
  byteLength: z.number().int().positive().nullable(),
  previewHash: Sha256Schema.nullable(),
  previewWidth: z.number().int().positive().nullable(),
  previewHeight: z.number().int().positive().nullable(),
  localPosterPath: z.string().regex(/^\/assets\/seizures\/derived\/[a-f0-9]{32}-poster\.webp$/).nullable().default(null),
  posterHash: Sha256Schema.nullable().default(null),
  posterWidth: z.number().int().positive().nullable().default(null),
  posterHeight: z.number().int().positive().nullable().default(null),
  category: z.string().min(1).nullable(),
  categoryBasis: z.string().min(1).nullable(),
  agencies: z.array(SeizureAgencySchema),
  countries: z.array(z.string().min(1)),
  relatedActorIds: z.array(z.string().min(1)),
  relatedLineageEventIds: z.array(z.string().min(1)),
  officialSources: z.array(SeizureOfficialSourceSchema),
  secondarySources: z.array(SeizureSecondarySourceSchema),
  evidenceStatus: z.literal("upstream-archival-record"),
  rightsStatus: z.enum(["documentary-archive-reviewed", "metadata-only"]),
  archiveStatus: z.enum(["archived", "metadata-only", "removed-upstream"]),
  metadataOnlyReason: z.string().min(1).nullable(),
  activeUpstream: z.boolean(),
  upstreamFingerprint: Sha256Schema,
  importedAt: IsoTimestampSchema,
  upstreamSnapshotAt: IsoTimestampSchema,
  path: z.string().regex(/^\/seizures\/[a-f0-9]{32}\/$/),
  notes: z.array(z.string().min(1))
}).superRefine((record, ctx) => {
  if (record.domainCount !== record.affectedDomains.length) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: "domainCount does not match affectedDomains." });
  }
  const archivedFields = [
    record.localOriginalPath,
    record.localPreviewPath,
    record.contentHash,
    record.byteLength,
    record.previewHash,
    record.previewWidth,
    record.previewHeight
  ];
  if (record.archiveStatus === "archived" && archivedFields.some((value) => value === null)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Archived records require original and preview metadata." });
  }
  if (record.archiveStatus === "metadata-only" && !record.metadataOnlyReason) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Metadata-only records require a reason." });
  }
  const posterFields = [
    record.localPosterPath,
    record.posterHash,
    record.posterWidth,
    record.posterHeight
  ];
  const populatedPosterFields = posterFields.filter((value) => value !== null).length;
  if (populatedPosterFields !== 0 && populatedPosterFields !== posterFields.length) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: "High-resolution poster metadata must be complete or entirely absent." });
  }
  const requiresPoster = record.mediaType === "image/gif"
    || record.mediaType === "video/mp4"
    || record.mediaType === "video/webm";
  if (record.archiveStatus === "archived" && requiresPoster && populatedPosterFields !== posterFields.length) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Archived animations and videos require a high-resolution static poster." });
  }
  if (record.category === null && record.categoryBasis !== null) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Unclassified records cannot have a category basis." });
  }
});

const CountMapSchema = z.record(z.string(), z.number().int().nonnegative());

export const SeizureStatisticsSchema = z.object({
  upstreamRecords: z.number().int().nonnegative(),
  importedMetadata: z.number().int().nonnegative(),
  locallyArchivedMedia: z.number().int().nonnegative(),
  metadataOnly: z.number().int().nonnegative(),
  failed: z.number().int().nonnegative(),
  removedUpstream: z.number().int().nonnegative(),
  associatedDomains: z.number().int().nonnegative(),
  earliestRecord: IsoDateSchema.nullable(),
  latestRecord: IsoDateSchema.nullable(),
  mediaTypes: CountMapSchema,
  sourceContentTypes: CountMapSchema,
  years: CountMapSchema,
  categories: CountMapSchema,
  agencies: CountMapSchema
});

export const SeizureSourceSchema = z.object({
  site: z.literal(SEIZED_FYI_URL),
  aboutUrl: z.literal(SEIZED_FYI_ABOUT_URL),
  dataUrl: z.literal(SEIZED_FYI_DATA_URL),
  snapshotAt: IsoTimestampSchema,
  importedAt: IsoTimestampSchema,
  localSnapshotPath: z.literal("data/sources/seized-fyi/banners.json"),
  rawSnapshotHash: Sha256Schema,
  upstreamClaims: z.object({
    recordCount: z.number().int().nonnegative(),
    domainCount: z.number().int().nonnegative(),
    domainCompletenessWarning: z.string().min(1)
  }),
  reuseReview: z.object({
    databaseStatement: z.string().min(1),
    databaseLicense: z.null(),
    mediaLicense: z.null(),
    robotsPolicy: z.null(),
    rightsStatement: z.string().min(1),
    reviewedAt: IsoTimestampSchema,
    reviewBasis: z.string().min(1)
  })
});

function duplicateValues(values) {
  const seen = new Set();
  const duplicates = new Set();
  for (const value of values) {
    if (seen.has(value)) duplicates.add(value);
    seen.add(value);
  }
  return [...duplicates];
}

export const SeizureDatasetSchema = z.object({
  schemaVersion: z.literal(SEIZURE_SCHEMA_VERSION),
  source: SeizureSourceSchema,
  statistics: SeizureStatisticsSchema,
  records: z.array(SeizureRecordSchema)
}).superRefine((dataset, ctx) => {
  for (const [label, values] of [
    ["record ID", dataset.records.map((record) => record.id)],
    ["record slug", dataset.records.map((record) => record.slug)],
    ["upstream ID", dataset.records.map((record) => record.upstreamId)],
    ["upstream filename", dataset.records.map((record) => record.upstreamFilename)],
    ["upstream URL", dataset.records.map((record) => record.upstreamRecordUrl)],
    ["generated route", dataset.records.map((record) => record.path)]
  ]) {
    for (const duplicate of duplicateValues(values)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: `Duplicate ${label}: ${duplicate}` });
    }
  }

  for (const record of dataset.records) {
    const duplicates = duplicateValues(record.affectedDomains.map((domain) => domain.normalized));
    if (duplicates.length > 0) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: `${record.id}: duplicate normalized domains: ${duplicates.join(", ")}` });
    }
  }

  const current = dataset.records.filter((record) => record.activeUpstream);
  const archived = current.filter((record) => record.archiveStatus === "archived");
  const metadataOnly = current.filter((record) => record.archiveStatus === "metadata-only");
  const removed = dataset.records.filter((record) => !record.activeUpstream || record.archiveStatus === "removed-upstream");
  const domainTotal = current.reduce((total, record) => total + record.domainCount, 0);

  const expected = {
    importedMetadata: current.length,
    locallyArchivedMedia: archived.length,
    metadataOnly: metadataOnly.length,
    removedUpstream: removed.length,
    associatedDomains: domainTotal
  };
  for (const [key, value] of Object.entries(expected)) {
    if (dataset.statistics[key] !== value) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: `Statistics mismatch for ${key}.` });
    }
  }
  if (dataset.statistics.upstreamRecords !== dataset.statistics.importedMetadata + dataset.statistics.failed) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Upstream reconciliation mismatch." });
  }
  if (dataset.statistics.importedMetadata !== dataset.statistics.locallyArchivedMedia + dataset.statistics.metadataOnly) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Imported metadata does not equal archived plus metadata-only records." });
  }
});

export const SeizureImportIssueSchema = z.object({
  severity: z.enum(["warning", "metadata-only", "failed"]),
  code: z.string().min(1),
  upstreamIndex: z.number().int().nonnegative().nullable(),
  upstreamId: UpstreamIdSchema.nullable(),
  filename: z.string().min(1).nullable(),
  reason: z.string().min(1)
});

export const SeizureImportReportSchema = z.object({
  schemaVersion: z.literal(SEIZURE_SCHEMA_VERSION),
  generatedAt: IsoTimestampSchema,
  upstreamSnapshotAt: IsoTimestampSchema,
  summary: z.object({
    upstreamRecords: z.number().int().nonnegative(),
    importedMetadata: z.number().int().nonnegative(),
    locallyArchivedMedia: z.number().int().nonnegative(),
    metadataOnly: z.number().int().nonnegative(),
    failed: z.number().int().nonnegative(),
    associatedDomains: z.number().int().nonnegative()
  }),
  changes: z.object({
    new: z.array(UpstreamIdSchema),
    changed: z.array(UpstreamIdSchema),
    unchanged: z.array(UpstreamIdSchema),
    removedUpstream: z.array(UpstreamIdSchema)
  }),
  mediaDownloadFailed: z.array(UpstreamIdSchema),
  malformed: z.array(z.object({
    upstreamIndex: z.number().int().nonnegative(),
    reason: z.string().min(1)
  })),
  metadataOnly: z.array(UpstreamIdSchema),
  issues: z.array(SeizureImportIssueSchema)
});

export const SeizureReleaseSchema = z.object({
  snapshotAt: IsoTimestampSchema,
  importedAt: IsoTimestampSchema,
  rawSnapshotHash: Sha256Schema,
  upstreamRecords: z.number().int().nonnegative(),
  associatedDomains: z.number().int().nonnegative(),
  locallyArchivedMedia: z.number().int().nonnegative(),
  metadataOnly: z.number().int().nonnegative(),
  failed: z.number().int().nonnegative(),
  new: z.number().int().nonnegative(),
  changed: z.number().int().nonnegative(),
  unchanged: z.number().int().nonnegative(),
  removedUpstream: z.number().int().nonnegative()
});

export const SeizureReleasesSchema = z.object({
  schemaVersion: z.literal(SEIZURE_SCHEMA_VERSION),
  releases: z.array(SeizureReleaseSchema)
}).superRefine((dataset, ctx) => {
  const duplicates = duplicateValues(dataset.releases.map((release) => release.rawSnapshotHash));
  if (duplicates.length > 0) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Duplicate release snapshot hash." });
  }
});

export const SeizureCrosslinkSchema = z.object({
  schemaVersion: z.literal(SEIZURE_SCHEMA_VERSION),
  mappings: z.array(z.object({
    upstreamId: UpstreamIdSchema,
    category: z.string().min(1).nullable(),
    actorIds: z.array(z.string().min(1)),
    lineageEventIds: z.array(z.string().min(1)),
    sourceIds: z.array(z.string().min(1)),
    rationale: z.string().min(1),
    reviewedAt: IsoTimestampSchema
  }))
}).superRefine((dataset, ctx) => {
  for (const duplicate of duplicateValues(dataset.mappings.map((mapping) => mapping.upstreamId))) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: `Duplicate seizure crosslink: ${duplicate}` });
  }
  for (const mapping of dataset.mappings) {
    for (const [label, values] of [
      ["actor ID", mapping.actorIds],
      ["lineage-event ID", mapping.lineageEventIds],
      ["source ID", mapping.sourceIds]
    ]) {
      for (const duplicate of duplicateValues(values)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: `${mapping.upstreamId}: duplicate ${label}: ${duplicate}` });
      }
    }
  }
});
