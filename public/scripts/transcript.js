document.querySelector("[data-copy-citation]")?.addEventListener("click", async (event) => {
  const button = event.currentTarget;
  const feedback = document.querySelector("[data-citation-feedback]");
  const citation = button.dataset.citation;
  if (!citation) return;
  try {
    await navigator.clipboard.writeText(citation);
    if (feedback) feedback.textContent = "Citation copied. Academic civilization may continue.";
  } catch {
    if (feedback) feedback.textContent = "The citation could not be copied. Select it manually, as people did in the previous geological era.";
  }
});

document.querySelector("[data-print-transcript]")?.addEventListener("click", () => window.print());
