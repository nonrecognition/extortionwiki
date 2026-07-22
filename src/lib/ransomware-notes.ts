import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { RansomwareNotesDatasetSchema } from "./ransomware-notes-schema.mjs";
import {
  negotiationActorSlugForNoteFamily,
  noteFamilySlugForNegotiationActor
} from "./corpus-links.mjs";

export type RansomwareNoteFormat = "text" | "html" | "hta" | "log";
export type RansomwareNoteEncoding = "utf-8" | "utf-16le" | "utf-16be" | "windows-1251" | "windows-1252";

export interface RansomwareNote {
  id: string;
  family: string;
  sourceFamily: string;
  familySlug: string;
  filename: string;
  noteSlug: string;
  format: RansomwareNoteFormat;
  extension: string;
  rawContent: string;
  normalizedSearchText: string;
  sourceEncoding: RansomwareNoteEncoding;
  sourcePath: string;
  sourceUrl: string;
  rawSourceUrl: string;
  sourceCommit: string;
  contentHash: string;
  byteLength: number;
  importedAt: string;
  path: string;
}

export interface RansomwareNoteIssue {
  severity: "warning" | "skipped";
  code: string;
  sourcePath: string;
  family?: string;
  filename?: string;
  bytes?: number;
  reason: string;
}

interface RawRansomwareNoteFamily {
  name: string;
  sourceDirectory: string;
  slug: string;
  path: string;
  noteIds: string[];
  formats: string[];
  sourceFormats: string[];
  supportedFiles: number;
  skippedFiles: number;
  sourceStatus: "complete" | "partial" | "unsupported";
}

export interface RansomwareNoteFamily extends RawRansomwareNoteFamily {
  notes: RansomwareNote[];
}

export interface RansomwareNotesDataset {
  schemaVersion: number;
  source: {
    repository: string;
    owner: string;
    name: string;
    commit: string;
    commitUrl: string;
    snapshotAt: string;
    importedAt: string;
    localSnapshotPath: string;
    license: {
      spdx: "MIT";
      copyright: string;
      sourcePath: "LICENSE";
      text: string;
    };
  };
  statistics: {
    families: number;
    notes: number;
    filesDiscovered: number;
    supportedFiles: number;
    skippedFiles: number;
    unsupportedFiles: number;
    warningFiles: number;
    formats: Record<string, number>;
  };
  families: RansomwareNoteFamily[];
  notes: RansomwareNote[];
  issues: RansomwareNoteIssue[];
}

interface RawRansomwareNotesDataset extends Omit<RansomwareNotesDataset, "families"> {
  families: RawRansomwareNoteFamily[];
}

function loadRansomwareNotesDataset(): RansomwareNotesDataset {
  const path = resolve(process.cwd(), "data/generated/ransomware-notes.json");
  const parsedJson = JSON.parse(readFileSync(path, "utf8")) as unknown;
  const parsed = RansomwareNotesDatasetSchema.safeParse(parsedJson);
  if (!parsed.success) {
    throw new Error(`Invalid generated ransomware-notes dataset: ${parsed.error.message}`);
  }

  const raw = parsed.data as RawRansomwareNotesDataset;
  const notesById = new Map(raw.notes.map((note) => [note.id, note]));
  const families = raw.families.map((family) => ({
    ...family,
    notes: family.noteIds.map((id) => {
      const note = notesById.get(id);
      if (!note) throw new Error(`Ransomware-note family ${family.slug} references missing note ${id}.`);
      return note;
    })
  }));

  return { ...raw, families };
}

let cachedDataset: RansomwareNotesDataset | undefined;

export function getRansomwareNotesDataset(): RansomwareNotesDataset {
  cachedDataset ??= loadRansomwareNotesDataset();
  return cachedDataset;
}

export function getRansomwareNoteFamily(slug: string): RansomwareNoteFamily | null {
  return getRansomwareNotesDataset().families.find((family) => family.slug === slug) ?? null;
}

export function getRansomwareNoteFamilyForActor(actorSlug: string): RansomwareNoteFamily | null {
  const familySlug = noteFamilySlugForNegotiationActor(actorSlug) as string | null;
  return familySlug ? getRansomwareNoteFamily(familySlug) : null;
}

export function getNegotiationActorSlugForFamily(familySlug: string): string | null {
  return negotiationActorSlugForNoteFamily(familySlug) as string | null;
}

export function formatNoteFormat(format: RansomwareNoteFormat): string {
  return ({ text: "Plain text", html: "HTML source", hta: "HTA source", log: "Log text" })[format];
}

export function formatSourceStatus(status: RansomwareNoteFamily["sourceStatus"]): string {
  return ({ complete: "Complete", partial: "Partial", unsupported: "Unsupported source only" })[status];
}

export function shortContentHash(hash: string): string {
  return hash.replace(/^sha256:/, "").slice(0, 16) + "…";
}

export function noteContentForDisplay(rawContent: string): string {
  return rawContent.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/gu, (character) => {
    const code = character.codePointAt(0);
    return code === undefined ? character : `\\u${code.toString(16).padStart(4, "0")}`;
  });
}

export function noteHasDisplayEscapes(rawContent: string): boolean {
  return /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(rawContent);
}
