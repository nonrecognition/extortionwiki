#!/usr/bin/env node
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { SiteUpdatesDatasetSchema } from "../src/lib/site-updates-schema.mjs";

const manifestPath = resolve(process.cwd(), "data/site-updates.json");
const source = JSON.parse(await readFile(manifestPath, "utf8"));
const result = SiteUpdatesDatasetSchema.safeParse(source);

if (!result.success) {
  console.error("Site-updates validation failed:");
  for (const issue of result.error.issues) {
    console.error(`- ${issue.path.join(".") || "manifest"}: ${issue.message}`);
  }
  process.exit(1);
}

const changeCount = result.data.entries.reduce((total, entry) => total + entry.changes.length, 0);
console.log(
  `Site-updates validation passed: ${result.data.entries.length} entries, ` +
  `${changeCount} changes, latest ${result.data.entries[0].date}.`
);
