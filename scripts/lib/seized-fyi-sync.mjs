import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import {
  access,
  lstat,
  mkdir,
  readFile,
  realpath,
  rename,
  rm,
  writeFile
} from "node:fs/promises";
import { basename, dirname, extname, resolve, sep } from "node:path";
import { promisify } from "node:util";
import {
  SEIZURE_SCHEMA_VERSION,
  SEIZED_FYI_ABOUT_URL,
  SEIZED_FYI_DATA_URL,
  SEIZED_FYI_URL,
  SeizedFyiUpstreamRecordSchema,
  SeizureCrosslinkSchema,
  SeizureDatasetSchema,
  SeizureImportReportSchema,
  SeizureReleasesSchema
} from "../../src/lib/seizures/schema.mjs";

const execFileAsync = promisify(execFile);

export const SEIZED_FYI_MEDIA_BASE_URL = "https://seized.fyi/b/";
export const SEIZED_FYI_SOURCE_PATH = "data/sources/seized-fyi/banners.json";
export const SEIZURE_DATASET_PATH = "data/generated/seizure-banners.json";
export const SEIZURE_REPORT_PATH = "data/generated/seized-fyi-import-report.json";
export const SEIZURE_RELEASES_PATH = "data/generated/seized-fyi-releases.json";
export const SEIZURE_CHANGELOG_PATH = "data/generated/seized-fyi-changelog.md";
export const SEIZURE_DOMAIN_INDEX_PATH = "public/assets/data/seizure-domains.json";
export const SEIZURE_ORIGINAL_DIRECTORY = "public/assets/seizures/original";
export const SEIZURE_DERIVED_DIRECTORY = "public/assets/seizures/derived";
export const SEIZURE_PRIVATE_HTML_DIRECTORY = "data/sources/seized-fyi/html";
export const MAX_SEIZURE_MEDIA_BYTES = 25 * 1024 * 1024;
export const MAX_SEIZED_FYI_JSON_BYTES = 10 * 1024 * 1024;
export const SEIZURE_THUMBNAIL_MAX_WIDTH = 640;
export const SEIZURE_POSTER_MAX_WIDTH = 1920;

const OFFICIAL_PUBLISHERS = Object.freeze({
  "justice.gov": "U.S. Department of Justice",
  "europol.europa.eu": "Europol",
  "ice.gov": "U.S. Immigration and Customs Enforcement",
  "home.treasury.gov": "U.S. Department of the Treasury",
  "bka.de": "German Federal Criminal Police Office",
  "fiod.nl": "Dutch Fiscal Information and Investigation Service",
  "rcmp.ca": "Royal Canadian Mounted Police",
  "politie.nl": "Netherlands Police",
  "fbi.gov": "Federal Bureau of Investigation",
  "ic3.gov": "FBI Internet Crime Complaint Center"
});

function toJson(value) {
  return JSON.stringify(value, null, 2) + "\n";
}

