import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import {
  copyFile,
  lstat,
  mkdir,
  readFile,
  readdir,
  realpath,
  rename,
  rm,
  writeFile
} from "node:fs/promises";
import { dirname, extname, isAbsolute, join, relative, resolve, sep } from "node:path";

import {
  RANSOMWARE_NOTES_SCHEMA_VERSION,
  RansomwareNotesDatasetSchema,
  RansomwareNotesValidationReportSchema
} from "../../src/lib/ransomware-notes-schema.mjs";

export const THREATLABZ_REPOSITORY = "https://github.com/ThreatLabz/ransomware_notes";
export const DEFAULT_MAX_NOTE_BYTES = 1024 * 1024;
export const LOCAL_SOURCE_PATH = "data/sources/threatlabz-ransomware-notes";
export const GENERATED_DATASET_PATH = "data/generated/ransomware-notes.json";
export const GENERATED_REPORT_PATH = "data/generated/ransomware-notes-validation.json";

const FORMAT_BY_EXTENSION = Object.freeze({
  ".txt": "text",
  ".txtt": "text",
  ".xt": "text",
  ".me": "text",
  ".readme_to_restore": "text",
  ".html": "html",
  ".htm": "html",
  ".hta": "hta",
  ".log": "log"
});

const FAMILY_DISPLAY_OVERRIDES = Object.freeze({
  "0apt": "0APT",
  "3am": "3AM",
  "8base": "8Base",
  alphv: "ALPHV",
  ftcode: "FTCode",
  inc: "INC",
  lv: "LV",
  m3rx: "M3RX",
  wa: "WA"
});

// ICU 77 (used by Node 22.16 on Cloudflare Pages) maps the Windows-1252
// punctuation range to C1 controls, while newer ICU releases use the actual
// Windows-1252 code points. Keep archival decoding independent of host ICU.
const WINDOWS_1252_C1_CODE_UNITS = Object.freeze([
  0x20ac, 0x0081, 0x201a, 0x0192, 0x201e, 0x2026, 0x2020, 0x2021,
  0x02c6, 0x2030, 0x0160, 0x2039, 0x0152, 0x008d, 0x017d, 0x008f,
  0x0090, 0x2018, 0x2019, 0x201c, 0x201d, 0x2022, 0x2013, 0x2014,
  0x02dc, 0x2122, 0x0161, 0x203a, 0x0153, 0x009d, 0x017e, 0x0178
]);

function toPosix(value) {
  return value.split(sep).join("/");
}

export function isSafeRelativePath(value) {
  if (typeof value !== "string" || value.length === 0 || isAbsolute(value)) return false;
  if (/[\u0000-\u001f\u007f]/u.test(value)) return false;
  const normalized = value.replaceAll("\\", "/");
  const parts = normalized.split("/");
  if (parts.some((part) => part.length === 0 || part === "." || part === "..")) return false;
  return normalized === parts.join("/");
}

export function slugifyNoteValue(value) {
  return value
    .normalize("NFKD")
    .toLocaleLowerCase("en-US")
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 96) || "note";
}

export function displayFamilyName(sourceFamily) {
  const override = FAMILY_DISPLAY_OVERRIDES[sourceFamily.toLocaleLowerCase("en-US")];
  if (override) return override;
  return sourceFamily
    .replaceAll("_", " ")
    .replaceAll("-", " ")
    .split(/\s+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toLocaleUpperCase("en-US") + part.slice(1))
    .join(" ");
}

function shortHash(value) {
  return createHash("sha256").update(value).digest("hex").slice(0, 10);
}

function uniqueSlug(preferred, identity, used) {
  const base = slugifyNoteValue(preferred);
  let candidate = base;
  if (used.has(candidate)) candidate = base + "-" + shortHash(identity);
  let counter = 2;
  while (used.has(candidate)) {
    candidate = base + "-" + shortHash(identity + ":" + counter);
    counter += 1;
  }
  used.add(candidate);
  return candidate;
}

function sha256(buffer) {
  return "sha256:" + createHash("sha256").update(buffer).digest("hex");
}

function fileExtension(filename) {
  const extension = extname(filename).toLocaleLowerCase("en-US");
  return extension || "(none)";
}

