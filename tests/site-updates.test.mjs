import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { SiteUpdatesDatasetSchema } from "../src/lib/site-updates-schema.mjs";

const source = JSON.parse(await readFile(new URL("../data/site-updates.json", import.meta.url), "utf8"));

test("versioned site-updates manifest is valid and ordered newest first", () => {
  const parsed = SiteUpdatesDatasetSchema.parse(source);
  assert(parsed.entries.length > 0);
  assert(parsed.entries.every((entry) => entry.changes.length > 0));
  for (let index = 1; index < parsed.entries.length; index += 1) {
    assert(parsed.entries[index - 1].date >= parsed.entries[index].date);
  }
});

test("site-updates schema rejects duplicate identifiers", () => {
  const duplicate = structuredClone(source);
  duplicate.entries.push(structuredClone(duplicate.entries.at(-1)));
  const result = SiteUpdatesDatasetSchema.safeParse(duplicate);
  assert.equal(result.success, false);
  if (!result.success) {
    assert.match(result.error.issues.map((issue) => issue.message).join("\n"), /Duplicate update ID/);
  }
});

test("site-updates schema rejects invalid ordering and mismatched dated IDs", () => {
  const invalid = structuredClone(source);
  invalid.entries[1].date = "2026-07-23";
  const result = SiteUpdatesDatasetSchema.safeParse(invalid);
  assert.equal(result.success, false);
  if (!result.success) {
    const messages = result.error.issues.map((issue) => issue.message).join("\n");
    assert.match(messages, /Update ID must begin with its date/);
    assert.match(messages, /newest first/);
  }
});

test("site-updates schema rejects unsafe links and empty change lists", () => {
  const invalid = structuredClone(source);
  invalid.entries[0].links[0].href = "javascript:alert(1)";
  invalid.entries[1].changes = [];
  assert.equal(SiteUpdatesDatasetSchema.safeParse(invalid).success, false);
});
