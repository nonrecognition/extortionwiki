import { z } from "zod";

export const RANSOMWARE_NOTES_SCHEMA_VERSION = 1;
export const NOTE_FORMAT_VALUES = ["text", "html", "hta", "log"];
export const NOTE_ENCODING_VALUES = [
  "utf-8",
  "utf-16le",
  "utf-16be",
  "windows-1251",
  "windows-1252"
];

const IsoTimestampSchema = z.string().datetime({ offset: true });
const SlugSchema = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
const Sha256Schema = z.string().regex(/^sha256:[a-f0-9]{64}$/);
const CommitSchema = z.string().regex(/^[a-f0-9]{40}$/);

export const RansomwareNoteIssueSchema = z.object({
  severity: z.enum(["warning", "skipped"]),
  code: z.string().min(1),
  sourcePath: z.string().min(1),
  family: z.string().min(1).optional(),
  filename: z.string().min(1).optional(),
  bytes: z.number().int().nonnegative().optional(),
  reason: z.string().min(1)
});

export const RansomwareNoteRecordSchema = z.object({
  id: z.string().regex(/^note-[a-z0-9]+(?:-[a-z0-9]+)*$/),
  family: z.string().min(1),
  sourceFamily: z.string().min(1),
  familySlug: SlugSchema,
  filename: z.string().min(1),
  noteSlug: SlugSchema,
  format: z.enum(["text", "html", "hta", "log"]),
  extension: z.string().min(1),
  rawContent: z.string().min(1),
  normalizedSearchText: z.string().min(1),
  sourceEncoding: z.enum([
    "utf-8",
    "utf-16le",
    "utf-16be",
    "windows-1251",
    "windows-1252"
  ]),
  sourcePath: z.string().min(1),
  sourceUrl: z.string().url(),
  rawSourceUrl: z.string().url(),
  sourceCommit: CommitSchema,
  contentHash: Sha256Schema,
  byteLength: z.number().int().positive(),
  importedAt: IsoTimestampSchema,
  path: z.string().regex(/^\/notes\/[a-z0-9-]+\/[a-z0-9-]+\/$/)
});

export const RansomwareNoteFamilySchema = z.object({
  name: z.string().min(1),
  sourceDirectory: z.string().min(1),
  slug: SlugSchema,
  path: z.string().regex(/^\/notes\/[a-z0-9-]+\/$/),
  noteIds: z.array(z.string().min(1)),
  formats: z.array(z.string().min(1)),
  sourceFormats: z.array(z.string().min(1)),
  supportedFiles: z.number().int().nonnegative(),
  skippedFiles: z.number().int().nonnegative(),
  sourceStatus: z.enum(["complete", "partial", "unsupported"])
});

export const RansomwareNotesSourceSchema = z.object({
  repository: z.literal("https://github.com/ThreatLabz/ransomware_notes"),
  owner: z.literal("ThreatLabz"),
  name: z.literal("ransomware_notes"),
  commit: CommitSchema,
  commitUrl: z.string().url(),
  snapshotAt: IsoTimestampSchema,
  importedAt: IsoTimestampSchema,
  localSnapshotPath: z.literal("data/sources/threatlabz-ransomware-notes"),
  license: z.object({
    spdx: z.literal("MIT"),
    copyright: z.string().min(1),
    sourcePath: z.literal("LICENSE"),
    text: z.string().min(1)
  })
});

export const RansomwareNotesStatisticsSchema = z.object({
  families: z.number().int().nonnegative(),
  notes: z.number().int().nonnegative(),
  filesDiscovered: z.number().int().nonnegative(),
  supportedFiles: z.number().int().nonnegative(),
  skippedFiles: z.number().int().nonnegative(),
  unsupportedFiles: z.number().int().nonnegative(),
  warningFiles: z.number().int().nonnegative(),
  formats: z.record(z.string(), z.number().int().nonnegative())
});