export function sha256(bytes) {
  return `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
}

function sha256Text(value) {
  return sha256(Buffer.from(value, "utf8"));
}

async function pathExists(path) {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

async function readJsonIfPresent(path) {
  try {
    return JSON.parse(await readFile(path, "utf8"));
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "ENOENT") return null;
    throw error;
  }
}

export async function assertSafeWriteTarget(projectRoot, targetPath) {
  const canonicalRoot = await realpath(projectRoot);
  const parent = dirname(targetPath);
  await mkdir(parent, { recursive: true });
  const canonicalParent = await realpath(parent);
  if (canonicalParent !== canonicalRoot && !canonicalParent.startsWith(`${canonicalRoot}${sep}`)) {
    throw new Error(`Refusing to write outside the project root: ${targetPath}`);
  }
  try {
    const targetStatus = await lstat(targetPath);
    if (targetStatus.isSymbolicLink()) throw new Error(`Refusing to overwrite a symlink: ${targetPath}`);
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "ENOENT") return;
    throw error;
  }
}

export function normalizedDomain(value) {
  const normalized = value
    .normalize("NFKC")
    .trim()
    .replace(/[\u0000-\u001f\u007f]+/gu, " ")
    .replace(/\s+/gu, " ")
    .toLocaleLowerCase("en-US")
    .replace(/\.$/u, "");
  return normalized || "[blank upstream domain value]";
}

export function displayTitleForUpstream(record) {
  if (record.name) return { title: record.name, titleSource: "upstream-name" };
  const domain = record.data.domains[0].trim();
  return {
    title: domain.charAt(0).toLocaleUpperCase("en-US") + domain.slice(1),
    titleSource: "first-domain"
  };
}

export function upstreamIdForFilename(filename) {
  return basename(filename, extname(filename));
}

export function upstreamRecordUrl(record, upstreamId) {
  if (!record.name) return `${SEIZED_FYI_URL}${upstreamId}`;
  const route = record.name.toLocaleLowerCase("en-US").replace(/\s+/gu, "-");
  return `${SEIZED_FYI_URL}${encodeURIComponent(route)}`;
}

function publisherForHostname(hostname) {
  const normalized = hostname.toLocaleLowerCase("en-US").replace(/^www\./u, "");
  for (const [domain, publisher] of Object.entries(OFFICIAL_PUBLISHERS)) {
    if (normalized === domain || normalized.endsWith(`.${domain}`)) return publisher;
  }
  return null;
}

export function classifyUpstreamSources(articleUrls) {
  const officialSources = [];
  const secondarySources = [];
  const agencies = [];
  const seenAgencies = new Set();

  for (const url of articleUrls) {
    const hostname = new URL(url).hostname.replace(/^www\./u, "");
    const publisher = publisherForHostname(hostname);
    if (publisher) {
      officialSources.push({
        url,
        publisher,
        sourceType: "official-publisher",
        derivedFrom: "upstream-article-url"
      });
      if (!seenAgencies.has(publisher)) {
        agencies.push({ name: publisher, sourceUrl: url, basis: "official-source-publisher" });
        seenAgencies.add(publisher);
      }
    } else {
      secondarySources.push({ url, publisherHost: hostname, sourceType: "upstream-reference" });
    }
  }
  return { officialSources, secondarySources, agencies };
}

function sourceContentType(record) {
  return record.screenshot ? "text/html" : record.mime;
}

export function detectMediaType(bytes) {
  if (bytes.length >= 8 && bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes.subarray(0, 6).toString("ascii") === "GIF87a" || bytes.subarray(0, 6).toString("ascii") === "GIF89a") return "image/gif";
  if (bytes.subarray(0, 4).toString("ascii") === "RIFF" && bytes.subarray(8, 12).toString("ascii") === "WEBP") return "image/webp";
  if (bytes.length >= 12 && bytes.subarray(4, 8).toString("ascii") === "ftyp") return "video/mp4";
  if (bytes.length >= 4 && bytes.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]))) return "video/webm";
  if (!bytes.includes(0) && /<!doctype\s+html|<html[\s>]/iu.test(bytes.subarray(0, Math.min(bytes.length, 8192)).toString("utf8"))) return "text/html";
  return null;
}

async function probeDimensions(path) {
  const { stdout } = await execFileAsync("ffprobe", [
    "-v", "error",
    "-select_streams", "v:0",
    "-show_entries", "stream=width,height",
    "-of", "json",
    path
  ], { maxBuffer: 1024 * 1024 });
  const parsed = JSON.parse(stdout);
  const stream = parsed.streams?.[0];
  if (!Number.isSafeInteger(stream?.width) || !Number.isSafeInteger(stream?.height)) {
    throw new Error("ffprobe did not return valid preview dimensions.");
  }
  return { width: stream.width, height: stream.height };
}

async function requireMediaTools() {
  for (const command of ["ffmpeg", "ffprobe"]) {
    try {
      await execFileAsync(command, ["-version"], { maxBuffer: 1024 * 1024 });
    } catch {
      throw new Error(`${command} is required to synchronize seizure-media previews.`);
    }
  }
}

async function generatePreview(originalPath, previewPath, {
  maxWidth,
  quality,
  representativeFrame = false
}) {
  const temporaryPath = `${previewPath}.tmp-${process.pid}-${Math.random().toString(16).slice(2)}.webp`;
  const filters = [
    ...(representativeFrame ? ["thumbnail=100"] : []),
    `scale='min(${maxWidth},iw)':-2:flags=lanczos`
  ];
  try {
    await execFileAsync("ffmpeg", [
      "-y",
      "-loglevel", "error",
      "-i", originalPath,
      "-frames:v", "1",
      "-vf", filters.join(","),
      "-c:v", "libwebp",
      "-quality", String(quality),
      temporaryPath
    ], { maxBuffer: 8 * 1024 * 1024 });
    await rename(temporaryPath, previewPath);
  } finally {
    await rm(temporaryPath, { force: true });
  }
  const bytes = await readFile(previewPath);
  const dimensions = await probeDimensions(previewPath);
  return { bytes, ...dimensions };
}

export function requiresHighResolutionPoster(mediaType) {
  return mediaType === "image/gif" || mediaType === "video/mp4" || mediaType === "video/webm";
}

function crosslinkFor(upstreamId, crosslinks) {
  return crosslinks.mappings.find((mapping) => mapping.upstreamId === upstreamId) ?? null;
}

function countBy(values) {
  const counts = {};
  for (const value of values) counts[value] = (counts[value] ?? 0) + 1;
  return Object.fromEntries(Object.entries(counts).sort(([left], [right]) => left.localeCompare(right, "en")));
}

function normalizeBaseRecord(upstream, importedAt, snapshotAt, crosslinks) {
  const upstreamId = upstreamIdForFilename(upstream.filename);
  const title = displayTitleForUpstream(upstream);
  const domains = [];
  const seenDomains = new Set();
  for (const raw of upstream.data.domains) {
    const normalized = normalizedDomain(raw);
    if (seenDomains.has(normalized)) continue;
    seenDomains.add(normalized);
    domains.push({ raw, normalized, isOnion: normalized.endsWith(".onion") });
  }
  const mapping = crosslinkFor(upstreamId, crosslinks);
  const sources = classifyUpstreamSources(upstream.article_urls);
  return {
    id: `seizure-${upstreamId}`,
    slug: upstreamId,
    upstreamId,
    upstreamFilename: upstream.filename,
    upstreamName: upstream.name,
    title: title.title,
    titleSource: title.titleSource,
    seizureDate: upstream.data.first_seen.slice(0, 10),
    datePrecision: "exact-date",
    upstreamFirstSeen: upstream.data.first_seen,
    affectedDomains: domains,
    domainCount: domains.length,
    upstreamMediaType: upstream.mime,
    mediaType: upstream.mime,
    sourceContentType: sourceContentType(upstream),
    width: upstream.width,
    height: upstream.height,
    isVideo: upstream.video,
    isScreenshot: upstream.screenshot,
    upstreamRecordUrl: upstreamRecordUrl(upstream, upstreamId),
    upstreamMediaUrl: `${SEIZED_FYI_MEDIA_BASE_URL}${encodeURIComponent(upstream.filename)}`,
    articleUrls: upstream.article_urls,
    localOriginalPath: null,
    localPreviewPath: null,
    contentHash: null,
    byteLength: null,
    previewHash: null,
    previewWidth: null,
    previewHeight: null,
    localPosterPath: null,
    posterHash: null,
    posterWidth: null,
    posterHeight: null,
    category: mapping?.category ?? null,
    categoryBasis: mapping ? `Explicit mapping reviewed ${mapping.reviewedAt}; ${mapping.rationale}` : null,
    agencies: sources.agencies,
    countries: [],
    relatedActorIds: mapping?.actorIds ?? [],
    relatedLineageEventIds: mapping?.lineageEventIds ?? [],
    officialSources: sources.officialSources,
    secondarySources: sources.secondarySources,
    evidenceStatus: "upstream-archival-record",
    rightsStatus: "metadata-only",
    archiveStatus: "metadata-only",
    metadataOnlyReason: "Media processing has not completed.",
    activeUpstream: true,
    upstreamFingerprint: sha256Text(JSON.stringify(upstream)),
    importedAt,
    upstreamSnapshotAt: snapshotAt,
    path: `/seizures/${upstreamId}/`,
    notes: upstream.screenshot
      ? ["seized.fyi marks this item as a screenshot or screen capture of an HTML seizure page; no active upstream HTML is embedded."]
      : []
  };
}

async function archiveMedia({
  baseRecord,
  upstream,
  projectRoot,
  assetBaseUrl,
  fetchImpl,
  previousRecord
}) {
  const originalPublicPath = `/assets/seizures/original/${upstream.filename}`;
  const originalFilesystemPath = resolve(projectRoot, "public", originalPublicPath.slice(1));
  const previewPublicPath = `/assets/seizures/derived/${baseRecord.upstreamId}-640.webp`;
  const previewFilesystemPath = resolve(projectRoot, "public", previewPublicPath.slice(1));
  const posterPublicPath = `/assets/seizures/derived/${baseRecord.upstreamId}-poster.webp`;
  const posterFilesystemPath = resolve(projectRoot, "public", posterPublicPath.slice(1));
  const privateHtmlPath = resolve(projectRoot, SEIZURE_PRIVATE_HTML_DIRECTORY, upstream.filename);
  let bytes;
  let detectedMediaType;

  try {
    const response = await fetchImpl(new URL(encodeURIComponent(upstream.filename), assetBaseUrl), {
      headers: { "user-agent": "extortion.wiki-seized-fyi-snapshot/1.0" },
      signal: AbortSignal.timeout(30_000)
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    if (response.url && new URL(response.url).origin !== new URL(assetBaseUrl).origin) {
      throw new Error("media request redirected outside the approved upstream origin");
    }
    const declaredLength = Number(response.headers.get("content-length") ?? 0);
    if (declaredLength > MAX_SEIZURE_MEDIA_BYTES) throw new Error(`media exceeds ${MAX_SEIZURE_MEDIA_BYTES} bytes`);
    bytes = Buffer.from(await response.arrayBuffer());
    if (bytes.length === 0) throw new Error("empty media response");
    if (bytes.length > MAX_SEIZURE_MEDIA_BYTES) throw new Error(`media exceeds ${MAX_SEIZURE_MEDIA_BYTES} bytes`);
    detectedMediaType = detectMediaType(bytes);
    if (!detectedMediaType) throw new Error("unsupported or unrecognized content signature");
  } catch (error) {
    const previousNeedsPoster = previousRecord
      ? requiresHighResolutionPoster(previousRecord.mediaType)
      : false;
    const previousPosterAvailable = !previousNeedsPoster || Boolean(
      previousRecord?.localPosterPath
      && previousRecord.posterHash
      && previousRecord.posterWidth
      && previousRecord.posterHeight
      && await pathExists(resolve(projectRoot, "public", previousRecord.localPosterPath.slice(1)))
    );
    if (
      previousRecord?.archiveStatus === "archived"
      && previousRecord.localOriginalPath
      && previousRecord.localPreviewPath
      && await pathExists(resolve(projectRoot, "public", previousRecord.localOriginalPath.slice(1)))
      && await pathExists(resolve(projectRoot, "public", previousRecord.localPreviewPath.slice(1)))
      && previousPosterAvailable
    ) {
      return {
        record: {
          ...baseRecord,
          mediaType: previousRecord.mediaType,
          localOriginalPath: previousRecord.localOriginalPath,
          localPreviewPath: previousRecord.localPreviewPath,
          contentHash: previousRecord.contentHash,
          byteLength: previousRecord.byteLength,
          previewHash: previousRecord.previewHash,
          previewWidth: previousRecord.previewWidth,
          previewHeight: previousRecord.previewHeight,
          localPosterPath: previousRecord.localPosterPath,
          posterHash: previousRecord.posterHash,
          posterWidth: previousRecord.posterWidth,
          posterHeight: previousRecord.posterHeight,
          rightsStatus: "documentary-archive-reviewed",
          archiveStatus: "archived",
          metadataOnlyReason: null,
          notes: [...baseRecord.notes, "The current media request failed; the previously verified local archival copy was retained."]
        },
        issue: `Current media request failed and the previous local copy was retained: ${error instanceof Error ? error.message : String(error)}`
      };
    }
    const reason = `Upstream media could not be archived: ${error instanceof Error ? error.message : String(error)}`;
    return {
      record: {
        ...baseRecord,
        metadataOnlyReason: reason
      },
      issue: reason
    };
  }

  const mismatchNote = detectedMediaType !== upstream.mime
    ? `Upstream declares ${upstream.mime}, while byte-signature inspection identifies ${detectedMediaType}; both values are retained.`
    : null;

  if (detectedMediaType === "text/html") {
    await assertSafeWriteTarget(projectRoot, privateHtmlPath);
    await writeFile(privateHtmlPath, bytes);
    return {
      record: {
        ...baseRecord,
        mediaType: detectedMediaType,
        contentHash: sha256(bytes),
        byteLength: bytes.length,
        metadataOnlyReason: "The upstream asset is active HTML. Exact source is stored outside public assets and is never executed; no safe upstream screenshot was available.",
        notes: mismatchNote ? [...baseRecord.notes, mismatchNote] : baseRecord.notes
      },
      issue: "Active HTML preserved outside public assets; record is metadata-only."
    };
  }

  await assertSafeWriteTarget(projectRoot, originalFilesystemPath);
  await assertSafeWriteTarget(projectRoot, previewFilesystemPath);
  await writeFile(originalFilesystemPath, bytes);

  try {
    const preview = await generatePreview(originalFilesystemPath, previewFilesystemPath, {
      maxWidth: SEIZURE_THUMBNAIL_MAX_WIDTH,
      quality: 78
    });
    let poster = null;
    if (requiresHighResolutionPoster(detectedMediaType)) {
      await assertSafeWriteTarget(projectRoot, posterFilesystemPath);
      poster = await generatePreview(originalFilesystemPath, posterFilesystemPath, {
        maxWidth: SEIZURE_POSTER_MAX_WIDTH,
        quality: 90,
        representativeFrame: true
      });
    }
    if (!poster && previousRecord?.localPosterPath) {
      await rm(resolve(projectRoot, "public", previousRecord.localPosterPath.slice(1)), { force: true });
    }
    return {
      record: {
        ...baseRecord,
        mediaType: detectedMediaType,
        localOriginalPath: originalPublicPath,
        localPreviewPath: previewPublicPath,
        contentHash: sha256(bytes),
        byteLength: bytes.length,
        previewHash: sha256(preview.bytes),
        previewWidth: preview.width,
        previewHeight: preview.height,
        localPosterPath: poster ? posterPublicPath : null,
        posterHash: poster ? sha256(poster.bytes) : null,
        posterWidth: poster?.width ?? null,
        posterHeight: poster?.height ?? null,
        rightsStatus: "documentary-archive-reviewed",
        archiveStatus: "archived",
        metadataOnlyReason: null,
        notes: mismatchNote ? [...baseRecord.notes, mismatchNote] : baseRecord.notes
      },
      issue: null
    };
  } catch (error) {
    await rm(previewFilesystemPath, { force: true });
    await rm(posterFilesystemPath, { force: true });
    return {
      record: {
        ...baseRecord,
        mediaType: detectedMediaType,
        localOriginalPath: originalPublicPath,
        contentHash: sha256(bytes),
        byteLength: bytes.length,
        metadataOnlyReason: `Original media was preserved, but a safe display preview could not be generated: ${error instanceof Error ? error.message : String(error)}`,
        notes: mismatchNote ? [...baseRecord.notes, mismatchNote] : baseRecord.notes
      },
      issue: `Preview generation failed: ${error instanceof Error ? error.message : String(error)}`
    };
  }
}

async function mapConcurrent(items, limit, mapper) {
  const results = new Array(items.length);
  let index = 0;
  async function worker() {
    while (index < items.length) {
      const current = index;
      index += 1;
      results[current] = await mapper(items[current], current);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, () => worker()));
  return results;
}

function statisticsFor(records, upstreamRecords, failed) {
  const current = records.filter((record) => record.activeUpstream);
  const dates = current.map((record) => record.seizureDate).sort();
  return {
    upstreamRecords,
    importedMetadata: current.length,
    locallyArchivedMedia: current.filter((record) => record.archiveStatus === "archived").length,
    metadataOnly: current.filter((record) => record.archiveStatus === "metadata-only").length,
    failed,
    removedUpstream: records.filter((record) => !record.activeUpstream).length,
    associatedDomains: current.reduce((total, record) => total + record.domainCount, 0),
    earliestRecord: dates[0] ?? null,
    latestRecord: dates.at(-1) ?? null,
    mediaTypes: countBy(current.map((record) => record.mediaType)),
    sourceContentTypes: countBy(current.map((record) => record.sourceContentType)),
    years: countBy(current.map((record) => record.seizureDate.slice(0, 4))),
    categories: countBy(current.map((record) => record.category ?? "unclassified")),
    agencies: countBy(current.flatMap((record) => record.agencies.map((agency) => agency.name)))
  };
}

function releaseMarkdown(release, report) {
  const lines = [
    "# Website Seizure Banner Archive changelog",
    "",
    `Snapshot: ${release.snapshotAt}`,
    "",
    `- Upstream metadata records: ${release.upstreamRecords}`,
    `- Associated domains: ${release.associatedDomains}`,
    `- Locally archived media: ${release.locallyArchivedMedia}`,
    `- Metadata-only records: ${release.metadataOnly}`,
    `- Failed records: ${release.failed}`,
    `- New records: ${release.new}`,
    `- Changed records: ${release.changed}`,
    `- Unchanged records: ${release.unchanged}`,
    `- Removed upstream and retained locally: ${release.removedUpstream}`,
    ""
  ];
  if (report.issues.length > 0) {
    lines.push("## Import issues", "");
    for (const issue of report.issues) lines.push(`- ${issue.code}: ${issue.reason}`);
    lines.push("");
  }
  return lines.join("\n");
}

export function classifySnapshotChanges(currentRecords, previousRecords) {
  const previousById = previousRecords instanceof Map
    ? previousRecords
    : new Map(previousRecords.map((record) => [record.upstreamId, record]));
  const currentIds = new Set(currentRecords.map((record) => record.upstreamId));
  const changes = {
    new: [],
    changed: [],
    unchanged: [],
    removedUpstream: [...previousById.values()]
      .filter((record) => record.activeUpstream && !currentIds.has(record.upstreamId))
      .map((record) => record.upstreamId)
  };

  for (const record of currentRecords) {
    const prior = previousById.get(record.upstreamId);
    if (!prior) changes.new.push(record.upstreamId);
    else if (
      prior.upstreamFingerprint !== record.upstreamFingerprint
      || prior.contentHash !== record.contentHash
      || prior.archiveStatus !== record.archiveStatus
    ) changes.changed.push(record.upstreamId);
    else changes.unchanged.push(record.upstreamId);
  }
  return changes;
}

export async function synchronizeSeizedFyi({
  projectRoot,
  rawBytes,
  importedAt,
  snapshotAt,
  assetBaseUrl = SEIZED_FYI_MEDIA_BASE_URL,
  fetchImpl = fetch,
  concurrency = 6
}) {
  if (!Buffer.isBuffer(rawBytes)) throw new TypeError("rawBytes must be a Buffer.");
  if (rawBytes.length > MAX_SEIZED_FYI_JSON_BYTES) {
    throw new Error(`banners.json exceeds ${MAX_SEIZED_FYI_JSON_BYTES} bytes.`);
  }
  if (!Number.isSafeInteger(concurrency) || concurrency < 1 || concurrency > 32) {
    throw new Error("concurrency must be an integer from 1 through 32.");
  }
  let raw;
  try {
    raw = JSON.parse(rawBytes.toString("utf8"));
  } catch (error) {
    throw new Error(`banners.json is not valid UTF-8 JSON: ${error instanceof Error ? error.message : String(error)}`);
  }
  if (!Array.isArray(raw)) throw new Error("banners.json root must be an array.");
  await requireMediaTools();

  const crosslinkSource = JSON.parse(await readFile(resolve(projectRoot, "data/mappings/seizure-crosslinks.json"), "utf8"));
  const crosslinks = SeizureCrosslinkSchema.parse(crosslinkSource);
  const previousSource = await readJsonIfPresent(resolve(projectRoot, SEIZURE_DATASET_PATH));
  const previous = previousSource ? SeizureDatasetSchema.safeParse(previousSource) : null;
  const previousRecords = new Map(
    previous?.success ? previous.data.records.map((record) => [record.upstreamId, record]) : []
  );
  const issues = [];
  const malformed = [];
  const valid = [];

  raw.forEach((candidate, upstreamIndex) => {
    const parsed = SeizedFyiUpstreamRecordSchema.safeParse(candidate);
    if (parsed.success) {
      valid.push({ upstream: parsed.data, upstreamIndex });
    } else {
      const reason = parsed.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`).join("; ");
      malformed.push({ upstreamIndex, reason });
      issues.push({
        severity: "failed",
        code: "malformed-upstream-record",
        upstreamIndex,
        upstreamId: null,
        filename: candidate && typeof candidate === "object" && "filename" in candidate && typeof candidate.filename === "string"
          ? candidate.filename
          : null,
        reason
      });
    }
  });

  const processed = await mapConcurrent(valid, concurrency, async ({ upstream, upstreamIndex }) => {
    const baseRecord = normalizeBaseRecord(upstream, importedAt, snapshotAt, crosslinks);
    const archived = await archiveMedia({
      baseRecord,
      upstream,
      projectRoot,
      assetBaseUrl,
      fetchImpl,
      previousRecord: previousRecords.get(baseRecord.upstreamId)
    });
    if (archived.issue) {
      issues.push({
        severity: archived.record.archiveStatus === "metadata-only" ? "metadata-only" : "warning",
        code: archived.record.archiveStatus === "metadata-only" ? "media-unavailable" : "media-refresh-warning",
        upstreamIndex,
        upstreamId: baseRecord.upstreamId,
        filename: upstream.filename,
        reason: archived.issue
      });
    }
    return archived.record;
  });

  const currentIds = new Set(processed.map((record) => record.upstreamId));
  const removedRecords = [...previousRecords.values()]
    .filter((record) => record.activeUpstream && !currentIds.has(record.upstreamId))
    .map((record) => ({
      ...record,
      activeUpstream: false,
      archiveStatus: "removed-upstream",
      notes: [...record.notes, `No longer present in the seized.fyi snapshot synchronized ${snapshotAt}; retained as historical archive data.`]
    }));
  const previouslyRemoved = [...previousRecords.values()]
    .filter((record) => !record.activeUpstream && !currentIds.has(record.upstreamId));
  const records = [...processed, ...removedRecords, ...previouslyRemoved]
    .sort((left, right) =>
      right.seizureDate.localeCompare(left.seizureDate)
      || left.title.localeCompare(right.title, "en")
      || left.upstreamId.localeCompare(right.upstreamId, "en")
    );
  const statistics = statisticsFor(records, raw.length, malformed.length);
  const rawHash = sha256(rawBytes);
  const dataset = {
    schemaVersion: SEIZURE_SCHEMA_VERSION,
    source: {
      site: SEIZED_FYI_URL,
      aboutUrl: SEIZED_FYI_ABOUT_URL,
      dataUrl: SEIZED_FYI_DATA_URL,
      snapshotAt,
      importedAt,
      localSnapshotPath: SEIZED_FYI_SOURCE_PATH,
      rawSnapshotHash: rawHash,
      upstreamClaims: {
        recordCount: raw.length,
        domainCount: valid.reduce((total, item) => total + item.upstream.data.domains.length, 0),
        domainCompletenessWarning: "seized.fyi states that domain lists are not always complete because of how affected domains are identified."
      },
      reuseReview: {
        databaseStatement: "The seized.fyi About page expressly offers banners.json for download but does not publish a separate database license.",
        databaseLicense: null,
        mediaLicense: null,
        robotsPolicy: null,
        rightsStatement: "No blanket media license was found. Local copies are preserved as reviewed documentary archive material; copyright, seal, trademark, and other rights remain with their respective owners and publishers.",
        reviewedAt: importedAt,
        reviewBasis: "Reviewed the seized.fyi About page, structured dataset, record pages, media endpoints, and conventional terms, license, privacy, and robots paths. The latter paths resolve to the application rather than separate policies."
      }
    },
    statistics,
    records
  };

  const changes = classifySnapshotChanges(processed, previousRecords);
  const report = {
    schemaVersion: SEIZURE_SCHEMA_VERSION,
    generatedAt: importedAt,
    upstreamSnapshotAt: snapshotAt,
    summary: {
      upstreamRecords: statistics.upstreamRecords,
      importedMetadata: statistics.importedMetadata,
      locallyArchivedMedia: statistics.locallyArchivedMedia,
      metadataOnly: statistics.metadataOnly,
      failed: statistics.failed,
      associatedDomains: statistics.associatedDomains
    },
    changes,
    mediaDownloadFailed: issues.filter((issue) => issue.code === "media-unavailable").map((issue) => issue.upstreamId),
    malformed,
    metadataOnly: processed.filter((record) => record.archiveStatus === "metadata-only").map((record) => record.upstreamId),
    issues
  };

  const parsedDataset = SeizureDatasetSchema.parse(dataset);
  const parsedReport = SeizureImportReportSchema.parse(report);
  const releasesSource = await readJsonIfPresent(resolve(projectRoot, SEIZURE_RELEASES_PATH));
  const existingReleases = releasesSource
    ? SeizureReleasesSchema.parse(releasesSource).releases
    : [];
  const release = {
    snapshotAt,
    importedAt,
    rawSnapshotHash: rawHash,
    upstreamRecords: statistics.upstreamRecords,
    associatedDomains: statistics.associatedDomains,
    locallyArchivedMedia: statistics.locallyArchivedMedia,
    metadataOnly: statistics.metadataOnly,
    failed: statistics.failed,
    new: changes.new.length,
    changed: changes.changed.length,
    unchanged: changes.unchanged.length,
    removedUpstream: changes.removedUpstream.length
  };
  const releases = {
    schemaVersion: SEIZURE_SCHEMA_VERSION,
    releases: [
      release,
      ...existingReleases.filter((existing) => existing.rawSnapshotHash !== rawHash)
    ].sort((left, right) => right.snapshotAt.localeCompare(left.snapshotAt))
  };
  const parsedReleases = SeizureReleasesSchema.parse(releases);
  const domainIndex = {
    schemaVersion: SEIZURE_SCHEMA_VERSION,
    snapshotAt,
    records: records.map((record) => ({
      id: record.id,
      title: record.title,
      path: record.path,
      seizureDate: record.seizureDate,
      activeUpstream: record.activeUpstream,
      domains: record.affectedDomains
    }))
  };

  const generatedWrites = [
    [resolve(projectRoot, SEIZED_FYI_SOURCE_PATH), rawBytes],
    [resolve(projectRoot, SEIZURE_DATASET_PATH), toJson(parsedDataset)],
    [resolve(projectRoot, SEIZURE_REPORT_PATH), toJson(parsedReport)],
    [resolve(projectRoot, SEIZURE_RELEASES_PATH), toJson(parsedReleases)],
    [resolve(projectRoot, SEIZURE_DOMAIN_INDEX_PATH), toJson(domainIndex)],
    [resolve(projectRoot, SEIZURE_CHANGELOG_PATH), releaseMarkdown(release, report)]
  ];
  for (const [targetPath, contents] of generatedWrites) {
    await assertSafeWriteTarget(projectRoot, targetPath);
    await writeFile(targetPath, contents);
  }

  return { dataset: parsedDataset, report: parsedReport, releases: parsedReleases };
}
