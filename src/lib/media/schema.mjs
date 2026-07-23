import { z } from "zod";

export const MEDIA_SCHEMA_VERSION = 2;

export const MEDIA_TYPE_VALUES = [
  "seizure-banner",
  "leak-site-screenshot",
  "negotiation-portal-screenshot",
  "ransom-portal-screenshot",
  "official-operation-photo",
  "court-exhibit",
  "indictment-image",
  "wanted-poster",
  "reward-poster",
  "sanctions-document",
  "government-press-photo",
  "infrastructure-diagram",
  "malware-interface",
  "actor-logo-historical",
  "campaign-screenshot",
  "source-document-preview",
  "other-documented-evidence"
];

export const PUBLICATION_STATUS_VALUES = [
  "public-domain-verified",
  "reusable-with-attribution",
  "permission-granted",
  "official-media-approved",
  "documentary-excerpt-reviewed",
  "locally-created-fallback",
  "rejected"
];

export const IMAGE_ROLE_VALUES = [
  "actor-lead",
  "timeline-event",
  "identified-person",
  "wanted-poster",
  "reward-poster",
  "indictment-preview",
  "sanctions-preview",
  "seizure-banner",
  "infrastructure-screenshot",
  "historical-branding",
  "advisory-preview",
  "fallback"
];

export const FALLBACK_TYPE_VALUES = [
  "unknown-person"
];

export const UNIVERSAL_FALLBACK_PATH = "/assets/media/fallback/unknown-person.png";

const IdSchema = z.string().regex(/^[a-z][a-z0-9]+(?:-[a-z0-9]+)*$/);
const IsoDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const Sha256Schema = z.string().regex(/^sha256:[a-f0-9]{64}$/);
const LocalDerivativePathSchema = z.string().regex(/^\/assets\/media\/derived\/[A-Za-z0-9._/-]+$/);
const LocalFallbackPathSchema = z.literal(UNIVERSAL_FALLBACK_PATH);
const LocalOriginalPathSchema = z.string().regex(/^data\/media\/originals\/[A-Za-z0-9._/-]+$/);
const NonPlaceholderSchema = z.string().min(1).refine(
  (value) => !/^(?:unknown|unclear|tbd|none|n\/a)$/i.test(value.trim()),
  "Placeholder or unknown value is prohibited."
);
const SEARCH_ENGINE_IMAGE_PATTERN = /googleusercontent|gstatic|google\.[^/]+\/imgres|bing\.com\/th\/|yandex\.[^/]+\/images|pinimg\.com/i;

const DerivativeSchema = z.object({
  path: LocalDerivativePathSchema,
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  format: z.enum(["webp", "avif", "png", "jpg", "jpeg"]),
  contentHash: Sha256Schema
}).strict();

export const ActorMediaRecordSchema = z.object({
  id: IdSchema,
  actorIds: z.array(IdSchema),
  eventIds: z.array(IdSchema),
  subjectType: z.enum(["actor", "person", "event", "document", "infrastructure"]),
  personName: z.string().min(1).nullable(),
  personStatus: z.enum([
    "alleged",
    "charged",
    "indicted",
    "wanted",
    "sanctioned",
    "arrested",
    "extradited",
    "pleaded-guilty",
    "convicted",
    "sentenced"
  ]).nullable(),
  statusAsOf: IsoDateSchema.nullable(),
  officialCaseNumber: z.string().min(1).nullable(),
  rewardAmount: z.string().min(1).nullable(),
  documentType: z.enum([
    "wanted-poster",
    "reward-poster",
    "indictment",
    "seizure-warrant-affidavit",
    "sanctions-record",
    "joint-cybersecurity-advisory",
    "threat-profile",
    "seizure-notice",
    "press-release-image",
    "historical-screenshot",
    "other"
  ]).nullable(),
  evidenceStatus: z.enum(["officially-confirmed", "independently-documented", "source-reported", "unverified"]),
  mediaType: z.enum(MEDIA_TYPE_VALUES),
  imageRole: z.enum(IMAGE_ROLE_VALUES),
  fallbackType: z.enum(FALLBACK_TYPE_VALUES).nullable(),
  title: z.string().min(1),
  caption: z.string().min(1),
  altText: z.string().min(1),
  localPath: LocalDerivativePathSchema,
  archivalOriginalPath: LocalOriginalPathSchema,
  originalUrl: z.string().url(),
  originalPageUrl: z.string().url(),
  acquisitionUrl: z.string().url().nullable(),
  publisher: z.string().min(1),
  creator: z.string().min(1).nullable(),
  publishedAt: IsoDateSchema.nullable(),
  capturedAt: IsoDateSchema.nullable(),
  accessedAt: IsoDateSchema,
  publicationStatus: z.enum(PUBLICATION_STATUS_VALUES),
  license: NonPlaceholderSchema,
  licenseUrl: z.string().url().nullable(),
  rightsStatement: z.string().min(1),
  editorialReviewBasis: z.string().min(1),
  inclusionRationale: z.string().min(1),
  transformationNotes: z.string().min(1),
  humanReviewNotes: z.string().min(1),
  attributionText: z.string().min(1),
  sourceIds: z.array(IdSchema).min(1),
  archiveUrl: z.string().url().nullable(),
  contentHash: Sha256Schema,
  reviewStatus: z.enum(["approved", "pending", "rejected"]),
  reviewedAt: IsoDateSchema,
  reviewedBy: z.string().min(1),
  contextType: z.enum(["primary-evidence", "contextual-material"]),
  aiGenerated: z.literal(false),
  sourceDiscovery: z.enum(["original-page", "official-release", "licensed-repository"]),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  format: z.enum(["png", "jpg", "jpeg", "webp", "avif"]),
  derivatives: z.array(DerivativeSchema).min(1),
  notes: z.string().min(1).nullable()
}).strict().superRefine((media, ctx) => {
  if (media.actorIds.length === 0 && media.eventIds.length === 0) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Media must reference an actor or event." });
  }
  if (media.reviewStatus !== "approved") {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Only approved media may enter the production manifest." });
  }
  if (["rejected", "locally-created-fallback"].includes(media.publicationStatus)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Rejected items and generic fallbacks cannot enter the documentary-media list." });
  }
  if (media.fallbackType !== null || media.imageRole === "fallback") {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Fallback visuals must use the separate fallback manifest." });
  }
  if (SEARCH_ENGINE_IMAGE_PATTERN.test(`${media.originalUrl} ${media.originalPageUrl} ${media.acquisitionUrl ?? ""}`)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Search-engine and repost image URLs are prohibited." });
  }
  if (/\.(?:svg|html?|hta)(?:$|[?#])/i.test(media.localPath)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Active or unsafe documentary display formats are prohibited." });
  }
  if (media.publicationStatus === "documentary-excerpt-reviewed") {
    if (!media.originalUrl || !media.originalPageUrl || !media.publisher || !media.accessedAt) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Reviewed documentary excerpts require original-page, direct-asset, publisher, and access metadata." });
    }
    if (!/low-resolution|first-page|resized|scaled/i.test(media.transformationNotes)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Reviewed documentary excerpts must document the low-resolution or appropriately sized derivative." });
    }
  }
  const personRole = ["identified-person", "wanted-poster", "reward-poster"].includes(media.imageRole);
  if (personRole) {
    if (media.subjectType !== "person" || !media.personName || !media.personStatus || !media.statusAsOf) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Officially identified person media requires name, procedural status, and status-as-of date." });
    }
    if (!media.caption.toLocaleLowerCase().includes(media.personStatus ?? "")) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Person caption must state the recorded procedural status." });
    }
  }
  if (!personRole && (media.personName || media.personStatus || media.statusAsOf || media.rewardAmount)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Non-person media cannot carry person-status metadata." });
  }
  if (media.imageRole === "seizure-banner") {
    if (media.mediaType !== "seizure-banner" || media.eventIds.length === 0 || media.evidenceStatus === "unverified") {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Seizure banners require a sourced event and verified evidence status." });
    }
  }
});

