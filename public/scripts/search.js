const form = document.querySelector("#archive-search");
const queryInput = document.querySelector("#search-query");
const corpusFilter = document.querySelector("#corpus-filter");
const actorFilter = document.querySelector("#actor-filter");
const yearFilter = document.querySelector("#year-filter");
const familyFilter = document.querySelector("#family-filter");
const formatFilter = document.querySelector("#format-filter");
const seizureYearFilter = document.querySelector("#seizure-year-filter");
const seizureMediaFilter = document.querySelector("#seizure-media-filter");
const seizureCategoryFilter = document.querySelector("#seizure-category-filter");
const seizureAgencyFilter = document.querySelector("#seizure-agency-filter");
const seizureStatusFilter = document.querySelector("#seizure-status-filter");
const statusElement = document.querySelector("#search-status");
const activeFilters = document.querySelector("#active-filters");
const results = document.querySelector("#search-results");
const submit = form?.querySelector("button[type='submit']");
const fixedCorpus = form?.dataset.fixedCorpus ?? "";

let pagefind;

function setStatus(message) {
  if (statusElement) statusElement.textContent = message;
}

function clearResults() {
  results?.replaceChildren();
}

function decodeNumericEntity(entity, code, radix) {
  const value = Number.parseInt(code, radix);
  if (!Number.isFinite(value) || value < 0 || value > 0x10ffff || (value >= 0xd800 && value <= 0xdfff)) {
    return entity;
  }
  return String.fromCodePoint(value);
}

function decodeEntities(value) {
  const named = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", "#39": "'" };
  return value.replace(/&(#x[0-9a-f]+|#[0-9]+|amp|lt|gt|quot|apos|#39);/gi, (entity, code) => {
    const lower = code.toLocaleLowerCase();
    if (lower.startsWith("#x")) return decodeNumericEntity(entity, lower.slice(2), 16);
    if (lower.startsWith("#")) return decodeNumericEntity(entity, lower.slice(1), 10);
    return named[lower] ?? entity;
  });
}

function appendSafeExcerpt(container, excerpt) {
  const tokens = excerpt.split(/(<mark\b[^>]*>|<\/mark>)/gi);
  let highlighting = false;
  tokens.forEach((token) => {
    if (/^<mark\b[^>]*>$/i.test(token)) {
      highlighting = true;
      return;
    }
    if (/^<\/mark>$/i.test(token)) {
      highlighting = false;
      return;
    }
    const value = decodeEntities(token);
    if (!value) return;
    if (highlighting) {
      const mark = document.createElement("mark");
      mark.textContent = value;
      container.append(mark);
    } else {
      container.append(document.createTextNode(value));
    }
  });
}

function internalResultUrl(value) {
  if (typeof value !== "string") return "/";
  try {
    const parsed = new URL(value, location.origin);
    if (parsed.origin !== location.origin) return "/";
    return parsed.pathname + parsed.search + parsed.hash;
  } catch {
    return "/";
  }
}

function inferredType(data, safeUrl) {
  if (typeof data.meta?.type === "string") return data.meta.type;
  if (safeUrl.startsWith("/negotiations/")) return "Negotiation";
  if (/^\/notes\/[^/]+\/[^/]+\/$/.test(safeUrl)) return "Ransomware note";
  if (/^\/seizures\/[a-f0-9]{32}\/$/.test(safeUrl)) return "Seizure banner";
  if (safeUrl.startsWith("/actors/")) return "Threat actor";
  return "Research page";
}

function metadataParts(data, type) {
  const meta = data.meta ?? {};
  if (type === "Negotiation") {
    return [
      "Threat actor: " + (typeof meta.actor === "string" ? meta.actor : "Unclassified"),
      "Indexed date: " + (
        typeof meta.date === "string"
          ? meta.date
          : typeof meta.year === "string"
            ? meta.year
            : "Not recorded"
      ),
      "Record ID: " + (typeof meta.record === "string" ? meta.record : "Not recorded")
    ];
  }
  if (type === "Ransomware note") {
    return [
      "Family: " + (typeof meta.family === "string" ? meta.family : "Unclassified"),
      "File: " + (typeof meta.filename === "string" ? meta.filename : "Not recorded"),
      "Format: " + (typeof meta.format === "string" ? meta.format : "Not recorded"),
      "Archive ID: " + (typeof meta["archive-id"] === "string" ? meta["archive-id"] : "Not recorded")
    ];
  }
  if (type === "Seizure banner") {
    return [
      "Date: " + (typeof meta.date === "string" ? meta.date : "Not recorded"),
      "Domains: " + (typeof meta.domains === "string" ? meta.domains : "Not recorded"),
      "Media: " + (typeof meta.format === "string" ? meta.format : "Not recorded"),
      "Category: " + (typeof meta.category === "string" ? meta.category : "unclassified"),
      "Archive ID: " + (typeof meta["archive-id"] === "string" ? meta["archive-id"] : "Not recorded")
    ];
  }
  if (type === "Threat actor" && typeof meta.actor === "string") {
    return ["Threat actor: " + meta.actor];
  }
  return [];
}

