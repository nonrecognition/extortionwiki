import siteUpdatesSource from "../../data/site-updates.json";
import { SiteUpdatesDatasetSchema } from "./site-updates-schema.mjs";

export type SiteUpdateKind = "added" | "changed" | "fixed" | "data" | "security" | "removed";

export interface SiteUpdateChange {
  kind: SiteUpdateKind;
  area: string;
  description: string;
}

export interface SiteUpdateLink {
  label: string;
  href: string;
}

export interface SiteUpdateEntry {
  id: string;
  date: string;
  title: string;
  summary: string;
  changes: SiteUpdateChange[];
  links: SiteUpdateLink[];
}

export interface SiteUpdatesDataset {
  schemaVersion: 1;
  entries: SiteUpdateEntry[];
}

function loadSiteUpdates(): SiteUpdatesDataset {
  const parsed = SiteUpdatesDatasetSchema.safeParse(siteUpdatesSource as unknown);
  if (!parsed.success) {
    throw new Error(`Invalid site updates dataset: ${parsed.error.message}`);
  }
  return parsed.data as SiteUpdatesDataset;
}

export function getSiteUpdates(): SiteUpdatesDataset {
  return loadSiteUpdates();
}

export function formatSiteUpdateKind(kind: SiteUpdateKind): string {
  return ({
    added: "Added",
    changed: "Changed",
    fixed: "Fixed",
    data: "Dataset",
    security: "Security",
    removed: "Removed"
  })[kind];
}

export function siteUpdateDate(date: string): Date {
  return new Date(`${date}T00:00:00.000Z`);
}
