import { createHash } from "node:crypto";
import { existsSync, lstatSync, readFileSync, realpathSync } from "node:fs";
import { resolve, sep } from "node:path";
import {
  ActorMediaDatasetSchema,
  RejectedMediaDatasetSchema,
  UNIVERSAL_FALLBACK_PATH
} from "../src/lib/media/schema.mjs";

const projectRoot = process.cwd();
const canonicalRoot = realpathSync(projectRoot);
const readJson = (path) => JSON.parse(readFileSync(resolve(projectRoot, path), "utf8"));
const publishedSource = readJson("data/media/actor-media.json");
const rejectedSource = readJson("data/media/rejected-media.json");
const actorsSource = readJson("data/lineage/actors.json");
const eventsSource = readJson("data/lineage/events.json");
const sourceRecords = readJson("data/lineage/sources.json");
const negotiationIndex = readJson("chat_index.json");
const published = ActorMediaDatasetSchema.safeParse(publishedSource);
const rejected = RejectedMediaDatasetSchema.safeParse(rejectedSource);
const failures = [];
const SEARCH_ENGINE_IMAGE_PATTERN = /googleusercontent|gstatic|google\.[^/]+\/imgres|bing\.com\/th\/|yandex\.[^/]+\/images|pinimg\.com/i;
const AI_METADATA_PATTERN = /\b(?:stable diffusion|midjourney|dall[ -]?e|ai[- ]generated|synthetic image|generative ai)\b/i;
const LEGACY_FALLBACK_PATTERN = /(?:actor-monogram|document-record|seized-infrastructure|unknown-person)\.svg/i;
const OFFICIAL_PERSON_SOURCE_TYPES = new Set(["law-enforcement", "court-document", "sanctions-record"]);
let actorFallbackUsages = 0;
let eventFallbackUsages = 0;
const assert = (condition, message) => {
  if (!condition) failures.push(message);
};

