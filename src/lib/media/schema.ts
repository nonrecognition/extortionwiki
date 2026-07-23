export * from "./schema.mjs";

export type PublicationStatus =
  | "public-domain-verified"
  | "reusable-with-attribution"
  | "permission-granted"
  | "official-media-approved"
  | "documentary-excerpt-reviewed"
  | "locally-created-fallback"
  | "rejected";

export type ImageRole =
  | "actor-lead"
  | "timeline-event"
  | "identified-person"
  | "wanted-poster"
  | "reward-poster"
  | "indictment-preview"
  | "sanctions-preview"
  | "seizure-banner"
  | "infrastructure-screenshot"
  | "historical-branding"
  | "advisory-preview"
  | "fallback";

export type FallbackType = "unknown-person";

export interface MediaDerivative {
  path: string;
  width: number;
  height: number;
  format: string;
  contentHash: string;
}

export interface ActorMediaRecord {
  id: string;
  actorIds: string[];
  eventIds: string[];
  subjectType: "actor" | "person" | "event" | "document" | "infrastructure";
  personName: string | null;
  personStatus: string | null;
  statusAsOf: string | null;
  officialCaseNumber: string | null;
  rewardAmount: string | null;
  documentType: string | null;
  evidenceStatus: string;
  mediaType: string;
  imageRole: Exclude<ImageRole, "fallback">;
  fallbackType: null;
  title: string;
  caption: string;
  altText: string;
  localPath: string;
  archivalOriginalPath: string;
  originalUrl: string;
  originalPageUrl: string;
  acquisitionUrl: string | null;
  publisher: string;
  creator: string | null;
  publishedAt: string | null;
  capturedAt: string | null;
  accessedAt: string;
  publicationStatus: Exclude<PublicationStatus, "locally-created-fallback" | "rejected">;
  license: string;
  licenseUrl: string | null;
  rightsStatement: string;
  editorialReviewBasis: string;
  inclusionRationale: string;
  transformationNotes: string;
  humanReviewNotes: string;
  attributionText: string;
  sourceIds: string[];
  archiveUrl: string | null;
  contentHash: string;
  reviewStatus: "approved";
  reviewedAt: string;
  reviewedBy: string;
  contextType: "primary-evidence" | "contextual-material";
  aiGenerated: false;
  sourceDiscovery: string;
  width: number;
  height: number;
  format: string;
  derivatives: MediaDerivative[];
  notes: string | null;
}

export interface FallbackMediaRecord {
  id: string;
  fallbackType: FallbackType;
  imageRole: "fallback";
  title: string;
  altText: string;
  localPath: string;
  contentHash: string;
  width: number;
  height: number;
  format: "png";
  publicationStatus: "locally-created-fallback";
  attributionText: string;
  aiGenerated: false;
  reviewStatus: "approved";
  reviewedAt: string;
  reviewedBy: string;
  humanReviewNotes: string;
}

export interface RejectedMediaCandidate {
  id: string;
  actorIds: string[];
  eventIds: string[];
  mediaType: string;
  title: string;
  publisher: string;
  originalPageUrl: string;
  discoveredAt: string;
  rejectionReason: string;
  notes: string;
}
