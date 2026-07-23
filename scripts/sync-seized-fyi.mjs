#!/usr/bin/env node
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { SEIZED_FYI_DATA_URL } from "../src/lib/seizures/schema.mjs";
import { MAX_SEIZED_FYI_JSON_BYTES, synchronizeSeizedFyi } from "./lib/seized-fyi-sync.mjs";

function parseArguments(argv) {
  const options = {
    projectRoot: process.cwd(),
    sourceJson: null,
    assetBaseUrl: "https://seized.fyi/b/",
    importedAt: null,
    snapshotAt: null,
    concurrency: 6
  };
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    const value = argv[index + 1];
    if (argument === "--project-root" && value) {
      options.projectRoot = resolve(value);
      index += 1;
    } else if (argument === "--source-json" && value) {
      options.sourceJson = resolve(value);
      index += 1;
    } else if (argument === "--asset-base-url" && value) {
      options.assetBaseUrl = value;
      index += 1;
    } else if (argument === "--imported-at" && value) {
      options.importedAt = value;
      index += 1;
    } else if (argument === "--snapshot-at" && value) {
      options.snapshotAt = value;
      index += 1;
    } else if (argument === "--concurrency" && value) {
      options.concurrency = Number(value);
      index += 1;
    } else if (argument === "--help") {
      console.log("Usage: node scripts/sync-seized-fyi.mjs [--source-json FILE] [--asset-base-url URL] [--project-root PATH] [--imported-at ISO] [--snapshot-at ISO] [--concurrency N]");
      process.exit(0);
    } else {
      throw new Error(`Unknown or incomplete argument: ${argument}`);
    }
  }
  return options;
}

const options = parseArguments(process.argv.slice(2));
const importedAt = options.importedAt ?? new Date().toISOString();
let snapshotAt = options.snapshotAt;
let rawBytes;

if (options.sourceJson) {
  rawBytes = await readFile(options.sourceJson);
  snapshotAt ??= importedAt;
} else {
  const response = await fetch(SEIZED_FYI_DATA_URL, {
    headers: { "user-agent": "extortion.wiki-seized-fyi-snapshot/1.0" },
    signal: AbortSignal.timeout(30_000)
  });
  if (!response.ok) throw new Error(`Unable to download ${SEIZED_FYI_DATA_URL}: HTTP ${response.status}`);
  const declaredLength = Number(response.headers.get("content-length") ?? 0);
  if (declaredLength > MAX_SEIZED_FYI_JSON_BYTES) {
    throw new Error(`banners.json exceeds ${MAX_SEIZED_FYI_JSON_BYTES} bytes.`);
  }
  rawBytes = Buffer.from(await response.arrayBuffer());
  const responseDate = response.headers.get("date");
  snapshotAt ??= responseDate ? new Date(responseDate).toISOString() : importedAt;
}

const result = await synchronizeSeizedFyi({
  projectRoot: options.projectRoot,
  rawBytes,
  importedAt,
  snapshotAt,
  assetBaseUrl: options.assetBaseUrl,
  concurrency: options.concurrency
});

console.log("Website Seizure Banner Archive synchronized.");
console.log(`Upstream snapshot: ${result.dataset.source.snapshotAt}`);
console.log(`Upstream records: ${result.dataset.statistics.upstreamRecords}`);
console.log(`Imported metadata: ${result.dataset.statistics.importedMetadata}`);
console.log(`Locally archived media: ${result.dataset.statistics.locallyArchivedMedia}`);
console.log(`Metadata-only: ${result.dataset.statistics.metadataOnly}`);
console.log(`Failed: ${result.dataset.statistics.failed}`);
console.log(`Associated domains: ${result.dataset.statistics.associatedDomains}`);
console.log(`Changes: ${result.report.changes.new.length} new, ${result.report.changes.changed.length} changed, ${result.report.changes.unchanged.length} unchanged, ${result.report.changes.removedUpstream.length} removed upstream.`);
