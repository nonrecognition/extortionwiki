import { z } from "zod";

export const SITE_UPDATES_SCHEMA_VERSION = 1;
export const SITE_UPDATE_KIND_VALUES = ["added", "changed", "fixed", "data", "security", "removed"];

const DateOnlySchema = z.string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((value) => {
    const parsed = new Date(`${value}T00:00:00.000Z`);
    return !Number.isNaN(parsed.valueOf()) && parsed.toISOString().slice(0, 10) === value;
  }, "Invalid calendar date");

const SafeUpdateHrefSchema = z.string().min(1).refine((value) => {
  if (value.startsWith("/")) {
    return !value.startsWith("//") && !value.includes("..") && !/[\u0000-\u001f]/u.test(value);
  }
  return /^https:\/\/[^\s]+$/u.test(value);
}, "Update link must be a safe internal path or HTTPS URL");

export const SiteUpdateChangeSchema = z.object({
  kind: z.enum(["added", "changed", "fixed", "data", "security", "removed"]),
  area: z.string().min(1).max(48),
  description: z.string().min(10).max(500)
}).strict();

export const SiteUpdateLinkSchema = z.object({
  label: z.string().min(1).max(80),
  href: SafeUpdateHrefSchema
}).strict();

export const SiteUpdateEntrySchema = z.object({
  id: z.string().regex(/^\d{4}-\d{2}-\d{2}-[a-z0-9]+(?:-[a-z0-9]+)*$/),
  date: DateOnlySchema,
  title: z.string().min(3).max(120),
  summary: z.string().min(10).max(400),
  changes: z.array(SiteUpdateChangeSchema).min(1),
  links: z.array(SiteUpdateLinkSchema).max(8)
}).strict().superRefine((entry, ctx) => {
  if (!entry.id.startsWith(`${entry.date}-`)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["id"],
      message: "Update ID must begin with its date"
    });
  }

  const hrefs = new Set();
  for (const [index, link] of entry.links.entries()) {
    if (hrefs.has(link.href)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["links", index, "href"],
        message: `Duplicate update link: ${link.href}`
      });
    }
    hrefs.add(link.href);
  }
});

export const SiteUpdatesDatasetSchema = z.object({
  schemaVersion: z.literal(SITE_UPDATES_SCHEMA_VERSION),
  entries: z.array(SiteUpdateEntrySchema).min(1)
}).strict().superRefine((dataset, ctx) => {
  const ids = new Set();
  for (const [index, entry] of dataset.entries.entries()) {
    if (ids.has(entry.id)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["entries", index, "id"],
        message: `Duplicate update ID: ${entry.id}`
      });
    }
    ids.add(entry.id);

    const previous = dataset.entries[index - 1];
    if (previous && entry.date > previous.date) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["entries", index, "date"],
        message: "Update entries must be ordered newest first"
      });
    }
  }
});