function resultNode(data, index) {
  const article = document.createElement("article");
  article.className = "search-result";
  article.setAttribute("aria-posinset", String(index + 1));

  const safeUrl = internalResultUrl(data.url);
  const type = inferredType(data, safeUrl);
  const typeLabel = document.createElement("p");
  typeLabel.className = "search-result-type";
  typeLabel.textContent = type;

  const path = document.createElement("p");
  path.className = "search-result-path mono";
  path.textContent = safeUrl;

  const heading = document.createElement("h3");
  heading.className = "search-result-title";
  const link = document.createElement("a");
  link.href = safeUrl;
  link.textContent = typeof data.meta?.title === "string" ? data.meta.title : type;
  heading.append(link);

  const metadata = document.createElement("p");
  metadata.className = "search-result-meta";
  const parts = metadataParts(data, type);
  metadata.textContent = parts.length > 0 ? parts.join(" · ") : "Document type: " + type;

  const excerpt = document.createElement("p");
  excerpt.className = "search-result-excerpt";
  appendSafeExcerpt(excerpt, typeof data.excerpt === "string" ? data.excerpt : "Matching archive document.");

  article.append(typeLabel, heading, path, metadata, excerpt);
  return article;
}

function selectedLabel(select) {
  if (!select?.value) return "";
  return select.selectedOptions[0]?.textContent?.trim() ?? select.value;
}

function renderActiveFilters() {
  if (!activeFilters) return;
  activeFilters.replaceChildren();
  const values = [];
  const corpus = fixedCorpus || corpusFilter?.value || "";
  if (corpus) {
    const fixedLabel = fixedCorpus === "ransomware-note"
      ? "Ransomware notes"
      : fixedCorpus === "seizure-banner"
        ? "Website seizure banners"
        : "";
    values.push("Corpus: " + (fixedLabel || selectedLabel(corpusFilter)));
  }
  if (actorFilter?.value) values.push("Threat actor: " + actorFilter.value);
  if (yearFilter?.value) values.push("Record year: " + yearFilter.value);
  if (familyFilter?.value) values.push("Note family: " + familyFilter.value);
  if (formatFilter?.value) values.push("Note format: " + formatFilter.value);
  if (seizureYearFilter?.value) values.push("Seizure year: " + seizureYearFilter.value);
  if (seizureMediaFilter?.value) values.push("Media type: " + seizureMediaFilter.value);
  if (seizureCategoryFilter?.value) values.push("Category: " + seizureCategoryFilter.value);
  if (seizureAgencyFilter?.value) values.push("Official publisher: " + seizureAgencyFilter.value);
  if (seizureStatusFilter?.value) values.push("Archive status: " + seizureStatusFilter.value);
  if (values.length === 0) return;
  const label = document.createElement("span");
  label.textContent = "Active filters: ";
  activeFilters.append(label);
  values.forEach((value, index) => {
    const item = document.createElement("span");
    item.className = "active-filter";
    item.textContent = value;
    activeFilters.append(item);
    if (index < values.length - 1) activeFilters.append(document.createTextNode(" "));
  });
}

function hasSelectedFilter() {
  return Boolean(
    fixedCorpus ||
    corpusFilter?.value ||
    actorFilter?.value ||
    yearFilter?.value ||
    familyFilter?.value ||
    formatFilter?.value ||
    seizureYearFilter?.value ||
    seizureMediaFilter?.value ||
    seizureCategoryFilter?.value ||
    seizureAgencyFilter?.value ||
    seizureStatusFilter?.value
  );
}

function renderEmpty() {
  clearResults();
  const empty = document.createElement("div");
  empty.className = "archive-empty";
  const heading = document.createElement("h3");
  heading.textContent = "No matching documents";
  const message = document.createElement("p");
  message.textContent = hasSelectedFilter()
    ? "No indexed documents match the current query and filters."
    : "No matching archive documents were found. Check the spelling or try a broader term.";
  empty.append(heading, message);
  results?.append(empty);
}

async function loadPagefind() {
  if (pagefind) return pagefind;
  try {
    pagefind = await import("/pagefind/pagefind.js");
    await pagefind.init();
    setStatus("Local index ready. Enter one or more search terms.");
    return pagefind;
  } catch (error) {
    console.error("Pagefind failed to initialize", error);
    setStatus("The local archive index failed to initialize.");
    return null;
  }
}

