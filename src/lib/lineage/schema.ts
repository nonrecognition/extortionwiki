export * from "./schema.mjs";

export type LineageConfidence =
  | "Confirmed"
  | "High confidence"
  | "Moderate confidence"
  | "Low confidence"
  | "Disputed"
  | "Unknown";

export type RelationshipType =
  | "predecessor"
  | "successor"
  | "rebrand"
  | "split-from"
  | "split-into"
  | "merged-with"
  | "affiliate-of"
  | "shared-affiliates"
  | "shared-operators"
  | "suspected-overlap"
  | "infrastructure-overlap"
  | "code-overlap"
  | "operation-associated-with"
  | "law-enforcement-attributed-link";

export interface LineageSource {
  id: string;
  title: string;
  publisher: string;
  url: string;
  publishedAt: string | null;
  accessedAt: string;
  sourceType: string;
  archivedUrl: string | null;
  reliabilityTier: string;
  notes: string | null;
}

export interface LineageAlias {
  id: string;
  name: string;
  type: string;
  firstObserved: string | null;
  lastObserved: string | null;
  sourceIds: string[];
  confidence: LineageConfidence;
  notes: string;
}

export interface LineageActor {
  actorId: string;
  actorSlug: string;
  archiveActorSlug: string | null;
  canonicalName: string;
  entityType: "actor-cluster" | "operation" | "ransomware-family" | "unknown";
  aliases: LineageAlias[];
  firstObserved: string | null;
  lastObserved: string | null;
  status: "active" | "inactive" | "disrupted" | "unknown";
  summary: string;
  sourceIds: string[];
  externalReferences: Array<{ sourceId: string; label: string }>;
  updatedAt: string;
}

export interface LineageRelationship {
  id: string;
  sourceActorId: string;
  targetActorId: string;
  relationshipType: RelationshipType;
  direction: "directed" | "undirected";
  confidence: LineageConfidence;
  status: "confirmed" | "supported" | "suspected" | "disputed" | "unknown";
  startDate: string | null;
  endDate: string | null;
  summary: string;
  evidence: Array<{ summary: string; sourceIds: string[] }>;
  sourceIds: string[];
  disputedBySourceIds: string[];
  updatedAt: string;
}

export interface LineageEvent {
  id: string;
  actorId: string;
  date: string | null;
  datePrecision: "exact-date" | "month" | "quarter" | "year" | "approximate" | "unknown";
  quarter: "Q1" | "Q2" | "Q3" | "Q4" | null;
  eventType: string;
  title: string;
  summary: string;
  confidence: LineageConfidence;
  sourceIds: string[];
  relatedActorIds: string[];
  relatedNegotiationIds: string[];
  relatedNoteIds: string[];
  mediaIds: string[];
}

export interface MitreMapping {
  extortionWikiActorId: string;
  mitreGroupId: string | null;
  mappingStatus: "confirmed" | "probable" | "disputed" | "not-mapped";
  confidence: LineageConfidence;
  sourceIds: string[];
  notes: string;
}

export interface MitreGroupEnrichment {
  mitreGroupId: string;
  name: string;
  aliases: string[];
  description: string;
  url: string;
  version: string | null;
  modifiedAt: string | null;
  software: Array<{ id: string; name: string; url: string }>;
  campaigns: Array<{ id: string; name: string; url: string }>;
  techniques: Array<{ id: string; name: string; url: string }>;
}
