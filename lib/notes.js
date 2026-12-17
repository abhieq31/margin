import { safeHttpUrl } from "./lookup.js";

export function normalizeHistory(items) {
  if (!Array.isArray(items)) return [];
  const out = [];
  for (const item of items) {
    if (typeof item === "string") {
      const text = item.replace(/\s+/g, " ").trim();
      if (text) out.push({ text, page: { title: "", url: "" } });
      continue;
    }
    if (!item || typeof item.text !== "string") continue;
    const text = item.text.replace(/\s+/g, " ").trim();
    if (!text) continue;
    const page = item.page || {};
    out.push({
      text,
      page: {
        title: typeof page.title === "string" ? page.title : "",
        url: typeof page.url === "string" ? page.url : "",
      },
    });
  }
  return out.slice(0, 12);
}

export function notesToMarkdown(notes) {
  return (notes || [])
    .map((note) => {
      const quote = String(note.text || "")
        .replace(/\s+/g, " ")
        .trim();
      const title = String(note.title || "Untitled")
        .replace(/[\r\n]+/g, " ")
        .trim() || "Untitled";
      const url = safeHttpUrl(note.url);
      return `> ${quote}\n\n— ${title}${url ? `\n${url}` : ""}\n`;
    })
    .join("\n");
}
