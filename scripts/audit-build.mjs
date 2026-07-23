import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { extname, join, relative, resolve, sep } from "node:path";

const projectRoot = process.cwd();
const distRoot = resolve(projectRoot, "dist");
const notesDataset = JSON.parse(readFileSync(resolve(projectRoot, "data/generated/ransomware-notes.json"), "utf8"));
const siteUpdates = JSON.parse(readFileSync(resolve(projectRoot, "data/site-updates.json"), "utf8"));
const lineageActors = JSON.parse(readFileSync(resolve(projectRoot, "data/lineage/actors.json"), "utf8"));
const lineageRelationships = JSON.parse(readFileSync(resolve(projectRoot, "data/lineage/relationships.json"), "utf8"));
const lineageEvents = JSON.parse(readFileSync(resolve(projectRoot, "data/lineage/events.json"), "utf8"));
const lineageSources = JSON.parse(readFileSync(resolve(projectRoot, "data/lineage/sources.json"), "utf8"));
const actorMedia = JSON.parse(readFileSync(resolve(projectRoot, "data/media/actor-media.json"), "utf8"));
const negotiationIndex = JSON.parse(readFileSync(resolve(projectRoot, "chat_index.json"), "utf8"));
const seizureDataset = JSON.parse(readFileSync(resolve(projectRoot, "data/generated/seizure-banners.json"), "utf8"));
const seizureReport = JSON.parse(readFileSync(resolve(projectRoot, "data/generated/seized-fyi-import-report.json"), "utf8"));
const failures = [];

function filesBelow(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const fullPath = join(directory, entry.name);
    return entry.isDirectory() ? filesBelow(fullPath) : [fullPath];
  });
}

function assert(condition, message) {
  if (!condition) failures.push(message);
}

function luminance(hex) {
  const channels = hex.slice(1).match(/.{2}/g).map((value) => Number.parseInt(value, 16) / 255);
  const linear = channels.map((value) => value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4);
  return .2126 * linear[0] + .7152 * linear[1] + .0722 * linear[2];
}

function contrast(foreground, background) {
  const light = Math.max(luminance(foreground), luminance(background));
  const dark = Math.min(luminance(foreground), luminance(background));
  return (light + .05) / (dark + .05);
}

function assertContains(path, markers) {
  const html = readFileSync(join(distRoot, path), "utf8");
  markers.forEach((marker) => assert(html.includes(marker), path + ": missing archive UI marker " + marker));
}

function routeTarget(href) {
  const clean = href.split("#", 1)[0].split("?", 1)[0];
  if (!clean) return null;
  const path = clean.startsWith("/") ? clean.slice(1) : clean;
  if (path === "") return join(distRoot, "index.html");
  if (extname(path)) return join(distRoot, path);
  return join(distRoot, path, "index.html");
}