function encodeSourcePath(sourcePath) {
  return sourcePath.split("/").map((part) => encodeURIComponent(part)).join("/");
}

function sourceUrls(commit, sourcePath) {
  const encoded = encodeSourcePath(sourcePath);
  return {
    sourceUrl: THREATLABZ_REPOSITORY + "/blob/" + commit + "/" + encoded,
    rawSourceUrl: "https://raw.githubusercontent.com/ThreatLabz/ransomware_notes/" + commit + "/" + encoded
  };
}

function declaredEncoding(buffer) {
  const header = buffer.subarray(0, Math.min(buffer.length, 8192)).toString("latin1");
  const match = header.match(/charset\s*=\s*["']?\s*([a-z0-9._-]+)/i);
  if (!match) return null;
  const label = match[1].toLocaleLowerCase("en-US");
  if (["windows-1251", "cp1251", "win-1251"].includes(label)) return "windows-1251";
  if (["windows-1252", "cp1252", "iso-8859-1", "latin1"].includes(label)) return "windows-1252";
  if (["utf-16", "utf-16le"].includes(label)) return "utf-16le";
  if (label === "utf-16be") return "utf-16be";
  if (["utf-8", "utf8"].includes(label)) return "utf-8";
  return null;
}

function decodeWindows1252(buffer) {
  const chunkSize = 8192;
  let decoded = "";
  for (let offset = 0; offset < buffer.length; offset += chunkSize) {
    const end = Math.min(offset + chunkSize, buffer.length);
    const codeUnits = [];
    for (let index = offset; index < end; index += 1) {
      const byte = buffer[index];
      codeUnits.push(
        byte >= 0x80 && byte <= 0x9f
          ? WINDOWS_1252_C1_CODE_UNITS[byte - 0x80]
          : byte
      );
    }
    decoded += String.fromCharCode(...codeUnits);
  }
  return decoded;
}

function decodeWith(label, buffer) {
  const decoded = label === "windows-1252"
    ? decodeWindows1252(buffer)
    : new TextDecoder(label).decode(buffer);
  return decoded.replace(/^\uFEFF/u, "");
}

function legacyEncoding(buffer) {
  const declared = declaredEncoding(buffer);
  if (declared && declared !== "utf-8") return declared;

  const as1251 = decodeWith("windows-1251", buffer);
  const cyrillic = (as1251.match(/[\u0400-\u04ff]/gu) ?? []).length;
  const latin = (as1251.match(/[a-z]/giu) ?? []).length;
  return cyrillic >= 8 && cyrillic > latin * 0.08 ? "windows-1251" : "windows-1252";
}

export function decodeNoteBuffer(buffer) {
  if (!Buffer.isBuffer(buffer)) buffer = Buffer.from(buffer);

  if (buffer.length >= 2 && buffer[0] === 0xff && buffer[1] === 0xfe) {
    return {
      text: decodeWith("utf-16le", buffer),
      encoding: "utf-16le",
      warning: "UTF-16LE source decoded for presentation; original bytes remain in the local snapshot."
    };
  }
  if (buffer.length >= 2 && buffer[0] === 0xfe && buffer[1] === 0xff) {
    return {
      text: decodeWith("utf-16be", buffer),
      encoding: "utf-16be",
      warning: "UTF-16BE source decoded for presentation; original bytes remain in the local snapshot."
    };
  }

  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(buffer).replace(/^\uFEFF/u, "");
    return { text, encoding: "utf-8", warning: null };
  } catch {
    const encoding = legacyEncoding(buffer);
    return {
      text: decodeWith(encoding, buffer),
      encoding,
      warning: "Invalid UTF-8 source decoded as " + encoding + "; original bytes remain in the local snapshot."
    };
  }
}

function decodeEntitiesForSearch(value) {
  const named = {
    amp: "&",
    apos: "'",
    gt: ">",
    lt: "<",
    nbsp: " ",
    quot: "\""
  };
  return value.replace(/&(#x[0-9a-f]+|#[0-9]+|amp|apos|gt|lt|nbsp|quot);/gi, (entity, code) => {
    const lower = code.toLocaleLowerCase("en-US");
    if (lower.startsWith("#x")) {
      const point = Number.parseInt(lower.slice(2), 16);
      return Number.isSafeInteger(point) && point <= 0x10ffff ? String.fromCodePoint(point) : entity;
    }
    if (lower.startsWith("#")) {
      const point = Number.parseInt(lower.slice(1), 10);
      return Number.isSafeInteger(point) && point <= 0x10ffff ? String.fromCodePoint(point) : entity;
    }
    return named[lower] ?? entity;
  });
}

export function normalizeNoteSearchText(rawContent, format, family, filename) {
  let searchable = rawContent;
  if (format === "html" || format === "hta") {
    searchable = searchable
      .replace(/<(script|style|noscript)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, " ")
      .replace(/<!--[\s\S]*?-->/g, " ")
      .replace(/<[^>]*>/g, " ");
  }
  searchable = decodeEntitiesForSearch(searchable)
    .normalize("NFKC")
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/gu, " ")
    .replace(/\s+/gu, " ")
    .trim();
  return [family, filename, searchable].filter(Boolean).join(" ").trim();
}