export const FallbackMediaRecordSchema = z.object({
  id: IdSchema,
  fallbackType: z.enum(FALLBACK_TYPE_VALUES),
  imageRole: z.literal("fallback"),
  title: z.string().min(1),
  altText: z.string().min(1),
  localPath: LocalFallbackPathSchema,
  contentHash: Sha256Schema,
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  format: z.literal("png"),
  publicationStatus: z.literal("locally-created-fallback"),
  attributionText: z.string().min(1),
  aiGenerated: z.literal(false),
  reviewStatus: z.literal("approved"),
  reviewedAt: IsoDateSchema,
  reviewedBy: z.string().min(1),
  humanReviewNotes: z.string().min(1)
}).strict();

export const ActorMediaDatasetSchema = z.object({
  schemaVersion: z.literal(MEDIA_SCHEMA_VERSION),
  reviewedAt: IsoDateSchema,
  policy: z.object({
    hotlinking: z.literal(false),
    aiGeneratedMedia: z.literal(false),
    governmentHostingAutomaticallyApproved: z.literal(false),
    editorialReviewIsRightsClaim: z.literal(false)
  }).strict(),
  media: z.array(ActorMediaRecordSchema),
  fallbacks: z.array(FallbackMediaRecordSchema).length(1)
}).strict().superRefine((dataset, ctx) => {
  const ids = new Set();
  const hashes = new Set();
  for (const record of [...dataset.media, ...dataset.fallbacks]) {
    if (ids.has(record.id)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: `Duplicate media ID: ${record.id}` });
    }
    if (hashes.has(record.contentHash)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: `Duplicate media content: ${record.contentHash}` });
    }
    ids.add(record.id);
    hashes.add(record.contentHash);
  }
});

export const RejectedMediaCandidateSchema = z.object({
  id: IdSchema,
  actorIds: z.array(IdSchema),
  eventIds: z.array(IdSchema),
  mediaType: z.enum(MEDIA_TYPE_VALUES),
  title: z.string().min(1),
  publisher: z.string().min(1),
  originalPageUrl: z.string().url(),
  discoveredAt: IsoDateSchema,
  rejectionReason: z.enum([
    "rights-unclear",
    "source-untraceable",
    "attribution-missing",
    "unsafe-format",
    "search-result-only",
    "ai-generated",
    "unrelated",
    "duplicate",
    "acquisition-failed",
    "relationship-unestablished",
    "human-identification-unverified",
    "procedural-status-unsupported",
    "fabricated-seizure-banner"
  ]),
  notes: z.string().min(1)
}).strict();

export const RejectedMediaDatasetSchema = z.object({
  schemaVersion: z.literal(MEDIA_SCHEMA_VERSION),
  candidates: z.array(RejectedMediaCandidateSchema)
}).strict();
