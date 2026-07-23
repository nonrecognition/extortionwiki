import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  SeizureDatasetSchema,
  SeizureImportReportSchema,
  SeizureReleasesSchema
} from "./schema.mjs";
import type { SeizureDataset, SeizureRecord } from "./schema";

export interface SeizureImportReport {
  schemaVersion: number;
  generatedAt: string;
  upstreamSnapshotAt: string;
  summary: {
    upstreamRecords: number;
    importedMetadata: number;
    locallyArchivedMedia: number;
    metadataOnly: number;
    failed: number;
    associatedDomains: number;
  };
  changes: {
    new: string[];
    changed: string[];
    unchanged: string[];
    removedUpstream: string[];
  };
  mediaDownloadFailed: string[];
  malformed: Array<{ upstreamIndex: number; reason: string }>;
  metadataOnly: string[];
  issues: Array<{
    severity: "warning" | "metadata-only" | "failed";
    code: string;
    upstreamIndex: number | null;
    upstreamId: string | null;
    filename: string | null;
    reason: string;
  }>;
}

export interface SeizureRelease {
  snapshotAt: string;
  importedAt: string;
  rawSnapshotHash: string;
  upstreamRecords: number;
  associatedDomains: number;
  locallyArchivedMedia: number;
  metadataOnly: number;
  failed: number;
  new: number;
  changed: number;
  unchanged: number;
  removedUpstream: number;
}

function loadJson(path: string): unknown {
  return JSON.parse(readFileSync(resolve(process.cwd(), path), "utf8")) as unknown;
}

let cachedDataset: SeizureDataset | undefined;
let cachedReport: SeizureImportReport | undefined;
let cachedReleases: SeizureRelease[] | undefined;

export function getSeizureDataset(): SeizureDataset {
  if (!cachedDataset) {
    const parsed = SeizureDatasetSchema.safeParse(loadJson("data/generated/seizure-banners.json"));
    if (!parsed.success) throw new Error(`Invalid seizure-banner dataset: ${parsed.error.message}`);
    cachedDataset = parsed.data as SeizureDataset;
  }
  return cachedDataset;
}

export function getSeizureImportReport(): SeizureImportReport {
  if (!cachedReport) {
    const parsed = SeizureImportReportSchema.safeParse(loadJson("data/generated/seized-fyi-import-report.json"));
    if (!parsed.success) throw new Error(`Invalid seized.fyi import report: ${parsed.error.message}`);
    cachedReport = parsed.data as SeizureImportReport;
  }
  return cachedReport;
}

export function getSeizureReleases(): SeizureRelease[] {
  if (!cachedReleases) {
    const parsed = SeizureReleasesSchema.safeParse(loadJson("data/generated/seized-fyi-releases.json"));
    if (!parsed.success) throw new Error(`Invalid seized.fyi releases: ${parsed.error.message}`);
    cachedReleases = parsed.data.releases as SeizureRelease[];
  }
  return cachedReleases;
}

export function getActiveSeizureRecords(): SeizureRecord[] {
  return getSeizureDataset().records.filter((record) => record.activeUpstream);
}

export function getPublishedSeizureRecords(): SeizureRecord[] {
  return getSeizureDataset().records;
}

export function getSeizureRecord(slug: string): SeizureRecord | null {
  return getSeizureDataset().records.find((record) => record.slug === slug) ?? null;
}

export function getSeizureRecordsForActor(actorId: string): SeizureRecord[] {
  return getPublishedSeizureRecords().filter((record) => record.relatedActorIds.includes(actorId));
}

export function getSeizureRecordsForLineageEvent(eventId: string): SeizureRecord[] {
  return getPublishedSeizureRecords().filter((record) => record.relatedLineageEventIds.includes(eventId));
}

export function displaySeizureCategory(category: string | null): string {
  if (!category) return "Unclassified";
  return category
    .split("-")
    .map((part) => part.charAt(0).toLocaleUpperCase("en-US") + part.slice(1))
    .join(" ");
}

export function displayMediaType(mediaType: string, sourceContentType?: string): string {
  if (sourceContentType === "text/html") {
    return mediaType.startsWith("video/") ? "HTML page capture" : "HTML page screenshot";
  }
  return mediaType;
}

export function isAnimatedSeizureMedia(record: SeizureRecord): boolean {
  return record.mediaType === "image/gif";
}

export function isVideoSeizureMedia(record: SeizureRecord): boolean {
  return record.mediaType === "video/mp4" || record.mediaType === "video/webm";
}
