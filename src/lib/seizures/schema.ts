export * from "./schema.mjs";

export type SeizureArchiveStatus = "archived" | "metadata-only" | "removed-upstream";

export interface SeizureDomain {
  raw: string;
  normalized: string;
  isOnion: boolean;
}

export interface SeizureAgency {
  name: string;
  sourceUrl: string;
  basis: "official-source-publisher";
}

export interface SeizureSourceLink {
  url: string;
  publisher?: string;
  publisherHost?: string;
  sourceType: "official-publisher" | "upstream-reference";
  derivedFrom?: "upstream-article-url";
}

export interface SeizureRecord {
  id: string;
  slug: string;
  upstreamId: string;
  upstreamFilename: string;
  upstreamName: string | null;
  title: string;
  titleSource: "upstream-name" | "first-domain";
  seizureDate: string;
  datePrecision: "exact-date";
  upstreamFirstSeen: string;
  affectedDomains: SeizureDomain[];
  domainCount: number;
  upstreamMediaType: string;
  mediaType: string;
  sourceContentType: string;
  width: number;
  height: number;
  isVideo: boolean;
  isScreenshot: boolean;
  upstreamRecordUrl: string;
  upstreamMediaUrl: string;
  articleUrls: string[];
  localOriginalPath: string | null;
  localPreviewPath: string | null;
  contentHash: string | null;
  byteLength: number | null;
  previewHash: string | null;
  previewWidth: number | null;
  previewHeight: number | null;
  localPosterPath: string | null;
  posterHash: string | null;
  posterWidth: number | null;
  posterHeight: number | null;
  category: string | null;
  categoryBasis: string | null;
  agencies: SeizureAgency[];
  countries: string[];
  relatedActorIds: string[];
  relatedLineageEventIds: string[];
  officialSources: SeizureSourceLink[];
  secondarySources: SeizureSourceLink[];
  evidenceStatus: "upstream-archival-record";
  rightsStatus: "documentary-archive-reviewed" | "metadata-only";
  archiveStatus: SeizureArchiveStatus;
  metadataOnlyReason: string | null;
  activeUpstream: boolean;
  upstreamFingerprint: string;
  importedAt: string;
  upstreamSnapshotAt: string;
  path: string;
  notes: string[];
}

export interface SeizureDataset {
  schemaVersion: number;
  source: {
    site: string;
    aboutUrl: string;
    dataUrl: string;
    snapshotAt: string;
    importedAt: string;
    localSnapshotPath: string;
    rawSnapshotHash: string;
    upstreamClaims: {
      recordCount: number;
      domainCount: number;
      domainCompletenessWarning: string;
    };
    reuseReview: {
      databaseStatement: string;
      databaseLicense: null;
      mediaLicense: null;
      robotsPolicy: null;
      rightsStatement: string;
      reviewedAt: string;
      reviewBasis: string;
    };
  };
  statistics: {
    upstreamRecords: number;
    importedMetadata: number;
    locallyArchivedMedia: number;
    metadataOnly: number;
    failed: number;
    removedUpstream: number;
    associatedDomains: number;
    earliestRecord: string | null;
    latestRecord: string | null;
    mediaTypes: Record<string, number>;
    sourceContentTypes: Record<string, number>;
    years: Record<string, number>;
    categories: Record<string, number>;
    agencies: Record<string, number>;
  };
  records: SeizureRecord[];
}
