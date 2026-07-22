const copyButton = document.querySelector("[data-copy-session-id]");

copyButton?.addEventListener("click", async () => {
  const feedback = document.querySelector("[data-contact-copy-feedback]");
  const sessionId = copyButton.dataset.sessionId;
  if (!sessionId) return;

  try {
    await navigator.clipboard.writeText(sessionId);
    if (feedback) feedback.textContent = "Session ID copied.";
  } catch {
    if (feedback) feedback.textContent = "Could not access the clipboard. Select and copy the Session ID manually.";
  }
});