async function walkFamilyDirectory(root, directory, discovered, issues) {
  const entries = await readdir(directory, { withFileTypes: true });
  entries.sort((left, right) => left.name.localeCompare(right.name));

  for (const entry of entries) {
    const fullPath = join(directory, entry.name);
    const sourcePath = toPosix(relative(root, fullPath));

    if (!isSafeRelativePath(sourcePath)) {
      issues.push({
        severity: "skipped",
        code: "unsafe-path",
        sourcePath: sourcePath || "(invalid)",
        reason: "Path is absolute, traverses a parent directory, or contains control characters."
      });
      discovered.count += 1;
      continue;
    }

    const stat = await lstat(fullPath);
    if (stat.isSymbolicLink()) {
      let reason = "Symbolic links are not imported.";
      try {
        const target = await realpath(fullPath);
        const rootReal = await realpath(root);
        if (!target.startsWith(rootReal + sep)) reason = "Symbolic link resolves outside the dataset root.";
      } catch {
        reason = "Symbolic link target cannot be resolved.";
      }
      issues.push({
        severity: "skipped",
        code: reason.includes("outside") ? "symlink-outside-root" : "symlink-not-supported",
        sourcePath,
        bytes: stat.size,
        reason
      });
      discovered.count += 1;
      continue;
    }

    if (stat.isDirectory()) {
      await walkFamilyDirectory(root, fullPath, discovered, issues);
      continue;
    }

    if (!stat.isFile()) {
      issues.push({
        severity: "skipped",
        code: "unsupported-file-kind",
        sourcePath,
        bytes: stat.size,
        reason: "Only regular files are supported."
      });
      discovered.count += 1;
      continue;
    }

    discovered.count += 1;
    discovered.files.push({ fullPath, sourcePath, bytes: stat.size });
  }
}

export function readGitMetadata(sourceRoot) {
  const commit = execFileSync("git", ["rev-parse", "HEAD"], {
    cwd: sourceRoot,
    encoding: "utf8"
  }).trim();
  const snapshotAt = execFileSync("git", ["show", "-s", "--format=%cI", "HEAD"], {
    cwd: sourceRoot,
    encoding: "utf8"
  }).trim();
  if (!/^[a-f0-9]{40}$/.test(commit)) throw new Error("Upstream checkout did not produce a full commit SHA.");
  if (Number.isNaN(new Date(snapshotAt).valueOf())) throw new Error("Upstream commit timestamp is invalid.");
  return { commit, snapshotAt };
}