function addDuplicateIssues(values, label, ctx) {
  const seen = new Set();
  for (const value of values) {
    if (seen.has(value)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Duplicate " + label + ": " + value
      });
    }
    seen.add(value);
  }
}

export const RansomwareNotesDatasetSchema = z.object({
  schemaVersion: z.literal(RANSOMWARE_NOTES_SCHEMA_VERSION),
  source: RansomwareNotesSourceSchema,
  statistics: RansomwareNotesStatisticsSchema,
  families: z.array(RansomwareNoteFamilySchema),
  notes: z.array(RansomwareNoteRecordSchema),
  issues: z.array(RansomwareNoteIssueSchema)
}).superRefine((dataset, ctx) => {
  addDuplicateIssues(dataset.notes.map((note) => note.id), "note ID", ctx);
  addDuplicateIssues(
    dataset.notes.map((note) => note.familySlug + "/" + note.noteSlug),
    "note route slug",
    ctx
  );
  addDuplicateIssues(dataset.notes.map((note) => note.sourcePath), "note source path", ctx);
  addDuplicateIssues(dataset.notes.map((note) => note.path), "note route", ctx);
  addDuplicateIssues(dataset.families.map((family) => family.slug), "family slug", ctx);
  addDuplicateIssues(dataset.families.map((family) => family.path), "family route", ctx);
  addDuplicateIssues(
    dataset.families.map((family) => family.sourceDirectory),
    "family source directory",
    ctx
  );

  const notesById = new Map(dataset.notes.map((note) => [note.id, note]));
  const familyBySlug = new Map(dataset.families.map((family) => [family.slug, family]));
  const assignedNoteIds = [];

  for (const family of dataset.families) {
    addDuplicateIssues(family.noteIds, "note ID in family " + family.slug, ctx);
    if (family.supportedFiles !== family.noteIds.length) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Family supported-file count mismatch: " + family.slug
      });
    }
    for (const noteId of family.noteIds) {
      assignedNoteIds.push(noteId);
      const note = notesById.get(noteId);
      if (!note) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Family references missing note: " + noteId
        });
      } else if (note.familySlug !== family.slug) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Note assigned to wrong family: " + noteId
        });
      }
    }
  }

  for (const note of dataset.notes) {
    if (!familyBySlug.has(note.familySlug)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Note references missing family: " + note.id
      });
    }
  }

  addDuplicateIssues(assignedNoteIds, "family note assignment", ctx);

  const skipped = dataset.issues.filter((issue) => issue.severity === "skipped");
  const unsupported = skipped.filter((issue) => issue.code === "unsupported-format");
  const warnings = dataset.issues.filter((issue) => issue.severity === "warning");

  const expected = {
    families: dataset.families.length,
    notes: dataset.notes.length,
    supportedFiles: dataset.notes.length,
    skippedFiles: skipped.length,
    unsupportedFiles: unsupported.length,
    warningFiles: new Set(warnings.map((issue) => issue.sourcePath)).size
  };

  for (const [key, value] of Object.entries(expected)) {
    if (dataset.statistics[key] !== value) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Statistics mismatch for " + key
      });
    }
  }

  if (dataset.statistics.filesDiscovered !== dataset.statistics.supportedFiles + dataset.statistics.skippedFiles) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: "Discovered-file total does not equal supported plus skipped files"
    });
  }
});

export const RansomwareNotesValidationReportSchema = z.object({
  schemaVersion: z.literal(RANSOMWARE_NOTES_SCHEMA_VERSION),
  sourceCommit: CommitSchema,
  generatedAt: IsoTimestampSchema,
  summary: z.object({
    filesDiscovered: z.number().int().nonnegative(),
    imported: z.number().int().nonnegative(),
    skipped: z.number().int().nonnegative(),
    warnings: z.number().int().nonnegative()
  }),
  issues: z.array(RansomwareNoteIssueSchema)
});
