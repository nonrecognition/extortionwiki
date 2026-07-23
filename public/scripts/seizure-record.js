const button = document.querySelector("[data-load-domains]");
const list = document.querySelector("[data-domain-list]");

function safeInternalEndpoint(value) {
  if (typeof value !== "string") return null;
  try {
    const parsed = new URL(value, location.origin);
    if (parsed.origin !== location.origin || !/^\/seizures\/[a-f0-9]{32}\/domains\.json$/u.test(parsed.pathname)) {
      return null;
    }
    return parsed.pathname;
  } catch {
    return null;
  }
}

function appendDomain(domain) {
  if (!list || !domain || typeof domain.raw !== "string" || typeof domain.normalized !== "string") return;
  const item = document.createElement("li");
  const raw = document.createElement("code");
  raw.textContent = domain.raw;
  item.append(raw);

  if (domain.normalized !== domain.raw) {
    const normalized = document.createElement("span");
    normalized.append(document.createTextNode("Normalized for search: "));
    const code = document.createElement("code");
    code.textContent = domain.normalized;
    normalized.append(code);
    item.append(normalized);
  }
  if (domain.isOnion === true) {
    const label = document.createElement("span");
    label.className = "record-status record-status-undated";
    label.textContent = "onion · inert";
    item.append(label);
  }
  list.append(item);
}

button?.addEventListener("click", async () => {
  const endpoint = safeInternalEndpoint(button.dataset.domainEndpoint);
  const offset = Number(button.dataset.domainOffset ?? 0);
  if (!endpoint || !Number.isSafeInteger(offset) || offset < 0) return;
  button.disabled = true;
  button.textContent = "Loading local domain list…";
  try {
    const response = await fetch(endpoint, { credentials: "same-origin" });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.json();
    if (!Array.isArray(data.domains)) throw new Error("Invalid domain export.");
    data.domains.slice(offset).forEach(appendDomain);
    button.remove();
  } catch (error) {
    console.error("Unable to load local domain list", error);
    button.disabled = false;
    button.textContent = "Unable to load remaining domains; use TXT, JSON, or CSV export";
  }
});