export async function buildRansomwareNotesDataset(options) {
  const sourceRoot = resolve(options.sourceRoot);
  const rootReal = await realpath(sourceRoot);
  const commit = options.commit;
  const snapshotAt = options.snapshotAt;
  const importedAt = options.importedAt ?? new Date().toISOString();
  const maxBytes = options.maxBytes ?? DEFAULT_MAX_NOTE_BYTES;

  if (!/^[a-f0-9]{40}$/.test(commit)) throw new Error("A full 40-character source commit SHA is required.");
  if (Number.isNaN(new Date(snapshotAt).valueOf())) throw new Error("A valid source snapshot timestamp is required.");
  if (Number.isNaN(new Date(importedAt).valueOf())) throw new Error("A valid import timestamp is required.");

  const licensePath = join(sourceRoot, "LICENSE");
  const licenseText = await readFile(licensePath, "utf8");
  const copyright = licenseText.split(/\r?\n/).find((line) => line.startsWith("Copyright")) ?? "Copyright (c) 2022 Zscaler ThreatLabz";
  const rootEntries = await readdir(sourceRoot, { withFileTypes: true });
  rootEntries.sort((left, right) => left.name.localeCompare(right.name));

  const issues = [];
  const discovered = { count: 0, files: [] };
  const familyDirectories = [];

  for (const entry of rootEntries) {
    if (entry.name === ".git") continue;
    if (entry.isSymbolicLink()) {
      const fullPath = join(sourceRoot, entry.name);
      const stat = await lstat(fullPath);
      let reason = "Top-level symbolic links are not imported.";
      try {
        const target = await realpath(fullPath);
        if (!target.startsWith(rootReal + sep)) reason = "Top-level symbolic link resolves outside the dataset root.";
      } catch {
        reason = "Top-level symbolic link target cannot be resolved.";
      }
      issues.push({
        severity: "skipped",
        code: reason.includes("outside") ? "symlink-outside-root" : "symlink-not-supported",
        sourcePath: entry.name,
        bytes: stat.size,
        reason
      });
      discovered.count += 1;
      continue;
    }
    if (entry.isDirectory()) {
      const sourceDirectory = entry.name;
      if (!isSafeRelativePath(sourceDirectory)) {
        issues.push({
          severity: "skipped",
          code: "malformed-family-name",
          sourcePath: sourceDirectory,
          family: sourceDirectory,
          reason: "Family directory name is empty, unsafe, or contains control characters."
        });
        continue;
      }
      familyDirectories.push(sourceDirectory);
      await walkFamilyDirectory(sourceRoot, join(sourceRoot, sourceDirectory), discovered, issues);
    }
  }

  const familySlugs = new Set();
  const familyState = new Map();
  for (const sourceDirectory of familyDirectories) {
    const slug = uniqueSlug(sourceDirectory, sourceDirectory, familySlugs);
    familyState.set(sourceDirectory, {
      name: displayFamilyName(sourceDirectory),
      sourceDirectory,
      slug,
      path: "/notes/" + slug + "/",
      noteIds: [],
      formats: new Set(),
      sourceFormats: new Set(),
      skippedFiles: 0
    });
  }

  const filesByFamily = new Map();
  for (const file of discovered.files) {
    const sourceFamily = file.sourcePath.split("/")[0];
    const collection = filesByFamily.get(sourceFamily) ?? [];
    collection.push(file);
    filesByFamily.set(sourceFamily, collection);
  }
  for (const collection of filesByFamily.values()) {
    collection.sort((left, right) => left.sourcePath.localeCompare(right.sourcePath));
  }

  const notes = [];
  const copiedSourcePaths = ["LICENSE", "README.md"];
  const formatCounts = {};

  for (const sourceDirectory of familyDirectories) {
    const family = familyState.get(sourceDirectory);
    const usedNoteSlugs = new Set();
    const familyFiles = filesByFamily.get(sourceDirectory) ?? [];

    for (const file of familyFiles) {
      copiedSourcePaths.push(file.sourcePath);
      const filename = file.sourcePath.split("/").at(-1);
      const extension = fileExtension(filename);
      family.sourceFormats.add(extension);

      if (!isSafeRelativePath(file.sourcePath) || !isSafeRelativePath(filename)) {
        issues.push({
          severity: "skipped",
          code: "malformed-filename",
          sourcePath: file.sourcePath,
          family: family.name,
          filename,
          bytes: file.bytes,
          reason: "Filename is empty, unsafe, or contains control characters."
        });
        family.skippedFiles += 1;
        continue;
      }

      const resolvedFile = await realpath(file.fullPath);
      if (!resolvedFile.startsWith(rootReal + sep)) {
        issues.push({
          severity: "skipped",
          code: "unsafe-path",
          sourcePath: file.sourcePath,
          family: family.name,
          filename,
          bytes: file.bytes,
          reason: "Resolved file path escapes the dataset root."
        });
        family.skippedFiles += 1;
        continue;
      }

      const format = FORMAT_BY_EXTENSION[extension];
      if (!format) {
        issues.push({
          severity: "skipped",
          code: "unsupported-format",
          sourcePath: file.sourcePath,
          family: family.name,
          filename,
          bytes: file.bytes,
          reason: "Unsupported file format " + extension + "; raw bytes remain in the local source snapshot."
        });
        family.skippedFiles += 1;
        continue;
      }

      if (file.bytes > maxBytes) {
        issues.push({
          severity: "skipped",
          code: "oversized-file",
          sourcePath: file.sourcePath,
          family: family.name,
          filename,
          bytes: file.bytes,
          reason: "File exceeds the configured " + maxBytes + "-byte import limit."
        });
        family.skippedFiles += 1;
        continue;
      }

      const buffer = await readFile(file.fullPath);
      if (buffer.length === 0) {
        issues.push({
          severity: "skipped",
          code: "empty-file",
          sourcePath: file.sourcePath,
          family: family.name,
          filename,
          bytes: 0,
          reason: "Empty note files are not rendered."
        });
        family.skippedFiles += 1;
        continue;
      }

      const decoded = decodeNoteBuffer(buffer);
      if (decoded.text.trim().length === 0) {
        issues.push({
          severity: "skipped",
          code: "empty-decoded-content",
          sourcePath: file.sourcePath,
          family: family.name,
          filename,
          bytes: buffer.length,
          reason: "Decoded note contains no visible text."
        });
        family.skippedFiles += 1;
        continue;
      }

      if (decoded.warning) {
        issues.push({
          severity: "warning",
          code: "non-utf8-decoding",
          sourcePath: file.sourcePath,
          family: family.name,
          filename,
          bytes: buffer.length,
          reason: decoded.warning
        });
      }

      const noteSlug = uniqueSlug(filename, file.sourcePath, usedNoteSlugs);
      const id = "note-" + family.slug + "-" + noteSlug;
      const urls = sourceUrls(commit, file.sourcePath);
      const rawContent = decoded.text;
      const note = {
        id,
        family: family.name,
        sourceFamily: sourceDirectory,
        familySlug: family.slug,
        filename,
        noteSlug,
        format,
        extension,
        rawContent,
        normalizedSearchText: normalizeNoteSearchText(rawContent, format, family.name, filename),
        sourceEncoding: decoded.encoding,
        sourcePath: file.sourcePath,
        sourceUrl: urls.sourceUrl,
        rawSourceUrl: urls.rawSourceUrl,
        sourceCommit: commit,
        contentHash: sha256(buffer),
        byteLength: buffer.length,
        importedAt,
        path: "/notes/" + family.slug + "/" + noteSlug + "/"
      };
      notes.push(note);
      family.noteIds.push(id);
      family.formats.add(extension);
      formatCounts[extension] = (formatCounts[extension] ?? 0) + 1;
    }
  }

  const families = [...familyState.values()]
    .map((family) => {
      const skippedFiles = issues.filter((issue) =>
        issue.severity === "skipped" && issue.sourcePath.split("/")[0] === family.sourceDirectory
      ).length;
      return {
        name: family.name,
        sourceDirectory: family.sourceDirectory,
        slug: family.slug,
        path: family.path,
        noteIds: family.noteIds,
        formats: [...family.formats].sort(),
        sourceFormats: [...family.sourceFormats].sort(),
        supportedFiles: family.noteIds.length,
        skippedFiles,
        sourceStatus: family.noteIds.length === 0
          ? "unsupported"
          : skippedFiles > 0
            ? "partial"
            : "complete"
      };
    })
    .sort((left, right) => left.name.localeCompare(right.name));

  notes.sort((left, right) =>
    left.family.localeCompare(right.family) || left.filename.localeCompare(right.filename)
  );

  const skippedIssues = issues.filter((issue) => issue.severity === "skipped");
  const warningPaths = new Set(
    issues.filter((issue) => issue.severity === "warning").map((issue) => issue.sourcePath)
  );
  const dataset = {
    schemaVersion: RANSOMWARE_NOTES_SCHEMA_VERSION,
    source: {
      repository: THREATLABZ_REPOSITORY,
      owner: "ThreatLabz",
      name: "ransomware_notes",
      commit,
      commitUrl: THREATLABZ_REPOSITORY + "/commit/" + commit,
      snapshotAt,
      importedAt,
      localSnapshotPath: LOCAL_SOURCE_PATH,
      license: {
        spdx: "MIT",
        copyright,
        sourcePath: "LICENSE",
        text: licenseText
      }
    },
    statistics: {
      families: families.length,
      notes: notes.length,
      filesDiscovered: discovered.count,
      supportedFiles: notes.length,
      skippedFiles: skippedIssues.length,
      unsupportedFiles: skippedIssues.filter((issue) => issue.code === "unsupported-format").length,
      warningFiles: warningPaths.size,
      formats: Object.fromEntries(Object.entries(formatCounts).sort())
    },
    families,
    notes,
    issues
  };

  const parsedDataset = RansomwareNotesDatasetSchema.safeParse(dataset);
  if (!parsedDataset.success) {
    throw new Error("Generated ransomware-notes dataset is invalid: " + parsedDataset.error.message);
  }

  const report = {
    schemaVersion: RANSOMWARE_NOTES_SCHEMA_VERSION,
    sourceCommit: commit,
    generatedAt: importedAt,
    summary: {
      filesDiscovered: discovered.count,
      imported: notes.length,
      skipped: skippedIssues.length,
      warnings: issues.filter((issue) => issue.severity === "warning").length
    },
    issues
  };
  const parsedReport = RansomwareNotesValidationReportSchema.safeParse(report);
  if (!parsedReport.success) {
    throw new Error("Generated ransomware-notes report is invalid: " + parsedReport.error.message);
  }

  return {
    dataset: parsedDataset.data,
    report: parsedReport.data,
    copiedSourcePaths: [...new Set(copiedSourcePaths)].sort()
  };
}

