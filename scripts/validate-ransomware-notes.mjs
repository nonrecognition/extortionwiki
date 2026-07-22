#!/usr/bin/env node
import { createHash } from "node:crypto";
import { lstat, readFile, realpath } from "node:fs/promises";
import { join, resolve, sep } from "node:path";

import {
  RansomwareNotesDatasetSchema,
  RansomwareNotesValidationReportSchema
} from "../src/lib/ransomware-notes-schema.mjs";
import {
  GENERATED_DATASET_PATH,
  GENERATED_REPORT_PATH,
  LOCAL_SOURCE_PATH,
  decodeNoteBuffer,
  isSafeRelativePath,
  normalizeNoteSearchText
} from "./lib/ransomware-notes-sync.mjs";

const projectRoot = resolve(process.cwd());
const sourceRoot = join(projectRoot, LOCAL_SOURCE_PATH);
const sourceRootReal = await realpath(sourceRoot);
const datasetRaw = JSON.parse(await readFile(join(projectRoot, GENERATED_DATASET_PATH), "utf8"));
const reportRaw = JSON.parse(await readFile(join(projectRoot, GENERATED_REPORT_PATH), "utf8"));
const dataset = RansomwareNotesDatasetSchema.parse(datasetRaw);
const report = RansomwareNotesValidationReportSchema.parse(reportRaw);
const failures = [];

function assert(condition, message) {
  if (!condition) failures.push(message);
}

function hash(buffer) {
  return "sha256:" + createHash("sha256").update(buffer).digest("hex");
}

assert(dataset.source.commit === report.sourceCommit, "Dataset and validation report commits differ");
assert(dataset.source.localSnapshotPath === LOCAL_SOURCE_PATH, "Unexpected local source snapshot path");
assert(report.summary.imported === dataset.statistics.notes, "Validation report imported count differs");
assert(report.summary.skipped === dataset.statistics.skippedFiles, "Validation report skipped count differs");
assert(report.summary.filesDiscovered === dataset.statistics.filesDiscovered, "Validation report file count differs");

const licensePath = join(sourceRoot, dataset.source.license.sourcePath);
const licenseText = await readFile(licensePath, "utf8");
assert(licenseText === dataset.source.license.text, "Preserved ThreatLabz license text differs from metadata");
assert(licenseText.includes("Copyright (c) 2022 Zscaler ThreatLabz"), "ThreatLabz copyright notice is missing");
assert(licenseText.includes("MIT License"), "ThreatLabz MIT license notice is missing");

for (const note of dataset.notes) {
  assert(isSafeRelativePath(note.sourcePath), note.id + ": unsafe source path");
  const sourcePath = join(sourceRoot, ...note.sourcePath.split("/"));
  let stat;
  try {
    stat = await lstat(sourcePath);
  } catch {
    failures.push(note.id + ": local source file is missing");
    continue;
  }
  assert(stat.isFile(), note.id + ": local source is not a regular file");
  const resolved = await realpath(sourcePath);
  assert(resolved.startsWith(sourceRootReal + sep), note.id + ": local source escapes snapshot root");
  const buffer = await readFile(sourcePath);
  const decoded = decodeNoteBuffer(buffer);
  const rawContent = decoded.text;
  assert(hash(buffer) === note.contentHash, note.id + ": content hash mismatch");
  assert(buffer.length === note.byteLength, note.id + ": byte length mismatch");
  assert(rawContent === note.rawContent, note.id + ": decoded content mismatch");
  assert(decoded.encoding === note.sourceEncoding, note.id + ": source encoding mismatch");
  assert(
    normalizeNoteSearchText(note.rawContent, note.format, note.family, note.filename) === note.normalizedSearchText,
    note.id + ": normalized search text mismatch"
  );
  assert(note.sourceCommit === dataset.source.commit, note.id + ": source commit mismatch");
  assert(note.sourceUrl.includes("/blob/" + dataset.source.commit + "/"), note.id + ": source URL is not commit-pinned");
  assert(note.rawSourceUrl.includes("/" + dataset.source.commit + "/"), note.id + ": raw source URL is not commit-pinned");
}

for (const issue of dataset.issues) {
  assert(isSafeRelativePath(issue.sourcePath), "Validation issue contains unsafe source path: " + issue.sourcePath);
  const issuePath = join(sourceRoot, ...issue.sourcePath.split("/"));
  try {
    const resolved = await realpath(issuePath);
    assert(
      resolved === sourceRootReal || resolved.startsWith(sourceRootReal + sep),
      "Validation issue source escapes snapshot root: " + issue.sourcePath
    );
  } catch {
    failures.push("Validation issue source is missing from snapshot: " + issue.sourcePath);
  }
}

const manifest = JSON.parse(await readFile(join(sourceRoot, "SNAPSHOT.json"), "utf8"));
assert(manifest.commit === dataset.source.commit, "Snapshot manifest commit differs");
assert(manifest.supportedFiles === dataset.statistics.supportedFiles, "Snapshot manifest supported count differs");
assert(manifest.skippedFiles === dataset.statistics.skippedFiles, "Snapshot manifest skipped count differs");

if (failures.length > 0) {
  console.error("Ransomware-notes validation failed with " + failures.length + " issue(s):");
  failures.forEach((failure) => console.error("- " + failure));
  process.exit(1);
}

console.log(
  "Ransomware-notes validation passed: " +
  dataset.statistics.families + " families, " +
  dataset.statistics.notes + " notes, " +
  dataset.statistics.skippedFiles + " skipped file(s), commit " +
  dataset.source.commit + "."
);