assert(existsSync(distRoot), "dist directory is missing");
const allFiles = filesBelow(distRoot);
const htmlFiles = allFiles.filter((file) => file.endsWith(".html"));
const noteDetailFiles = notesDataset.notes.map((note) =>
  join(distRoot, ...note.path.replace(/^\//, "").split("/").filter(Boolean), "index.html")
);
const noteFamilyFiles = notesDataset.families.map((family) =>
  join(distRoot, ...family.path.replace(/^\//, "").split("/").filter(Boolean), "index.html")
);
const noteDetailNames = new Set(noteDetailFiles.map((file) => relative(distRoot, file)));
const activeSeizureRecords = seizureDataset.records.filter((record) => record.activeUpstream);
const publishedSeizureRecords = seizureDataset.records;
const seizureDetailFiles = publishedSeizureRecords.map((record) =>
  join(distRoot, "seizures", record.slug, "index.html")
);
const seizureDetailNames = new Set(seizureDetailFiles.map((file) => relative(distRoot, file)));
const lineageOnlyActors = lineageActors.actors.filter((actor) => !actor.archiveActorSlug);
const seizureCollectionPages = 7;
const expectedHtmlPages = 279
  + notesDataset.statistics.notes
  + notesDataset.statistics.families
  + 2
  + 1
  + lineageOnlyActors.length
  + publishedSeizureRecords.length
  + seizureCollectionPages;
const transcriptFiles = htmlFiles.filter((file) => relative(distRoot, file).startsWith(`negotiations${sep}`));
let sourceLinkedTranscripts = 0;
let multiParagraphMessages = 0;
let auditedNotePages = 0;
let auditedSeizurePages = 0;

assert(seizureReport.summary.upstreamRecords === seizureDataset.statistics.upstreamRecords, "seizure import report upstream count differs from normalized dataset");
assert(seizureReport.summary.importedMetadata === seizureDataset.statistics.importedMetadata, "seizure import report metadata count differs from normalized dataset");
assert(seizureReport.summary.locallyArchivedMedia === seizureDataset.statistics.locallyArchivedMedia, "seizure import report media count differs from normalized dataset");
assert(seizureReport.summary.metadataOnly === seizureDataset.statistics.metadataOnly, "seizure import report metadata-only count differs from normalized dataset");
assert(seizureReport.summary.failed === seizureDataset.statistics.failed, "seizure import report failed count differs from normalized dataset");
assert(seizureReport.summary.associatedDomains === seizureDataset.statistics.associatedDomains, "seizure import report domain count differs from normalized dataset");
assert(
  seizureReport.changes.new.length
    + seizureReport.changes.changed.length
    + seizureReport.changes.unchanged.length
    === activeSeizureRecords.length,
  "seizure import change report does not account for every active record"
);

assert(htmlFiles.length === expectedHtmlPages, `expected ${expectedHtmlPages} HTML pages, found ${htmlFiles.length}`);
assert(transcriptFiles.length === 242, `expected 242 transcript pages, found ${transcriptFiles.length}`);
assert(noteDetailFiles.every(existsSync), "one or more generated ransomware-note routes are missing");
assert(noteFamilyFiles.every(existsSync), "one or more generated ransomware-note family routes are missing");
assert(seizureDetailFiles.every(existsSync), "one or more generated seizure-record routes are missing");
for (const record of publishedSeizureRecords) {
  for (const extension of ["txt", "json", "csv"]) {
    assert(
      existsSync(join(distRoot, "seizures", record.slug, `domains.${extension}`)),
      `${record.id}: ${extension.toUpperCase()} domain export route is missing`
    );
  }
}
assert(existsSync(join(distRoot, "pagefind", "pagefind.js")), "Pagefind browser bundle is missing");
assert(existsSync(join(distRoot, "_headers")), "Cloudflare _headers file is missing");
assert(existsSync(join(distRoot, "sitemap.xml")), "sitemap.xml is missing");
assert(existsSync(join(distRoot, "records", "index.html")), "complete record index route is missing");
assert(existsSync(join(distRoot, "notes", "index.html")), "ransomware-notes archive route is missing");
assert(existsSync(join(distRoot, "notes", "search", "index.html")), "ransomware-notes search route is missing");
assert(existsSync(join(distRoot, "about", "index.html")), "about route is missing");
assert(existsSync(join(distRoot, "contact", "index.html")), "contact route is missing");
assert(existsSync(join(distRoot, "updates", "index.html")), "updates route is missing");
assert(existsSync(join(distRoot, "lineage", "index.html")), "actor-lineage directory route is missing");
for (const route of [
  ["seizures", "index.html"],
  ["seizures", "search", "index.html"],
  ["seizures", "categories", "index.html"],
  ["seizures", "agencies", "index.html"],
  ["seizures", "years", "index.html"],
  ["seizures", "domains", "index.html"],
  ["seizures", "releases", "index.html"]
]) {
  assert(existsSync(join(distRoot, ...route)), `seizure collection route is missing: /${route.slice(0, -1).join("/")}/`);
}
for (const actor of lineageOnlyActors) {
  assert(existsSync(join(distRoot, "lineage", actor.actorSlug, "index.html")), `lineage-only route is missing: ${actor.actorSlug}`);
}
assert(existsSync(join(distRoot, "assets", "team", "pjx.webp")), "pjx maintainer portrait is missing");
assert(existsSync(join(distRoot, "assets", "team", "82dd1dc2b5d6.webp")), "82dd1dc2b5d6 maintainer portrait is missing");
assert(existsSync(join(distRoot, "images", "maintainers", "you.jpg")), "you maintainer portrait is missing");
const sourceBrandAsset = resolve(projectRoot, "public/assets/branding/extortion-wiki-logo.png");
const builtBrandAsset = join(distRoot, "assets", "branding", "extortion-wiki-logo.png");
assert(existsSync(sourceBrandAsset), "custom extortion.wiki logo source asset is missing");
assert(existsSync(builtBrandAsset), "custom extortion.wiki logo build asset is missing");
if (existsSync(sourceBrandAsset) && existsSync(builtBrandAsset)) {
  assert(readFileSync(sourceBrandAsset).equals(readFileSync(builtBrandAsset)), "built custom logo differs from its source asset");
}
assert(!existsSync(resolve(projectRoot, "public/favicon.svg")), "obsolete generated emblem still exists");

assertContains("index.html", ["extortion.wiki", "site-identity__logo", "src=\"/assets/branding/extortion-wiki-logo.png\"", "alt=\"extortion.wiki logo\"", "global-header", "site-sidebar", "page-header--home", "archive-collections-title", "Ransomware notes", "Website seizure banners", "6,788", "overview-table", "recent-records", "actor-category-index", "Archive updates"]);
assertContains(join("records", "index.html"), ["record-index-filter", "record-index-actor", "complete-record-index", "directory-sort-links"]);
assertContains(join("actors", "index.html"), ["index-navigation", "actor-directory-filter", "actor-directory-table", "Dataset coverage"]);
assertContains(join("actors", "akira", "index.html"), ["actor-pagination", "actor-lineage-title", "actor-lineage-aliases-title", "actor-lineage-timeline-title", "actor-lineage-relationships-title", "media-cisa-akira-advisory", "documentary excerpt reviewed", "lineage-event-card", "actor-ransomware-notes-title", "Browse Akira notes", "actor-message-query-akira", "actor-record-from", "actor-record-table", "metadata-panel"]);
assertContains(join("actors", "lockbit3-0", "index.html"), ["ABCD ransomware", "Predecessor", "Operation Cronos", "High confidence", "source-cisa-lockbit-2023", "media-fbi-matveev-wanted", "media-nca-lockbit-cronos-seizure", "status: wanted"]);
assertContains(join("actors", "qilin", "index.html"), ["Agenda", "event-qilin-rebrand", "G1050", "Water Galura", "MITRE ATT&amp;CK 19.1", "media-hhs-qilin-advisory"]);
assertContains(join("negotiations", "lockbit3-0", "royalmailgroup-com", "index.html"), ["page-metadata-rail", "transcript-document", "record-metadata-table", "archived-message", "transcript-message-victim", "data-copy-citation", "data-print-transcript", "Open source JSON"]);
assertContains(join("negotiations", "lockbit3-0", "royalmailgroup-com", "index.html"), ["record-lineage-context-title", "Canonical lineage", "data-pagefind-meta=\"canonical-actor\"", "View actor timeline"]);
assertContains(join("search", "index.html"), ["search-interface", "corpus-filter", "actor-filter", "year-filter", "family-filter", "format-filter", "archive-search-results"]);
assertContains(join("notes", "index.html"), ["notes-search-title", "notes-overview-title", "family-index-title", "recent-notes-title", "notes-family-table", "ThreatLabz/ransomware_notes"]);
assertContains(join("notes", "search", "index.html"), ["data-fixed-corpus=\"ransomware-note\"", "family-filter", "format-filter", "archive-search-results"]);
assertContains(join("notes", "akira", "index.html"), ["family-notes-title", "family-negotiations-title", "family-provenance", "akira_readme.txt"]);
assertContains(join("notes", "akira", "akira-readme-txt", "index.html"), ["note-source-viewer", "note-akira-akira-readme-txt", "data-pagefind-filter=\"corpus\"", "ransomware-note", "data-pagefind-meta=\"canonical-actor\"", "note-lineage-context-title", "Related negotiation records", "Stable internal citation"]);
assertContains(join("lineage", "index.html"), ["Actor lineage &amp; alias timeline", "documented-timeline", "lineage-card-timeline", "lineage-event-card__media", "actor-lineage-index", "relationship-directory", "data-lineage-filters", "Confidence model", "Evidence-only entity", "relationship-darkside-blackmatter-possible-rebrand"]);
assertContains(join("lineage", "abcd-ransomware", "index.html"), ["ABCD ransomware", "actor-lineage-title", "Successor", "LockBit", "source-cisa-lockbit-2023", "media-cisa-lockbit-advisory"]);
assertContains(join("methodology", "index.html"), ["article-page", "article-body", "lineage-evidence", "media-review", "documentary-excerpt-reviewed", "unknown-person.png", "universal fallback", "seized.fyi synchronization", "without a topic filter", "rail-page-tools", "metadata-panel"]);
assertContains(join("about", "index.html"), ["about-page", "maintainer-gallery", "wiki-thumbnail", "pjx.webp", "82dd1dc2b5d6.webp", "you.jpg", "Archive maintainer, technically", "A person pointing at themselves"]);
assertContains(join("contact", "index.html"), ["Contact us", "Contact via Session", "data-copy-session-id", "05b56c4c050234e772b73f08f27eb2f56a3e5c74d952e23e6b8e2fdebf9102d30a", "Only official contact channel", "/scripts/contact.js"]);
assertContains(join("updates", "index.html"), ["Updates and changelog", "changelog-policy", "update-log", "changelog-entry", "data/site-updates.json", "Website Seizure Banner Archive introduced", "Actor lineage and alias timeline introduced", "Public changelog introduced", "Ransomware notes added as a first-class archive"]);
const updatesHtml = readFileSync(join(distRoot, "updates", "index.html"), "utf8");
const renderedUpdateEntries = (updatesHtml.match(/class="changelog-entry"/g) ?? []).length;
assert(renderedUpdateEntries === siteUpdates.entries.length, "updates route does not render every manifest entry");
for (const entry of siteUpdates.entries) {
  assert(updatesHtml.includes(`id="${entry.id}"`), "updates route is missing entry anchor " + entry.id);
}

assertContains(join("attribution", "index.html"), ["threatlabz-source-record", "ThreatLabz/ransomware_notes", notesDataset.source.commit, "lineage-source-record", `${lineageActors.actors.length}`, `${lineageRelationships.relationships.length}`, `${lineageEvents.events.length}`, `${lineageSources.sources.length}`, "Approved media", "Local fallback assets", "documentary-excerpt-reviewed", "seized-fyi-source-record", "seized.fyi", seizureDataset.source.rawSnapshotHash, `${seizureDataset.statistics.upstreamRecords}`, seizureDataset.statistics.associatedDomains.toLocaleString("en-US"), "threatlabz-license-notice", "Copyright (c) 2022 Zscaler ThreatLabz"]);
assertContains(join("seizures", "index.html"), ["Website Seizure Banner Archive", "Collection boundary", "Snapshot overview", "Search seizure records", "Recently added upstream records", "Complete archive table", "no topic filter applied", `${seizureDataset.statistics.upstreamRecords}`, `${seizureDataset.statistics.associatedDomains}`]);
assertContains(join("seizures", "search", "index.html"), ["data-fixed-corpus=\"seizure-banner\"", "seizure-year-filter", "seizure-category-filter", "seizure-media-filter", "seizure-agency-filter", "archive-search-results"]);
assertContains(join("seizures", "domains", "index.html"), ["Affected domain browser", "Paginated affected-domain index", "100 rows per page", "/scripts/seizure-domains.js"]);
assertContains(join("seizures", "releases", "index.html"), ["Dataset snapshots and changelog", "Current reconciliation", "Release history", "npm run sync:seizures", seizureDataset.source.rawSnapshotHash]);

const hiveSeizure = activeSeizureRecords.find((record) => record.relatedActorIds.includes("actor-hive"));
assert(Boolean(hiveSeizure), "explicit Hive seizure crosslink is missing from the normalized dataset");
if (hiveSeizure) {
  assertContains(join("seizures", hiveSeizure.slug, "index.html"), [
    hiveSeizure.title,
    "Archived seizure banner",
    "Affected domains",
    "Related extortion.wiki records",
    "Actor: ",
    "Hive",
    "Stable internal citation",
    hiveSeizure.contentHash
  ]);
}
const babukTranscript = readFileSync(join(distRoot, "negotiations", "babuk", "20210428", "index.html"), "utf8");
const paragraphTranscript = readFileSync(join(distRoot, "negotiations", "pear", "20250720", "index.html"), "utf8");
const hashTranscript = readFileSync(join(distRoot, "negotiations", "hive", "20211113", "index.html"), "utf8");
assert(babukTranscript.includes("<p>you are right, data is sensible. But I don&#39;t know, which kind of information about our company you have? we have small company from Czech Republic."), "Babuk hard-wrapped sentence was not normalized");
assert(babukTranscript.includes("<p>https://www.google.com/maps/place/[redacted]?hl=cs-CZ</p>"), "Babuk URL token was not preserved as inert paragraph text");
assert(paragraphTranscript.includes("</p><p>"), "intentional source paragraph separation was not rendered");
assert(hashTranscript.includes("12baa6c83e6f8b059e7f14cb67bdad4e917b90bc8a139b5379a4b42a0c92a6be"), "long hash token was not preserved");

const responsiveCss = readFileSync(resolve(projectRoot, "src/styles/responsive.css"), "utf8");
const baseCss = readFileSync(resolve(projectRoot, "src/styles/base.css"), "utf8");
const printCss = readFileSync(resolve(projectRoot, "src/styles/print.css"), "utf8");
const tokensCss = readFileSync(resolve(projectRoot, "src/styles/tokens.css"), "utf8");
const pagesCss = readFileSync(resolve(projectRoot, "src/styles/pages.css"), "utf8");
const globalCss = readFileSync(resolve(projectRoot, "src/styles/global.css"), "utf8");
const vectorCss = readFileSync(resolve(projectRoot, "src/styles/vector.css"), "utf8");
const transcriptComponent = readFileSync(resolve(projectRoot, "src/components/TranscriptMessage.astro"), "utf8");
const transcriptNormalizer = readFileSync(resolve(projectRoot, "src/lib/transcript-text.mjs"), "utf8");
const siteUpdatesLoader = readFileSync(resolve(projectRoot, "src/lib/site-updates.ts"), "utf8");
const allCss = filesBelow(resolve(projectRoot, "src/styles"))
  .filter((file) => file.endsWith(".css"))
  .map((file) => readFileSync(file, "utf8"))
  .join("\n");

assert(globalCss.indexOf("./vector.css") < globalCss.indexOf("./responsive.css"), "Vector styles must load before responsive overrides");
assert(siteUpdatesLoader.includes('import siteUpdatesSource from "../../data/site-updates.json"'), "site-updates manifest is not tracked by Vite HMR");
assert(!siteUpdatesLoader.includes("readFileSync"), "site-updates loader uses an opaque filesystem read that can serve stale dev data");
assert(!siteUpdatesLoader.includes("cachedUpdates"), "site-updates loader retains a stale module-level cache");
assert(baseCss.includes(".site-identity__logo"), "custom image logo styles are missing");
assert(baseCss.includes("object-fit: contain"), "custom image logo must preserve its aspect ratio");
assert(!allCss.includes(".site-identity__mark"), "obsolete generated logo styles still exist");
assert(vectorCss.includes("grid-template-columns: 20rem minmax(18rem, 31.25rem) minmax(12rem, 1fr)"), "custom-logo desktop header proportions are missing");
assert(/@media \(max-width: 64rem\)[\s\S]*?\.site-identity__text small\s*\{[^}]*display:\s*none/.test(responsiveCss), "header subtitle is not hidden at the compact-layout breakpoint");
assert(vectorCss.includes(".record-summary-strip"), "Wikipedia-style record metadata treatment is missing");
assert(responsiveCss.includes("@media (max-width: 90rem)"), "metadata-rail collapse breakpoint is missing");
assert(responsiveCss.includes("@media (max-width: 64rem)"), "tablet navigation breakpoint is missing");
assert(responsiveCss.includes("@media (max-width: 46rem)"), "mobile layout breakpoint is missing");
assert(responsiveCss.includes("@media (max-width: 54rem)"), "maintainer tablet-wrap breakpoint is missing");
assert(pagesCss.includes("grid-template-columns: repeat(3, minmax(0, 1fr))"), "three-column maintainer layout is missing");
assert(pagesCss.includes("aspect-ratio: 1 / 1"), "square maintainer image ratio is missing");
assert(pagesCss.includes("object-fit: cover"), "maintainer image crop behavior is missing");
assert(pagesCss.includes("object-position: center 20%"), "maintainer image focal position is missing");
assert(responsiveCss.includes(".site-sidebar"), "desktop navigation adaptation is missing");
assert(responsiveCss.includes(".page-metadata-rail"), "responsive metadata rail handling is missing");
assert(responsiveCss.includes(".message-header"), "mobile transcript header adaptation is missing");
assert(responsiveCss.includes(".message-date time"), "mobile timestamp wrapping rule is missing");
assert(responsiveCss.includes("max-width: 100%"), "mobile transcript width constraint is missing");
assert(responsiveCss.includes(".data-table-region"), "horizontal table overflow handling is missing");
assert(transcriptComponent.includes("normalizeTranscriptText(message.content)"), "shared message component does not normalize rendered text");
assert(transcriptComponent.includes("<p>{paragraph}</p>"), "shared message component does not emit semantic paragraphs");
assert(transcriptComponent.includes('class="message-role"'), "transcript role metadata region is missing");
assert(transcriptNormalizer.includes('source.replace(/\\r\\n?/g, "\\n")'), "line-ending normalization is missing");
assert(transcriptNormalizer.includes('.split(/\\n(?:[ \\t]*\\n)+/)'), "paragraph-boundary preservation is missing");
assert(pagesCss.includes("grid-template-columns: max-content minmax(0, 1fr) max-content"), "desktop transcript metadata grid is missing");
assert(responsiveCss.includes(".note-title-details"), "responsive ransomware-note metadata handling is missing");
assert(pagesCss.includes("max-width: 78ch"), "readable transcript text measure is missing");
assert(pagesCss.includes("white-space: normal"), "normalized transcript body still preserves hard source wraps");
assert(pagesCss.includes("word-break: normal"), "normal transcript word breaking is missing");
assert(pagesCss.includes("overflow-wrap: anywhere"), "long transcript token wrapping is missing");
assert(printCss.includes("@media print"), "print stylesheet is missing");
assert(printCss.includes(".archived-message"), "print transcript rules are missing");
assert(pagesCss.includes(".note-source-viewer"), "ransomware-note source viewer styles are missing");
assert(pagesCss.includes("white-space: pre-wrap"), "ransomware-note whitespace preservation is missing");
assert(pagesCss.includes("max-width: none"), "ransomware-note viewer is constrained to a narrow measure");
assert(pagesCss.includes("word-break: break-word"), "ransomware-note long-token wrapping is missing");
assert(printCss.includes(".note-source-viewer"), "ransomware-note print handling is missing");
assert(pagesCss.includes(".changelog-entry"), "changelog entry styles are missing");
assert(pagesCss.includes("grid-template-columns: 8rem minmax(0, 1fr)"), "desktop changelog layout is missing");
assert(/@media \(max-width: 46rem\)[\s\S]*?\.changelog-change/.test(responsiveCss), "responsive changelog layout is missing");
assert(printCss.includes(".record-utilities"), "print utility suppression is missing");
assert(pagesCss.includes(".lineage-card-timeline"), "actor-lineage card timeline styles are missing");
assert(pagesCss.includes(".confidence-label"), "lineage confidence-label styles are missing");
assert(pagesCss.includes(".documentary-media-fallback"), "documentary-media fallback styles are missing");
assert(pagesCss.includes(".fallback-media-visual"), "documentary fallback image styles are missing");
assert(pagesCss.includes("object-fit: contain"), "documentary evidence contain behavior is missing");
assert(/@media \(max-width: 46rem\)[\s\S]*?\.lineage-card-timeline/.test(responsiveCss), "responsive lineage card timeline layout is missing");
assert(pagesCss.includes(".seizure-gallery"), "seizure-banner gallery styles are missing");
assert(pagesCss.includes(".seizure-media__asset"), "seizure media-viewer styles are missing");
assert(/\.seizure-media__asset[\s\S]*?object-fit:\s*contain/.test(pagesCss), "seizure documentary media must use object-fit: contain");
assert(pagesCss.includes(".seizure-domain-list"), "safe affected-domain list styles are missing");
assert(pagesCss.includes("overflow-wrap: anywhere"), "long affected domains are not safely wrapped");
assert(/@media \(max-width: 46rem\)[\s\S]*?\.seizure-gallery/.test(responsiveCss), "responsive seizure gallery layout is missing");
assert(printCss.includes(".seizure-gallery"), "seizure archive print handling is missing");

for (const token of [
  "--color-canvas",
  "--color-surface-subtle",
  "--color-text",
  "--color-text-secondary",
  "--color-link",
  "--color-link-visited",
  "--color-border",
  "--color-actor-background",
  "--color-victim-background",
  "--font-interface",
  "--font-document",
  "--font-metadata",
  "--font-size-x-small",
  "--font-size-small",
  "--font-size-medium",
  "--font-size-large",
  "--font-size-x-large",
  "--font-size-xx-large",
  "--font-size-page-title",
  "--line-height-small",
  "--line-height-medium",
  "--line-height-heading",
  "--workspace-max",
  "--sidebar-width",
  "--rail-width"
]) {
  assert(tokensCss.includes(token), "knowledge archive design token missing: " + token);
}

assert(baseCss.includes("font-size: 16px"), "Wikimedia standard 16px root typography is missing");
assert(baseCss.includes("font-size: var(--font-size-page-title)"), "consistent page-title token is not applied");
assert(!responsiveCss.includes("font-size: 14px"), "mobile viewport incorrectly changes the root type scale");
assert(!responsiveCss.includes(".page-header h1"), "mobile viewport incorrectly overrides the page-title scale");

for (const [name, foreground, background] of [
  ["primary text", "#202122", "#ffffff"],
  ["secondary text", "#54595d", "#ffffff"],
  ["link text", "#3366cc", "#ffffff"],
  ["visited link", "#6b4ba1", "#ffffff"],
  ["brand mark", "#ffffff", "#202122"],
  ["threat sender", "#6b2c2c", "#f7e7e5"],
  ["victim sender", "#294d61", "#e8f0f4"],
  ["warning text", "#5c3b00", "#fff8e6"]
]) {
  assert(contrast(foreground, background) >= 4.5, name + " does not meet WCAG AA contrast");
}

for (const prohibited of ["linear-gradient(", "radial-gradient(", "backdrop-filter", "box-shadow:", "text-shadow:"]) {
  assert(!allCss.includes(prohibited), "prohibited modern visual effect found: " + prohibited);
}
const radiusValues = [...allCss.matchAll(/border-radius:\s*([^;]+);/g)].map((match) => match[1].trim());
assert(radiusValues.every((value) => value.split(/\s+/).every((part) => part === "0" || part === "2px" || part === "50%")), "border radius exceeds the restrained control and search-icon treatment");
assert(!allCss.includes("--site-width"), "obsolete narrow site-width token remains");
assert(!/(?:^|[\\s:])62rem\\b/m.test(allCss), "obsolete 62rem centered shell remains");
assert(!allCss.includes(".site-frame"), "obsolete framed website shell remains");
assert(tokensCss.includes("--workspace-max: 1800px"), "working width is not configured for wide desktop viewports");
assert(tokensCss.includes("--sidebar-width: 220px"), "desktop navigation is not 220px");
assert(tokensCss.includes("--rail-width: 280px"), "metadata rail is not 280px");
assert(allCss.includes("grid-template-columns: var(--sidebar-width) minmax(0, 1fr) var(--rail-width)"), "three-column desktop archive grid is missing");
assert(statSync(resolve(projectRoot, "src/styles/components.css")).size < 40000, "component CSS is unexpectedly large");

for (const obsolete of [
  "src/components/LaunchSequence.astro",
  "src/components/ArchiveDisplay.astro",
  "src/components/MobileNavigation.astro",
  "src/components/TranscriptSidebar.astro",
  "src/styles/motion.css"
]) {
  assert(!existsSync(resolve(projectRoot, obsolete)), "obsolete dashboard file still exists: " + obsolete);
}

for (const file of htmlFiles) {
  const name = relative(distRoot, file);
  const html = readFileSync(file, "utf8");
  assert(/^<!doctype html>/i.test(html), `${name}: missing HTML doctype`);
  assert(/<html lang="en">/.test(html), `${name}: missing document language`);
  assert(/class="skip-link" href="#main-content"/.test(html), `${name}: missing functional skip link`);
  assert(/<meta name="description" content="[^"]+">/.test(html), `${name}: missing meta description`);
  assert(/<link rel="canonical" href="https:\/\/extortion\.wiki\//.test(html), `${name}: missing canonical URL`);
  assert(html.includes("extortion.wiki"), `${name}: extortion.wiki brand is missing`);
  assert(!html.includes("extortion.pw"), `${name}: obsolete extortion.pw brand remains`);
  assert((html.match(/<main\b/g) ?? []).length === 1, `${name}: expected exactly one main landmark`);
  assert((html.match(/<h1\b/g) ?? []).length === 1, `${name}: expected exactly one h1`);
  assert(!/<script(?![^>]*\bsrc=)[^>]*>/i.test(html), `${name}: contains an inline script blocked by CSP`);
  assert(!/(?:href|src)="https?:\/\/fonts\.(?:googleapis|gstatic)\.com/i.test(html), `${name}: contains an external font dependency`);
  assert(!/class="(?:home-hero|app-header|transcript-sidebar|launch-sequence|site-frame|archive-masthead)"/.test(html), `${name}: contains obsolete dashboard or retro-shell markup`);
  assert(/<header class="global-header"/.test(html), `${name}: missing full-width global header`);
  assert(/<aside class="site-sidebar"/.test(html), `${name}: missing desktop left navigation`);
  assert(/<footer class="site-footer"/.test(html), `${name}: missing footer landmark`);

  const tableCount = (html.match(/<table\b/g) ?? []).length;
  const captionCount = (html.match(/<caption\b/g) ?? []).length;
  assert(tableCount === captionCount, `${name}: every data table must have a caption`);

  for (const match of html.matchAll(/<(?:input|select)\b[^>]*\bid="([^"]+)"[^>]*>/g)) {
    assert(new RegExp(`<label[^>]+for="${match[1]}"`).test(html), `${name}: form control #${match[1]} has no explicit label`);
  }
  for (const match of html.matchAll(/<img\b([^>]*)>/g)) {
    assert(/\balt="[^"]*"/.test(match[1]), `${name}: image is missing alt text`);
    assert(!/\bsrc="https?:/i.test(match[1]), `${name}: externally hotlinked image is prohibited`);
  }

  const ids = [...html.matchAll(/(?:^|\s)id="([^"]+)"/g)].map((match) => match[1]);
  assert(ids.length === new Set(ids).size, `${name}: duplicate HTML IDs found`);

  for (const match of html.matchAll(/href="([^"]+)"/g)) {
    const href = match[1];
    if (!href || href.startsWith("#") || /^(?:https?:|mailto:|tel:)/.test(href)) continue;
    const target = routeTarget(href);
    assert(target === null || existsSync(target), `${name}: broken internal link ${href}`);
  }

  if (name.startsWith(`negotiations${sep}`)) {
    assert(/data-pagefind-body/.test(html), `${name}: transcript missing Pagefind body marker`);
    assert(/class="transcript"/.test(html), `${name}: transcript list is missing`);
    assert(/class="message-content"/.test(html), `${name}: transcript has no rendered messages`);

    const messageCount = (html.match(/class="archived-message\b/g) ?? []).length;
    const headerCount = (html.match(/class="message-header"/g) ?? []).length;
    const roleCount = (html.match(/class="message-role"/g) ?? []).length;
    const messageBodies = [...html.matchAll(/<div class="message-content">([\s\S]*?)<\/div>/g)].map((match) => match[1]);
    assert(messageBodies.length === messageCount, `${name}: every message must have one body`);
    assert(headerCount === messageCount, `${name}: every message must have one metadata header`);
    assert(roleCount === messageCount, `${name}: every message must have one role label`);
    for (const body of messageBodies) {
      const paragraphCount = (body.match(/<p>/g) ?? []).length;
      assert(paragraphCount > 0, `${name}: message body is missing semantic paragraphs`);
      assert(!body.includes("<br"), `${name}: message body uses source-wrap line breaks`);
      if (paragraphCount > 1) multiParagraphMessages += 1;
    }

    const firstMessageAnchor = html.match(/id="(msg-\d{3,})"/)?.[1];
    assert(Boolean(firstMessageAnchor), `${name}: message citation anchors are missing`);
    assert(!firstMessageAnchor || html.includes(`href="#${firstMessageAnchor}"`), `${name}: first-message utility link does not match the preserved source sequence`);
    const sourceLink = html.match(/href="(https:\/\/raw\.githubusercontent\.com\/Casualtek\/Ransomchats\/[^"]+)"[^>]*>Open source JSON<\/a>/)?.[1];
    const sourceMissing = html.includes("No source URL is available. The archive declines to invent one.");
    assert(Boolean(sourceLink) !== sourceMissing, `${name}: source JSON state is missing or ambiguous`);
    if (sourceLink) sourceLinkedTranscripts += 1;
    assert(!/<a[^>]+(?:\.onion|gofile|mega\.nz)/i.test(html), `${name}: transcript infrastructure was made clickable`);
  }

  if (noteDetailNames.has(name)) {
    auditedNotePages += 1;
    assert(/data-pagefind-body/.test(html), `${name}: ransomware note missing Pagefind body marker`);
    assert(/data-pagefind-filter="corpus"[^>]*>ransomware-note</.test(html), `${name}: ransomware note missing corpus metadata`);
    assert(/data-pagefind-filter="family"/.test(html), `${name}: ransomware note missing family filter metadata`);
    assert(/data-pagefind-filter="format"/.test(html), `${name}: ransomware note missing format filter metadata`);
    assert(/data-pagefind-meta="filename"/.test(html), `${name}: ransomware note missing filename metadata`);
    assert(/data-pagefind-meta="archive-id"/.test(html), `${name}: ransomware note missing archive-ID metadata`);
    assert(/data-pagefind-meta="type">Ransomware note</.test(html), `${name}: ransomware note missing result-type metadata`);
    assert(/class="note-source-viewer"/.test(html), `${name}: ransomware note source viewer is missing`);
    assert(/class="hash-value">sha256:[a-f0-9]{64}</.test(html), `${name}: ransomware note content hash is missing`);
    assert(html.includes(notesDataset.source.commit), `${name}: ransomware note source commit is missing`);
    assert(/Stable internal citation/.test(html), `${name}: ransomware note citation is missing`);
    assert(!html.includes("\u0000"), `${name}: rendered HTML contains a forbidden NUL character`);

    const viewer = html.match(/<pre class="note-source-viewer"[^>]*><code>([\s\S]*?)<\/code><\/pre>/)?.[1] ?? "";
    assert(viewer.length > 0, `${name}: ransomware note viewer has no archived source text`);
    assert(!/<(?:script|style|form|img|iframe|link|object|embed)\b/i.test(viewer), `${name}: archived source markup became executable HTML`);
    assert(!/<a\b/i.test(viewer), `${name}: archived source URL became an active link`);
  }

  if (seizureDetailNames.has(name)) {
    auditedSeizurePages += 1;
    const record = publishedSeizureRecords.find((candidate) => name === join("seizures", candidate.slug, "index.html"));
    assert(Boolean(record), `${name}: generated route has no normalized seizure record`);
    if (!record) continue;

    assert(/data-pagefind-body/.test(html), `${name}: seizure record missing Pagefind body marker`);
    assert(/data-pagefind-filter="corpus"[^>]*data-pagefind-meta="corpus"[^>]*>seizure-banner</.test(html), `${name}: seizure record missing corpus metadata`);
    assert(/data-pagefind-filter="year"/.test(html), `${name}: seizure record missing year filter metadata`);
    assert(/data-pagefind-filter="format"/.test(html), `${name}: seizure record missing format filter metadata`);
    assert(/data-pagefind-filter="category"/.test(html), `${name}: seizure record missing category filter metadata`);
    assert(/data-pagefind-filter="archive-status"/.test(html), `${name}: seizure record missing archive-status metadata`);
    assert(/data-pagefind-meta="archive-id"/.test(html), `${name}: seizure record missing archive identifier metadata`);
    assert(/data-pagefind-meta="filename"/.test(html), `${name}: seizure record missing upstream filename metadata`);
    assert(/data-pagefind-meta="source-content-type"/.test(html), `${name}: seizure record missing source-content-type metadata`);
    assert(/data-pagefind-meta="type">Seizure banner</.test(html), `${name}: seizure record missing result-type metadata`);
    assert(/Official publishers:/.test(html), `${name}: compact search field omits official publishers`);
    assert(/Related actors:/.test(html), `${name}: compact search field omits related actors`);
    assert(html.includes(record.contentHash ?? "metadata-only"), `${name}: seizure record content hash is missing`);
    assert(html.includes("Stable internal citation"), `${name}: seizure record citation is missing`);
    assert(html.includes("seized.fyi"), `${name}: seized.fyi attribution is missing`);
    assert(html.includes(record.upstreamRecordUrl.replaceAll("&", "&amp;")), `${name}: upstream record URL is missing`);
    assert(!/<iframe\b/i.test(html), `${name}: archived seizure content is embedded in an iframe`);
    assert(!/<(?:img|source|video)\b[^>]*(?:src|poster)="https?:/i.test(html), `${name}: seizure media contains a remote hotlink`);
    assert(!/<(?:script|style|form|object|embed)\b[^>]*data-archived-source/iu.test(html), `${name}: archived HTML became executable`);

    const domainList = html.match(/<ol class="seizure-domain-list"[\s\S]*?<\/ol>/)?.[0] ?? "";
    assert(domainList.length > 0, `${name}: affected-domain list is missing`);
    assert(!/<a\b/i.test(domainList), `${name}: affected domain was made clickable`);
    assert((domainList.match(/<li>/g) ?? []).length === Math.min(record.domainCount, 100), `${name}: initial domain render exceeds the 100-row policy`);

    if (record.archiveStatus === "archived") {
      assert(Boolean(record.localOriginalPath && record.localPreviewPath), `${name}: archived record lacks local asset paths`);
      assert(!record.localOriginalPath || html.includes(record.localOriginalPath), `${name}: local original link is missing`);
      const detailedMediaPath = record.localPosterPath ?? record.localOriginalPath;
      assert(
        !detailedMediaPath
          || html.includes(`src="${detailedMediaPath}"`)
          || html.includes(`poster="${detailedMediaPath}"`),
        `${name}: full-resolution image or high-resolution static poster is missing`
      );
      assert(!record.localPosterPath || html.includes(record.localPosterPath), `${name}: high-resolution poster is missing`);
    }
    if (record.sourceContentType === "text/html") {
      assert(html.includes("Safe screenshot or screen capture of an HTML seizure page."), `${name}: HTML capture is not clearly labeled`);
      assert(!record.localOriginalPath?.endsWith(".html"), `${name}: executable upstream HTML is publicly linked`);
    }
  }
}

assert(multiParagraphMessages > 0, "no intentional multi-paragraph transcript messages were preserved");
assert(auditedNotePages === notesDataset.statistics.notes, `expected to audit ${notesDataset.statistics.notes} ransomware-note pages, audited ${auditedNotePages}`);
assert(auditedSeizurePages === publishedSeizureRecords.length, `expected to audit ${publishedSeizureRecords.length} seizure-record pages, audited ${auditedSeizurePages}`);

const sourceFiles = filesBelow(resolve(projectRoot, "src")).filter((file) => /\.(?:astro|ts|m?js)$/.test(file));
for (const file of sourceFiles) {
  const source = readFileSync(file, "utf8");
  assert(!/set:html|\.innerHTML\b/.test(source), `${relative(projectRoot, file)}: prohibited HTML injection API found`);
}

const searchScript = readFileSync(resolve(projectRoot, "public/scripts/search.js"), "utf8");
assert(/textContent/.test(searchScript), "search results are not constructed with textContent");
assert(/parsed\.origin !== location\.origin/.test(searchScript), "search result URLs are not constrained to the current origin");
assert(!/innerHTML|insertAdjacentHTML/.test(searchScript), "search client contains an HTML injection API");
assert(/Record ID:/.test(searchScript), "search results omit record identifiers");
assert(/Archive ID:/.test(searchScript), "search results omit ransomware-note archive identifiers");
assert(/Ransomware note/.test(searchScript), "search results omit ransomware-note type labels");
assert(/Threat actor/.test(searchScript), "search results omit threat-actor type labels");
assert(/Research page/.test(searchScript), "search results omit research-page type labels");
assert(/Seizure banner/.test(searchScript), "search results omit seizure-banner type labels");
assert(/filters\.corpus = corpus/.test(searchScript), "search client does not apply corpus filtering");
assert(/filters\.family = familyFilter\.value/.test(searchScript), "search client does not apply ransomware-note family filtering");
assert(/filters\.year = yearFilter\.value/.test(searchScript), "search client does not apply seizure year filtering");
assert(/filters\.category = seizureCategoryFilter\.value/.test(searchScript), "search client does not apply seizure category filtering");
assert(/filters\.agency = seizureAgencyFilter\.value/.test(searchScript), "search client does not apply seizure agency filtering");
const seizureDomainScript = readFileSync(resolve(projectRoot, "public/scripts/seizure-domains.js"), "utf8");
const seizureRecordScript = readFileSync(resolve(projectRoot, "public/scripts/seizure-record.js"), "utf8");
assert(/textContent/.test(seizureDomainScript), "domain browser does not render imported values through textContent");
assert(!/innerHTML|insertAdjacentHTML/.test(seizureDomainScript), "domain browser contains an HTML injection API");
assert(/const pageSize = 100/.test(seizureDomainScript), "domain browser does not enforce 100-row pagination");
assert(/parsed\.origin === location\.origin/.test(seizureDomainScript), "domain browser paths are not constrained to the current origin");
assert(/textContent/.test(seizureRecordScript), "progressive domain rendering does not use textContent");
assert(!/innerHTML|insertAdjacentHTML/.test(seizureRecordScript), "record domain loader contains an HTML injection API");
assert(/parsed\.origin !== location\.origin/.test(seizureRecordScript), "record domain endpoint is not constrained to the current origin");
const lineageScript = readFileSync(resolve(projectRoot, "public/scripts/lineage.js"), "utf8");
assert(/textContent/.test(lineageScript), "lineage filter status is not updated safely with textContent");
assert(!/innerHTML|insertAdjacentHTML/.test(lineageScript), "lineage client contains an HTML injection API");
assert(actorMedia.media.every((media) => !/^https?:/i.test(media.localPath)), "actor-media manifest contains a remote hotlink");
assert(actorMedia.media.length > 0, "actor-media manifest is empty");
assert(actorMedia.fallbacks.length === 1, "media manifest must contain exactly one universal fallback asset");
assert(actorMedia.fallbacks[0]?.localPath === "/assets/media/fallback/unknown-person.png", "universal fallback path is incorrect");
assert(actorMedia.fallbacks[0]?.format === "png", "universal fallback must be a PNG");
assert(actorMedia.media.every((media) => media.aiGenerated === false && media.reviewStatus === "approved"), "unapproved or AI-generated documentary media entered the manifest");
assert(actorMedia.media.some((media) => media.imageRole === "wanted-poster"), "official wanted-poster media is missing");
assert(actorMedia.media.some((media) => media.imageRole === "seizure-banner"), "authentic seizure-banner media is missing");
assert(actorMedia.media.some((media) => media.publicationStatus === "documentary-excerpt-reviewed"), "reviewed documentary excerpts are missing");
const mediaCoveredActors = new Set(actorMedia.media.flatMap((media) => media.actorIds));
for (const actor of lineageActors.actors) assert(mediaCoveredActors.has(actor.actorId), `${actor.actorId}: approved actor lead visual is missing`);
const lineageHtml = readFileSync(join(distRoot, "lineage", "index.html"), "utf8");
const renderedTimelineCards = (lineageHtml.match(/class="lineage-event-card"/g) ?? []).length;
const documentedEventIds = new Set(actorMedia.media.flatMap((media) => media.eventIds));
const expectedEventFallbacks = lineageEvents.events.filter((event) => !documentedEventIds.has(event.id)).length;
const renderedEventFallbacks = (lineageHtml.match(/data-fallback-image="\/assets\/media\/fallback\/unknown-person\.png"/g) ?? []).length;
const documentaryActorIds = new Set(actorMedia.media.flatMap((media) => media.actorIds));
const documentaryArchiveActorSlugs = new Set(
  lineageActors.actors
    .filter((actor) => actor.archiveActorSlug && documentaryActorIds.has(actor.actorId))
    .map((actor) => actor.archiveActorSlug)
);
const expectedActorFallbacks = Object.keys(negotiationIndex.groups).length - documentaryArchiveActorSlugs.size;
let renderedUniversalFallbacks = 0;
let renderedActorLeadFallbacks = 0;
let renderedLegacyFallbacks = 0;
for (const file of htmlFiles) {
  const html = readFileSync(file, "utf8");
  renderedUniversalFallbacks += (html.match(/data-fallback-image="\/assets\/media\/fallback\/unknown-person\.png"/g) ?? []).length;
  renderedActorLeadFallbacks += (html.match(/class="documentary-media-fallback"/g) ?? []).length;
  renderedLegacyFallbacks += (html.match(/(?:actor-monogram|document-record|seized-infrastructure|unknown-person)\.svg/g) ?? []).length;
}
const renderedEventFallbackInstances = renderedUniversalFallbacks - renderedActorLeadFallbacks;
assert(renderedTimelineCards === lineageEvents.events.length, "global lineage timeline does not render one card per event");
assert((lineageHtml.match(/class="lineage-event-card__media"/g) ?? []).length === renderedTimelineCards, "a lineage timeline card lacks its image or fallback region");
assert(renderedEventFallbacks === expectedEventFallbacks, `expected ${expectedEventFallbacks} universal event fallback(s), found ${renderedEventFallbacks}`);
assert(renderedActorLeadFallbacks === expectedActorFallbacks, `expected ${expectedActorFallbacks} universal actor fallback(s), found ${renderedActorLeadFallbacks}`);
assert(renderedEventFallbackInstances === expectedEventFallbacks * 2, `expected ${expectedEventFallbacks * 2} event fallback render(s) across global and actor timelines, found ${renderedEventFallbackInstances}`);
assert(renderedLegacyFallbacks === 0, "generated HTML renders a legacy SVG fallback");
assert(lineageHtml.includes("Neutral archive placeholder silhouette"), "universal fallback alt text is missing");
assert(lineageHtml.includes("No verified documentary image available."), "universal fallback caption is missing");
assert(!/<img\b[^>]*\bsrc=["']https?:/i.test(lineageHtml), "global lineage timeline contains a remote image hotlink");

const headers = readFileSync(join(distRoot, "_headers"), "utf8");
for (const directive of ["Content-Security-Policy", "object-src 'none'", "frame-ancestors 'none'", "X-Content-Type-Options: nosniff", "Referrer-Policy: no-referrer"]) {
  assert(headers.includes(directive), `security header or directive missing: ${directive}`);
}

if (failures.length > 0) {
  console.error(`Build audit failed with ${failures.length} issue(s):`);
  failures.forEach((failure) => console.error("- " + failure));
  process.exit(1);
}

console.log(`Build audit passed: ${htmlFiles.length} HTML pages, ${transcriptFiles.length} negotiation transcripts, ${auditedNotePages} ransomware notes, ${notesDataset.statistics.families} note families, ${auditedSeizurePages} seizure-banner pages, ${seizureDataset.statistics.associatedDomains} preserved affected domains, ${seizureDataset.statistics.locallyArchivedMedia} locally archived seizure media, ${lineageActors.actors.length} lineage entities, ${lineageRelationships.relationships.length} relationships, ${lineageEvents.events.length} events, ${actorMedia.media.length} approved documentary media, ${renderedUniversalFallbacks} rendered universal fallback(s) (${renderedActorLeadFallbacks} actor lead, ${renderedEventFallbackInstances} event-card render across ${expectedEventFallbacks} unique events), ${sourceLinkedTranscripts} source JSON links verified, all internal links resolved, Pagefind metadata and source-safety constraints satisfied.`);
