function marginClosest(el, selector) {
  try {
    return el && el.closest ? el.closest(selector) : null;
  } catch {
    return null;
  }
}

function marginIsSecret(el) {
  if (!el) return false;
  return String(el.type || el.getAttribute?.("type") || "").toLowerCase() === "password";
}

function marginIsTextField(el) {
  if (!el || !el.tagName) return false;
  const tag = String(el.tagName).toUpperCase();
  if (tag === "TEXTAREA") return !marginIsSecret(el);
  if (tag !== "INPUT") return false;
  const type = String(el.type || el.getAttribute?.("type") || "text").toLowerCase();
  return !/^(hidden|password|file|checkbox|radio|range|color|button|submit|reset|image)$/.test(type);
}

function marginSelectionNode() {
  const sel = typeof window.getSelection === "function" ? window.getSelection() : null;
  if (!sel || !sel.anchorNode) return null;
  const node = sel.anchorNode;
  return node.nodeType === 1 ? node : node.parentElement;
}

function marginSelectionIsSecret() {
  return marginIsSecret(marginClosest(marginSelectionNode(), "input, textarea"));
}

function marginInsideChip() {
  return !!marginClosest(marginSelectionNode(), "[data-margin-chip]");
}

function marginReadSelection() {
  const doc = document;
  const active = doc.activeElement;
  let text = "";
  if (marginIsTextField(active)) {
    const start = active.selectionStart;
    const end = active.selectionEnd;
    if (typeof start === "number" && typeof end === "number" && end > start) {
      text = String(active.value || "").slice(start, end);
    }
  }
  if (!text && !marginIsSecret(active) && !marginSelectionIsSecret()) {
    const sel = typeof window.getSelection === "function" ? window.getSelection() : null;
    text = sel ? String(sel.toString()) : "";
  }
  text = String(text || "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 2000);
  if (marginInsideChip()) text = "";
  return {
    text,
    title: doc.title || "",
    url: String(location.href || ""),
    focused: typeof doc.hasFocus === "function" ? Boolean(doc.hasFocus()) : false,
  };
}

function marginPickSelection(results) {
  const rows = [];
  for (const item of results || []) {
    const row = item && item.result ? item.result : item;
    if (!row || typeof row.text !== "string" || !row.text.trim()) continue;
    rows.push(row);
  }
  if (!rows.length) return null;
  return (
    rows.find((row) => row.focused) ||
    rows.reduce((best, row) => (row.text.length > best.text.length ? row : best))
  );
}

globalThis.marginReadSelection = marginReadSelection;
globalThis.marginPickSelection = marginPickSelection;
