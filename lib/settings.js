export const DEFAULT_API_BASE = "https://api.x.ai/v1";
export const DEFAULT_MODEL = "grok-4.5";

export function parseApiBase(value) {
  const raw = String(value || "").trim() || DEFAULT_API_BASE;
  let url;
  try {
    url = new URL(raw);
  } catch {
    return { error: "That API address is not a URL." };
  }
  if (url.protocol !== "https:") return { error: "The API address has to start with https." };
  if (url.username || url.password) return { error: "Put the key in the key field, not in the address." };
  const baseUrl = `${url.origin}${url.pathname}`.replace(/\/$/, "");
  return { baseUrl, origin: url.origin };
}
