import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { extname, join, relative, resolve, sep } from "node:path";

const projectRoot = process.cwd();
const distRoot = resolve(projectRoot, "dist");
const notesDataset = JSON.parse(readFileSync(resolve(projectRoot, "data/generated/ransomware-notes.json"), "utf8"));
const siteUpdates = JSON.parse(readFileSync(resolve(projectRoot, "data/site-updates.json"), "utf8"));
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
const expectedHtmlPages = 279 + notesDataset.statistics.notes + notesDataset.statistics.families + 2;
const transcriptFiles = htmlFiles.filter((file) => relative(distRoot, file).startsWith(`negotiations${sep}`));
let sourceLinkedTranscripts = 0;
let multiParagraphMessages = 0;
let auditedNotePages = 0;

assert(htmlFiles.length === expectedHtmlPages, `expected ${expectedHtmlPages} HTML pages, found ${htmlFiles.length}`);
assert(transcriptFiles.length === 242, `expected 242 transcript pages, found ${transcriptFiles.length}`);
assert(noteDetailFiles.every(existsSync), "one or more generated ransomware-note routes are missing");
assert(noteFamilyFiles.every(existsSync), "one or more generated ransomware-note family routes are missing");
assert(existsSync(join(distRoot, "pagefind", "pagefind.js")), "Pagefind browser bundle is missing");
assert(existsSync(join(distRoot, "_headers")), "Cloudflare _headers file is missing");
assert(existsSync(join(distRoot, "sitemap.xml")), "sitemap.xml is missing");
assert(existsSync(join(distRoot, "records", "index.html")), "complete record index route is missing");
assert(existsSync(join(distRoot, "notes", "index.html")), "ransomware-notes archive route is missing");
assert(existsSync(join(distRoot, "notes", "search", "index.html")), "ransomware-notes search route is missing");
assert(existsSync(join(distRoot, "about", "index.html")), "about route is missing");
assert(existsSync(join(distRoot, "contact", "index.html")), "contact route is missing");
assert(existsSync(join(distRoot, "updates", "index.html")), "updates route is missing");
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

assertContains("index.html", ["extortion.wiki", "site-identity__logo", "src=\"/assets/branding/extortion-wiki-logo.png\"", "alt=\"extortion.wiki logo\"", "global-header", "site-sidebar", "page-header--home", "archive-collections-title", "Ransomware notes", "overview-table", "recent-records", "actor-category-index", "Archive updates"]);
assertContains(join("records", "index.html"), ["record-index-filter", "record-index-actor", "complete-record-index", "directory-sort-links"]);
assertContains(join("actors", "index.html"), ["index-navigation", "actor-directory-filter", "actor-directory-table", "Dataset coverage"]);
assertContains(join("actors", "akira", "index.html"), ["actor-pagination", "actor-ransomware-notes-title", "Browse Akira notes", "actor-message-query-akira", "actor-record-from", "actor-record-table", "metadata-panel"]);
assertContains(join("negotiations", "lockbit3-0", "royalmailgroup-com", "index.html"), ["page-metadata-rail", "transcript-document", "record-metadata-table", "archived-message", "transcript-message-victim", "data-copy-citation", "data-print-transcript", "Open source JSON"]);
assertContains(join("search", "index.html"), ["search-interface", "corpus-filter", "actor-filter", "year-filter", "family-filter", "format-filter", "archive-search-results"]);
assertContains(join("notes", "index.html"), ["notes-search-title", "notes-overview-title", "family-index-title", "recent-notes-title", "notes-family-table", "ThreatLabz/ransomware_notes"]);
assertContains(join("notes", "search", "index.html"), ["data-fixed-corpus=\"ransomware-note\"", "family-filter", "format-filter", "archive-search-results"]);
assertContains(join("notes", "akira", "index.html"), ["family-notes-title", "family-negotiations-title", "family-provenance", "akira_readme.txt"]);
assertContains(join("notes", "akira", "akira-readme-txt", "index.html"), ["note-source-viewer", "note-akira-akira-readme-txt", "data-pagefind-filter=\"corpus\"", "ransomware-note", "Related negotiation records", "Stable internal citation"]);
assertContains(join("methodology", "index.html"), ["article-page", "article-body", "rail-page-tools", "metadata-panel"]);
assertContains(join("about", "index.html"), ["about-page", "maintainer-gallery", "wiki-thumbnail", "pjx.webp", "82dd1dc2b5d6.webp", "you.jpg", "Archive maintainer, technically", "A person pointing at themselves"]);
assertContains(join("contact", "index.html"), ["Contact us", "Contact via Session", "data-copy-session-id", "05b56c4c050234e772b73f08f27eb2f56a3e5c74d952e23e6b8e2fdebf9102d30a", "Only official contact channel", "/scripts/contact.js"]);
assertContains(join("updates", "index.html"), ["Updates and changelog", "changelog-policy", "update-log", "changelog-entry", "data/site-updates.json", "Public changelog introduced", "Ransomware notes added as a first-class archive"]);
const updatesHtml = readFileSync(join(distRoot, "updates", "index.html"), "utf8");
const renderedUpdateEntries = (updatesHtml.match(/class="changelog-entry"/g) ?? []).length;
assert(renderedUpdateEntries === siteUpdates.entries.length, "updates route does not render every manifest entry");
for (const entry of siteUpdates.entries) {
  assert(updatesHtml.includes(`id="${entry.id}"`), "updates route is missing entry anchor " + entry.id);
}

assertContains(join("attribution", "index.html"), ["threatlabz-source-record", "ThreatLabz/ransomware_notes", notesDataset.source.commit, "threatlabz-license-notice", "Copyright (c) 2022 Zscaler ThreatLabz"]);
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
  }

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
}

assert(multiParagraphMessages > 0, "no intentional multi-paragraph transcript messages were preserved");
assert(auditedNotePages === notesDataset.statistics.notes, `expected to audit ${notesDataset.statistics.notes} ransomware-note pages, audited ${auditedNotePages}`);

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
assert(/filters\.corpus = corpus/.test(searchScript), "search client does not apply corpus filtering");
assert(/filters\.family = familyFilter\.value/.test(searchScript), "search client does not apply ransomware-note family filtering");

const headers = readFileSync(join(distRoot, "_headers"), "utf8");
for (const directive of ["Content-Security-Policy", "object-src 'none'", "frame-ancestors 'none'", "X-Content-Type-Options: nosniff", "Referrer-Policy: no-referrer"]) {
  assert(headers.includes(directive), `security header or directive missing: ${directive}`);
}

if (failures.length > 0) {
  console.error(`Build audit failed with ${failures.length} issue(s):`);
  failures.forEach((failure) => console.error("- " + failure));
  process.exit(1);
}

console.log(`Build audit passed: ${htmlFiles.length} HTML pages, ${transcriptFiles.length} negotiation transcripts, ${auditedNotePages} ransomware notes, ${notesDataset.statistics.families} note families, ${sourceLinkedTranscripts} source JSON links verified, all internal links resolved, corpus search metadata and source-safety constraints satisfied.`);
