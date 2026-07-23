function comparable(row, key) {
  const value = row.dataset[key] ?? "";
  if (["date", "messages", "conversations", "first", "last", "notes", "related", "supported", "skipped", "domains"].includes(key)) return Number(value);
  return value;
}

function sortTable(table, key) {
  const body = table.tBodies[0];
  if (!body) return;

  const sameKey = table.dataset.activeSort === key;
  const direction = sameKey && table.dataset.sortDirection === "ascending"
    ? "descending"
    : "ascending";

  table.dataset.activeSort = key;
  table.dataset.sortDirection = direction;
  table.querySelectorAll("thead th[aria-sort]").forEach((cell) => cell.setAttribute("aria-sort", "none"));
  const headerButton = [...table.querySelectorAll("thead [data-sort-key]")]
    .find((button) => button.dataset.sortKey === key);
  headerButton?.closest("th")?.setAttribute("aria-sort", direction);

  const rows = [...body.querySelectorAll("[data-table-row]")];
  rows.sort((left, right) => {
    const a = comparable(left, key);
    const b = comparable(right, key);
    const order = typeof a === "number" && typeof b === "number"
      ? a - b
      : String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: "base" });
    return direction === "ascending" ? order : -order;
  });
  rows.forEach((row) => body.append(row));
}

function initializeSort(table) {
  table.querySelectorAll("thead [data-sort-key]").forEach((button) => {
    button.addEventListener("click", () => {
      const key = button.dataset.sortKey;
      if (key) sortTable(table, key);
    });
  });
}

function initializeExternalSort(button) {
  const tableId = button.dataset.sortTable;
  const key = button.dataset.sortKey;
  if (!tableId || !key) return;
  const table = document.getElementById(tableId);
  if (!table) return;
  button.addEventListener("click", () => sortTable(table, key));
}

function initializeFilters(controller) {
  const tableId = controller.dataset.tableController;
  if (!tableId) return;
  const table = document.getElementById(tableId);
  if (!table) return;
  const rows = [...table.querySelectorAll("[data-table-row]")];
  const textInput = controller.querySelector("[data-filter-text]");
  const actorInput = controller.querySelector("[data-filter-actor]");
  const yearInput = controller.querySelector("[data-filter-year]");
  const categoryInput = controller.querySelector("[data-filter-category]");
  const mimeInput = controller.querySelector("[data-filter-mime]");
  const statusInput = controller.querySelector("[data-filter-status]");
  const agencyInput = controller.querySelector("[data-filter-agency]");
  const fromInput = controller.querySelector("[data-filter-from]");
  const toInput = controller.querySelector("[data-filter-to]");
  const summary = controller.querySelector("[data-filter-summary]");
  const emptyState = controller.dataset.emptyState
    ? document.getElementById(controller.dataset.emptyState)
    : null;

  const apply = () => {
    const query = textInput?.value.trim().toLocaleLowerCase() ?? "";
    const actor = actorInput?.value.toLocaleLowerCase() ?? "";
    const selectedYear = yearInput?.value ?? "";
    const category = categoryInput?.value.toLocaleLowerCase() ?? "";
    const mime = mimeInput?.value.toLocaleLowerCase() ?? "";
    const status = statusInput?.value.toLocaleLowerCase() ?? "";
    const agency = agencyInput?.value.toLocaleLowerCase() ?? "";
    const from = fromInput?.value ? Number(fromInput.value) : null;
    const to = toInput?.value ? Number(toInput.value) : null;
    let visible = 0;

    rows.forEach((row) => {
      const year = Number(row.dataset.year);
      const matchesText = !query || (row.dataset.search ?? "").includes(query);
      const matchesActor = !actor || row.dataset.actor === actor;
      const matchesYear = !selectedYear || row.dataset.year === selectedYear;
      const matchesCategory = !category || row.dataset.category === category;
      const matchesMime = !mime || row.dataset.mime === mime;
      const matchesStatus = !status || row.dataset.status === status;
      const matchesAgency = !agency || (row.dataset.agency ?? "").split("|").includes(agency);
      const matchesFrom = from === null || (!Number.isNaN(year) && year >= from);
      const matchesTo = to === null || (!Number.isNaN(year) && year <= to);
      const matches = matchesText && matchesActor && matchesYear && matchesCategory && matchesMime && matchesStatus && matchesAgency && matchesFrom && matchesTo;
      row.hidden = !matches;
      if (matches) visible += 1;
    });

    if (summary) summary.textContent = visible + " of " + rows.length + " entries shown";
    if (emptyState) emptyState.hidden = visible !== 0;
  };

  controller.querySelectorAll("input, select").forEach((control) => {
    control.addEventListener(control.tagName === "SELECT" ? "change" : "input", apply);
  });
  apply();
}

document.querySelectorAll("[data-sortable-table]").forEach(initializeSort);
document.querySelectorAll("[data-sort-table]").forEach(initializeExternalSort);
document.querySelectorAll("[data-table-controller]").forEach(initializeFilters);
