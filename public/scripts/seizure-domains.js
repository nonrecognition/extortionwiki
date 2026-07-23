const queryInput = document.querySelector("#domain-browser-query");
const yearInput = document.querySelector("#domain-browser-year");
const tableBody = document.querySelector("#domain-browser-table tbody");
const statusOutput = document.querySelector("#domain-browser-status");
const previousButton = document.querySelector("#domain-page-previous");
const nextButton = document.querySelector("#domain-page-next");
const pageLabel = document.querySelector("#domain-page-label");
const pageSize = 100;
let entries = [];
let filtered = [];
let page = 0;

function safeInternalPath(value) {
  if (typeof value !== "string") return "/seizures/";
  try {
    const parsed = new URL(value, location.origin);
    return parsed.origin === location.origin ? parsed.pathname : "/seizures/";
  } catch {
    return "/seizures/";
  }
}

function rowNode(entry) {
  const row = document.createElement("tr");
  const domainCell = document.createElement("th");
  domainCell.scope = "row";
  const code = document.createElement("code");
  code.textContent = entry.raw;
  domainCell.append(code);

  const recordCell = document.createElement("td");
  const link = document.createElement("a");
  link.href = safeInternalPath(entry.path);
  link.textContent = entry.title;
  recordCell.append(link);

  const dateCell = document.createElement("td");
  dateCell.textContent = entry.seizureDate;
  const typeCell = document.createElement("td");
  typeCell.textContent = (entry.isOnion ? "Onion address · inert" : "Domain · inert")
    + (entry.activeUpstream ? "" : " · removed upstream");
  row.append(domainCell, recordCell, dateCell, typeCell);
  return row;
}

function render() {
  tableBody?.replaceChildren();
  const pages = Math.max(1, Math.ceil(filtered.length / pageSize));
  page = Math.min(page, pages - 1);
  const start = page * pageSize;
  const fragment = document.createDocumentFragment();
  filtered.slice(start, start + pageSize).forEach((entry) => fragment.append(rowNode(entry)));
  tableBody?.append(fragment);
  if (statusOutput) statusOutput.textContent = `${filtered.length.toLocaleString()} of ${entries.length.toLocaleString()} domain values match`;
  if (pageLabel) pageLabel.textContent = `Page ${page + 1} of ${pages}`;
  if (previousButton) previousButton.disabled = page === 0;
  if (nextButton) nextButton.disabled = page >= pages - 1;
}

function applyFilters() {
  const query = queryInput?.value.trim().toLocaleLowerCase() ?? "";
  const year = yearInput?.value ?? "";
  filtered = entries.filter((entry) => {
    const matchesQuery = !query || entry.search.includes(query);
    const matchesYear = !year || entry.seizureDate.startsWith(year);
    return matchesQuery && matchesYear;
  });
  page = 0;
  render();
}

previousButton?.addEventListener("click", () => {
  page = Math.max(0, page - 1);
  render();
});
nextButton?.addEventListener("click", () => {
  page += 1;
  render();
});
queryInput?.addEventListener("input", applyFilters);
yearInput?.addEventListener("change", applyFilters);

try {
  const response = await fetch("/assets/data/seizure-domains.json", { credentials: "same-origin" });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const data = await response.json();
  if (!Array.isArray(data.records)) throw new Error("Invalid local domain index.");
  entries = data.records.flatMap((record) => {
    if (!Array.isArray(record.domains)) return [];
    const path = safeInternalPath(record.path);
    const title = typeof record.title === "string" ? record.title : "Untitled seizure record";
    const seizureDate = typeof record.seizureDate === "string" ? record.seizureDate : "Unknown";
    return record.domains
      .filter((domain) => domain && typeof domain.raw === "string" && typeof domain.normalized === "string")
      .map((domain) => ({
        raw: domain.raw,
        normalized: domain.normalized,
        isOnion: domain.isOnion === true,
        activeUpstream: record.activeUpstream !== false,
        path,
        title,
        seizureDate,
        search: `${domain.raw} ${domain.normalized} ${title}`.toLocaleLowerCase()
      }));
  });
  filtered = entries;
  applyFilters();
} catch (error) {
  console.error("Unable to load local seizure-domain index", error);
  if (statusOutput) statusOutput.textContent = "The local domain index could not be loaded.";
}
