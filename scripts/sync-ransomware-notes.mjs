#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";

import {
  DEFAULT_MAX_NOTE_BYTES,
  THREATLABZ_REPOSITORY,
  readGitMetadata,
  writeRansomwareNotesSnapshot
} from "./lib/ransomware-notes-sync.mjs";

function parseArguments(argv) {
  const options = {
    source: null,
    projectRoot: process.cwd(),
    importedAt: null,
    maxBytes: DEFAULT_MAX_NOTE_BYTES
  };
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    const value = argv[index + 1];
    if (argument === "--source" && value) {
      options.source = resolve(value);
      index += 1;
    } else if (argument === "--project-root" && value) {
      options.projectRoot = resolve(value);
      index += 1;
    } else if (argument === "--imported-at" && value) {
      options.importedAt = value;
      index += 1;
    } else if (argument === "--max-bytes" && value) {
      options.maxBytes = Number(value);
      index += 1;
    } else if (argument === "--help") {
      console.log("Usage: node scripts/sync-ransomware-notes.mjs [--source CHECKOUT] [--project-root PATH] [--imported-at ISO] [--max-bytes N]");
      process.exit(0);
    } else {
      throw new Error("Unknown or incomplete argument: " + argument);
    }
  }
  if (!Number.isSafeInteger(options.maxBytes) || options.maxBytes <= 0) {
    throw new Error("--max-bytes must be a positive integer.");
  }
  return options;
}

const options = parseArguments(process.argv.slice(2));
let temporaryCheckout = null;

try {
  let sourceRoot = options.source;
  if (!sourceRoot) {
    temporaryCheckout = await mkdtemp(resolve(tmpdir(), "extortion-wiki-ransomware-notes-"));
    execFileSync("git", ["clone", "--quiet", THREATLABZ_REPOSITORY + ".git", temporaryCheckout], {
      stdio: "inherit"
    });
    sourceRoot = temporaryCheckout;
  }

  const git = readGitMetadata(sourceRoot);
  const result = await writeRansomwareNotesSnapshot({
    sourceRoot,
    projectRoot: options.projectRoot,
    commit: git.commit,
    snapshotAt: git.snapshotAt,
    importedAt: options.importedAt ?? new Date().toISOString(),
    maxBytes: options.maxBytes
  });

  console.log("Ransomware-notes snapshot synchronized.");
  console.log("Commit: " + result.dataset.source.commit);
  console.log("Families: " + result.dataset.statistics.families);
  console.log("Imported notes: " + result.dataset.statistics.notes);
  console.log("Skipped files: " + result.dataset.statistics.skippedFiles);
  console.log("Warnings: " + result.report.summary.warnings);
} finally {
  if (temporaryCheckout) {
    await rm(temporaryCheckout, { recursive: true, force: true });
  }
}