async function writeJsonAtomic(path, value) {
  await mkdir(dirname(path), { recursive: true });
  const temporary = path + ".tmp-" + process.pid;
  await writeFile(temporary, JSON.stringify(value, null, 2) + "\n", "utf8");
  await rename(temporary, path);
}

export async function writeRansomwareNotesSnapshot(options) {
  const projectRoot = resolve(options.projectRoot);
  const sourceRoot = resolve(options.sourceRoot);
  const result = await buildRansomwareNotesDataset(options);
  const sourcesRoot = join(projectRoot, "data", "sources");
  const targetRoot = join(projectRoot, LOCAL_SOURCE_PATH);
  const stageRoot = join(sourcesRoot, ".threatlabz-ransomware-notes-stage-" + process.pid);

  await mkdir(sourcesRoot, { recursive: true });
  await rm(stageRoot, { recursive: true, force: true });
  await mkdir(stageRoot, { recursive: true });

  for (const sourcePath of result.copiedSourcePaths) {
    if (!isSafeRelativePath(sourcePath)) throw new Error("Refusing to copy unsafe source path: " + sourcePath);
    const from = join(sourceRoot, ...sourcePath.split("/"));
    const stat = await lstat(from);
    if (!stat.isFile()) continue;
    const to = join(stageRoot, ...sourcePath.split("/"));
    await mkdir(dirname(to), { recursive: true });
    await copyFile(from, to);
  }

  const manifest = {
    schemaVersion: RANSOMWARE_NOTES_SCHEMA_VERSION,
    repository: THREATLABZ_REPOSITORY,
    commit: result.dataset.source.commit,
    snapshotAt: result.dataset.source.snapshotAt,
    importedAt: result.dataset.source.importedAt,
    filesDiscovered: result.dataset.statistics.filesDiscovered,
    supportedFiles: result.dataset.statistics.supportedFiles,
    skippedFiles: result.dataset.statistics.skippedFiles,
    generatedDataset: GENERATED_DATASET_PATH,
    validationReport: GENERATED_REPORT_PATH
  };
  await writeJsonAtomic(join(stageRoot, "SNAPSHOT.json"), manifest);

  await rm(targetRoot, { recursive: true, force: true });
  await rename(stageRoot, targetRoot);
  await writeJsonAtomic(join(projectRoot, GENERATED_DATASET_PATH), result.dataset);
  await writeJsonAtomic(join(projectRoot, GENERATED_REPORT_PATH), result.report);

  return result;
}