function currentFilters() {
  const filters = {};
  const corpus = fixedCorpus || corpusFilter?.value || "";
  if (corpus) filters.corpus = corpus;
  if (actorFilter?.value) filters.actor = actorFilter.value;
  if (yearFilter?.value) filters.year = yearFilter.value;
  if (familyFilter?.value) filters.family = familyFilter.value;
  if (formatFilter?.value) filters.format = formatFilter.value;
  if (seizureYearFilter?.value) filters.year = seizureYearFilter.value;
  if (seizureMediaFilter?.value) filters.format = seizureMediaFilter.value;
  if (seizureCategoryFilter?.value) filters.category = seizureCategoryFilter.value;
  if (seizureAgencyFilter?.value) filters.agency = seizureAgencyFilter.value;
  if (seizureStatusFilter?.value) filters["archive-status"] = seizureStatusFilter.value;
  return filters;
}

function updateLocation(query) {
  const params = new URLSearchParams();
  params.set("q", query);
  const corpus = fixedCorpus || corpusFilter?.value || "";
  if (corpus) params.set("corpus", corpus);
  if (actorFilter?.value) params.set("actor", actorFilter.value);
  if (yearFilter?.value) params.set("year", yearFilter.value);
  if (familyFilter?.value) params.set("family", familyFilter.value);
  if (formatFilter?.value) params.set("format", formatFilter.value);
  if (seizureYearFilter?.value) params.set("year", seizureYearFilter.value);
  if (seizureMediaFilter?.value) params.set("media", seizureMediaFilter.value);
  if (seizureCategoryFilter?.value) params.set("category", seizureCategoryFilter.value);
  if (seizureAgencyFilter?.value) params.set("agency", seizureAgencyFilter.value);
  if (seizureStatusFilter?.value) params.set("status", seizureStatusFilter.value);
  history.replaceState(null, "", location.pathname + "?" + params.toString());
}

async function runSearch() {
  const query = queryInput?.value.trim() ?? "";
  renderActiveFilters();
  if (!query) {
    clearResults();
    setStatus("Enter one or more search terms.");
    queryInput?.focus();
    return;
  }

  const search = await loadPagefind();
  if (!search) return;
  if (submit) submit.disabled = true;
  setStatus("Searching the local index…");

  try {
    const response = await search.search(query, { filters: currentFilters() });
    const selected = response.results.slice(0, 100);
    const documents = await Promise.all(selected.map((result) => result.data()));
    if (documents.length === 0) {
      renderEmpty();
    } else {
      clearResults();
      const fragment = document.createDocumentFragment();
      documents.forEach((document, index) => fragment.append(resultNode(document, index)));
      results?.append(fragment);
    }

    const total = response.results.length;
    const qualifier = total > selected.length ? " First " + selected.length + " shown." : "";
    setStatus(total + " " + (total === 1 ? "document" : "documents") + " found." + qualifier);
    updateLocation(query);
  } catch (error) {
    console.error("Pagefind search failed", error);
    setStatus("The local archive search failed.");
  } finally {
    if (submit) submit.disabled = false;
  }
}

form?.addEventListener("submit", (event) => {
  event.preventDefault();
  void runSearch();
});

const filterControls = [
  corpusFilter,
  actorFilter,
  yearFilter,
  familyFilter,
  formatFilter,
  seizureYearFilter,
  seizureMediaFilter,
  seizureCategoryFilter,
  seizureAgencyFilter,
  seizureStatusFilter
];
filterControls.forEach((filter) => {
  filter?.addEventListener("change", () => {
    renderActiveFilters();
    if (queryInput?.value.trim()) void runSearch();
  });
});

const initial = new URLSearchParams(location.search);
if (queryInput && initial.get("q")) queryInput.value = initial.get("q");
if (corpusFilter && initial.get("corpus")) corpusFilter.value = initial.get("corpus");
if (actorFilter && initial.get("actor")) actorFilter.value = initial.get("actor");
if (yearFilter && initial.get("year")) yearFilter.value = initial.get("year");
if (familyFilter && initial.get("family")) familyFilter.value = initial.get("family");
if (formatFilter && initial.get("format")) formatFilter.value = initial.get("format");
if (seizureYearFilter && initial.get("year")) seizureYearFilter.value = initial.get("year");
if (seizureMediaFilter && initial.get("media")) seizureMediaFilter.value = initial.get("media");
if (seizureCategoryFilter && initial.get("category")) seizureCategoryFilter.value = initial.get("category");
if (seizureAgencyFilter && initial.get("agency")) seizureAgencyFilter.value = initial.get("agency");
if (seizureStatusFilter && initial.get("status")) seizureStatusFilter.value = initial.get("status");
renderActiveFilters();

void loadPagefind().then(() => {
  if (queryInput?.value) void runSearch();
});