function sha256(bytes) {
  return `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
}

function localFile(relativePath, label) {
  const fullPath = resolve(projectRoot, relativePath);
  assert(fullPath.startsWith(`${resolve(projectRoot)}${sep}`), `${label}: unsafe path ${relativePath}`);
  assert(existsSync(fullPath), `${label}: broken local file ${relativePath}`);
  if (!existsSync(fullPath)) return null;
  assert(!lstatSync(fullPath).isSymbolicLink(), `${label}: symlinked media file is prohibited: ${relativePath}`);
  const canonical = realpathSync(fullPath);
  assert(canonical.startsWith(`${canonicalRoot}${sep}`), `${label}: media file resolves outside the project: ${relativePath}`);
  return readFileSync(fullPath);
}

function webpDimensions(bytes) {
  if (bytes.length < 30 || bytes.subarray(0, 4).toString("ascii") !== "RIFF" || bytes.subarray(8, 12).toString("ascii") !== "WEBP") return null;
  const kind = bytes.subarray(12, 16).toString("ascii");
  if (kind === "VP8 " && bytes[23] === 0x9d && bytes[24] === 0x01 && bytes[25] === 0x2a) {
    return { width: bytes.readUInt16LE(26) & 0x3fff, height: bytes.readUInt16LE(28) & 0x3fff };
  }
  if (kind === "VP8X" && bytes.length >= 30) {
    return {
      width: 1 + bytes[24] + (bytes[25] << 8) + (bytes[26] << 16),
      height: 1 + bytes[27] + (bytes[28] << 8) + (bytes[29] << 16)
    };
  }
  if (kind === "VP8L" && bytes.length >= 25) {
    const bits = bytes.readUInt32LE(21);
    return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
  }
  return null;
}

function pngDimensions(bytes) {
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  if (bytes.length < 24 || !bytes.subarray(0, 8).equals(signature) || bytes.subarray(12, 16).toString("ascii") !== "IHDR") return null;
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
}

if (!published.success) failures.push(...published.error.issues.map((issue) => issue.path.join(".") + ": " + issue.message));
if (!rejected.success) failures.push(...rejected.error.issues.map((issue) => issue.path.join(".") + ": " + issue.message));

if (published.success && rejected.success) {
  const actorIds = new Set(actorsSource.actors.map((actor) => actor.actorId));
  const eventMap = new Map(eventsSource.events.map((event) => [event.id, event]));
  const sourceMap = new Map(sourceRecords.sources.map((source) => [source.id, source]));
  const mediaMap = new Map(published.data.media.map((media) => [media.id, media]));
  const rejectedIds = new Set(rejected.data.candidates.map((candidate) => candidate.id));
  const coveredActors = new Set();

  assert(published.data.media.length > 0, "Production documentary-media manifest must not be empty.");

  for (const media of published.data.media) {
    assert(!rejectedIds.has(media.id), `${media.id}: rejected candidate entered production.`);
    media.actorIds.forEach((id) => {
      assert(actorIds.has(id), `${media.id}: unknown actor ID ${id}`);
      coveredActors.add(id);
    });
    media.eventIds.forEach((id) => {
      const event = eventMap.get(id);
      assert(Boolean(event), `${media.id}: unknown event ID ${id}`);
      assert(event?.mediaIds.includes(media.id), `${media.id}: event ${id} does not reciprocally reference the media record.`);
    });
    media.sourceIds.forEach((id) => assert(sourceMap.has(id), `${media.id}: unknown source ID ${id}`));
    assert(!/^https?:/i.test(media.localPath), `${media.id}: remote hotlink in localPath.`);
    assert(!/^https?:/i.test(media.archivalOriginalPath), `${media.id}: remote hotlink in archivalOriginalPath.`);
    assert(!SEARCH_ENGINE_IMAGE_PATTERN.test(`${media.originalUrl} ${media.originalPageUrl} ${media.acquisitionUrl ?? ""}`), `${media.id}: search-engine or repost URL is prohibited.`);
    assert(media.attributionText.trim().length > 0, `${media.id}: required visible attribution is missing.`);
    assert(media.reviewStatus === "approved", `${media.id}: unreviewed image entered production.`);
    assert(media.aiGenerated === false, `${media.id}: AI-generated image entered production.`);
    assert(!AI_METADATA_PATTERN.test(`${media.notes ?? ""} ${media.humanReviewNotes} ${media.transformationNotes}`), `${media.id}: AI-generation metadata is prohibited.`);
    assert(media.publicationStatus !== "rejected", `${media.id}: rejected publication status entered production.`);

    const sourceText = media.sourceIds
      .map((id) => sourceMap.get(id))
      .filter(Boolean)
      .map((source) => `${source.title} ${source.publisher} ${source.notes ?? ""}`)
      .join(" ");
    const authoritativeSources = media.sourceIds
      .map((id) => sourceMap.get(id))
      .filter((source) => source && source.reliabilityTier === "primary-authoritative");
    assert(authoritativeSources.length > 0, `${media.id}: documentary item lacks a primary authoritative source.`);

    if (["identified-person", "wanted-poster", "reward-poster"].includes(media.imageRole)) {
      assert(media.evidenceStatus === "officially-confirmed", `${media.id}: human identification is not officially confirmed.`);
      assert(authoritativeSources.some((source) => OFFICIAL_PERSON_SOURCE_TYPES.has(source.sourceType)), `${media.id}: human photograph lacks an official identification source.`);
      assert(sourceText.toLocaleLowerCase().includes(media.personStatus ?? ""), `${media.id}: procedural status is not supported by the source record.`);
      if (media.personStatus !== "convicted") {
        assert(!/\bconvict(?:ed|ion)\b/i.test(media.caption), `${media.id}: caption converts a non-conviction status into a conviction.`);
      }
      if (media.rewardAmount) assert(/reward/i.test(sourceText), `${media.id}: reward amount lacks source support.`);
    }

    if (media.imageRole === "seizure-banner") {
      assert(media.eventIds.length > 0, `${media.id}: seizure banner lacks an event.`);
      assert(media.eventIds.every((id) => ["infrastructure-disrupted", "leak-site-seized", "operation-shutdown"].includes(eventMap.get(id)?.eventType)), `${media.id}: seizure banner is attached to an incompatible event type.`);
      assert(!/reconstruct|approximation|inspired/i.test(media.caption), `${media.id}: fabricated or reconstructed seizure imagery is prohibited.`);
    }

    if (media.publicationStatus === "documentary-excerpt-reviewed") {
      assert(Boolean(media.editorialReviewBasis && media.humanReviewNotes && media.inclusionRationale), `${media.id}: documentary excerpt lacks required review notes.`);
      assert(/no (?:blanket|general|broader)|not a (?:general )?(?:copyright|rights)/i.test(`${media.license} ${media.rightsStatement} ${media.editorialReviewBasis}`), `${media.id}: review must not imply a blanket government-media rights claim.`);
    }

    const originalBytes = localFile(media.archivalOriginalPath, media.id);
    if (originalBytes) {
      assert(sha256(originalBytes) === media.contentHash, `${media.id}: content hash mismatch for ${media.archivalOriginalPath}`);
      const originalName = media.archivalOriginalPath.toLocaleLowerCase();
      if (originalName.endsWith(".pdf")) assert(originalBytes.subarray(0, 5).toString("ascii") === "%PDF-", `${media.id}: archival original is not a PDF.`);
      if (/\.jpe?g$/.test(originalName)) assert(originalBytes[0] === 0xff && originalBytes[1] === 0xd8, `${media.id}: archival original is not a JPEG.`);
      assert(!AI_METADATA_PATTERN.test(originalBytes.toString("latin1")), `${media.id}: archival original contains AI-generation metadata.`);
    }

    const derivativePaths = new Set();
    for (const derivative of media.derivatives) {
      assert(!derivativePaths.has(derivative.path), `${media.id}: duplicate derivative path ${derivative.path}`);
      derivativePaths.add(derivative.path);
      const derivativeBytes = localFile(derivative.path.replace(/^\//, "public/"), media.id);
      if (!derivativeBytes) continue;
      assert(sha256(derivativeBytes) === derivative.contentHash, `${media.id}: derivative hash mismatch for ${derivative.path}`);
      const dimensions = webpDimensions(derivativeBytes);
      assert(Boolean(dimensions), `${media.id}: derivative is not a supported WebP file: ${derivative.path}`);
      if (dimensions) {
        assert(dimensions.width === derivative.width && dimensions.height === derivative.height, `${media.id}: derivative dimensions mismatch for ${derivative.path}`);
      }
      assert(!AI_METADATA_PATTERN.test(derivativeBytes.toString("latin1")), `${media.id}: derivative contains AI-generation metadata.`);
    }
    const display = media.derivatives.find((derivative) => derivative.path === media.localPath);
    assert(Boolean(display), `${media.id}: localPath is not one of the hashed derivatives.`);
    if (display) assert(display.width === media.width && display.height === media.height, `${media.id}: display dimensions differ from localPath derivative metadata.`);
  }

  for (const event of eventsSource.events) {
    for (const mediaId of event.mediaIds) {
      const media = mediaMap.get(mediaId);
      assert(Boolean(media), `${event.id}: unknown media ID ${mediaId}`);
      assert(media?.eventIds.includes(event.id), `${event.id}: media ${mediaId} does not reciprocally reference the event.`);
    }
  }

  for (const fallback of published.data.fallbacks) {
    const relativePath = fallback.localPath.replace(/^\//, "public/");
    const bytes = localFile(relativePath, fallback.id);
    if (!bytes) continue;
    assert(sha256(bytes) === fallback.contentHash, `${fallback.id}: content hash mismatch.`);
    assert(fallback.localPath === UNIVERSAL_FALLBACK_PATH, `${fallback.id}: fallback must use ${UNIVERSAL_FALLBACK_PATH}.`);
    assert(fallback.fallbackType === "unknown-person" && fallback.format === "png", `${fallback.id}: fallback type and format must be unknown-person PNG.`);
    assert(fallback.altText === "Neutral archive placeholder silhouette", `${fallback.id}: universal fallback alt text changed.`);
    assert(fallback.attributionText === "No verified documentary image available.", `${fallback.id}: universal fallback caption changed.`);
    const dimensions = pngDimensions(bytes);
    assert(Boolean(dimensions), `${fallback.id}: universal fallback is not a valid PNG.`);
    if (dimensions) {
      assert(dimensions.width === fallback.width && dimensions.height === fallback.height, `${fallback.id}: PNG dimensions differ from manifest metadata.`);
    }
    assert(!AI_METADATA_PATTERN.test(bytes.toString("latin1")), `${fallback.id}: fallback PNG contains AI-generation metadata.`);
  }

  assert(!LEGACY_FALLBACK_PATTERN.test(JSON.stringify(published.data.fallbacks)), "Legacy SVG fallback entered the production manifest.");
  const documentaryArchiveActorSlugs = new Set(
    actorsSource.actors
      .filter((actor) => actor.archiveActorSlug && coveredActors.has(actor.actorId))
      .map((actor) => actor.archiveActorSlug)
  );
  actorFallbackUsages = Object.keys(negotiationIndex.groups).length - documentaryArchiveActorSlugs.size;
  eventFallbackUsages = eventsSource.events.filter((event) => !event.mediaIds.some((mediaId) => mediaMap.has(mediaId))).length;

  for (const candidate of rejected.data.candidates) {
    candidate.actorIds.forEach((id) => assert(actorIds.has(id), `${candidate.id}: unknown actor ID ${id}`));
    candidate.eventIds.forEach((id) => assert(eventMap.has(id), `${candidate.id}: unknown event ID ${id}`));
  }
}

if (failures.length > 0) {
  console.error(`Actor-media validation failed with ${failures.length} issue(s):`);
  failures.forEach((failure) => console.error("- " + failure));
  process.exit(1);
}

const actorCoverage = new Set(published.data.media.flatMap((media) => media.actorIds)).size;
console.log(`Actor-media validation passed: ${published.data.media.length} approved documentary image(s), 1 universal PNG fallback asset, ${actorFallbackUsages + eventFallbackUsages} logical fallback context(s) (${actorFallbackUsages} actor page, ${eventFallbackUsages} unique event), ${actorCoverage}/${actorsSource.actors.length} lineage actors with documentary media, ${rejected.data.candidates.length} rejected candidate(s); hashes, PNG dimensions, reciprocal links, sources, rights review, procedural wording, and no-hotlink/no-AI policy verified.`);
