const form = document.querySelector("[data-lineage-filters]");
const table = document.querySelector("[data-lineage-table]");

if (form instanceof HTMLFormElement && table instanceof HTMLTableElement) {
  const type = form.querySelector("[data-lineage-type]");
  const confidence = form.querySelector("[data-lineage-confidence]");
  const status = form.querySelector("[data-lineage-status]");
  const empty = document.getElementById("lineage-filter-empty");
  const rows = [...table.querySelectorAll("[data-lineage-row]")];

  const apply = () => {
    const selectedType = type instanceof HTMLSelectElement ? type.value : "";
    const selectedConfidence = confidence instanceof HTMLSelectElement ? confidence.value : "";
    let visible = 0;

    for (const row of rows) {
      const matchesType = !selectedType || row.getAttribute("data-relationship-type") === selectedType;
      const matchesConfidence = !selectedConfidence || row.getAttribute("data-confidence") === selectedConfidence;
      const show = matchesType && matchesConfidence;
      row.hidden = !show;
      if (show) visible += 1;
    }

    if (status) status.textContent = `${visible} ${visible === 1 ? "relationship" : "relationships"} shown`;
    if (empty) empty.hidden = visible !== 0;
    table.hidden = visible === 0;
  };

  form.addEventListener("change", apply);
  form.addEventListener("reset", () => requestAnimationFrame(apply));
  apply();
}
