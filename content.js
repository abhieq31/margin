(() => {
  if (window.__marginChip) return;
  window.__marginChip = true;

  const host = document.createElement("div");
  host.setAttribute("data-margin-chip", "");
  const shadow = host.attachShadow({ mode: "open" });
  shadow.innerHTML = `
    <style>
      :host { all: initial; position: fixed; z-index: 2147483646; left: 0; top: 0; display: none; }
      button {
        all: unset;
        cursor: pointer;
        display: inline-flex;
        align-items: center;
        gap: 8px;
        box-sizing: border-box;
        height: 36px;
        padding: 0 12px 0 10px;
        background: #1a1612;
        color: #f6f1e8;
        font: 500 13px/1 "Avenir Next", "Segoe UI", system-ui, sans-serif;
        border-radius: 999px;
        box-shadow: 0 8px 24px rgba(26, 22, 18, 0.28);
      }
      button:focus-visible { outline: 2px solid #c4843c; outline-offset: 2px; }
      i { width: 2px; height: 14px; background: #c4843c; display: block; }
    </style>
    <button type="button" title="Look up in Margin">
      <i></i>
      <span>Margin</span>
    </button>
  `;
  const button = shadow.querySelector("button");
  document.documentElement.appendChild(host);

  let enabled = true;
  let pending = "";
  let shortcut = "Alt+Shift+M";

  function applySettings(value) {
    enabled = !value || value.showChip !== false;
    if (!enabled) host.style.display = "none";
  }

  chrome.storage.local.get("marginSettings", (data) => applySettings(data.marginSettings));
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && changes.marginSettings) applySettings(changes.marginSettings.newValue);
  });
  chrome.commands.getAll((cmds) => {
    const found = cmds.find((c) => c.name === "lookup-selection");
    if (found?.shortcut) {
      shortcut = found.shortcut;
      button.title = `Look up in Margin (${found.shortcut})`;
    }
  });

  function hide() {
    host.style.display = "none";
    pending = "";
  }

  function selectionText() {
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || !sel.rangeCount) return "";
    const text = sel.toString().replace(/\s+/g, " ").trim();
    if (text.length < 2) return "";
    const node = sel.anchorNode;
    const el = node && (node.nodeType === 1 ? node : node.parentElement);
    if (!el || el.closest("[data-margin-chip], input, textarea")) return "";
    if (el.closest("[type='password']")) return "";
    return text.slice(0, 2000);
  }

  function place() {
    if (!enabled) return hide();
    const text = selectionText();
    if (!text) return hide();
    const sel = window.getSelection();
    const rects = sel.getRangeAt(0).getClientRects();
    const rect = rects.length ? rects[rects.length - 1] : sel.getRangeAt(0).getBoundingClientRect();
    if (!rect || (!rect.width && !rect.height)) return hide();
    pending = text;
    const margin = 8;
    const width = 108;
    let x = rect.right + margin;
    let y = rect.bottom + margin;
    if (x + width > window.innerWidth - margin) x = window.innerWidth - width - margin;
    if (y + 40 > window.innerHeight - margin) y = rect.top - 40 - margin;
    host.style.display = "block";
    host.style.transform = `translate(${Math.max(margin, x)}px, ${Math.max(margin, y)}px)`;
  }

  button.addEventListener("mousedown", (event) => {
    event.preventDefault();
    event.stopPropagation();
  });
  button.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    const text = pending || selectionText();
    if (!text) return;
    chrome.runtime.sendMessage({
      type: "lookup",
      text,
      title: document.title,
      url: location.href,
    });
    hide();
  });

  document.addEventListener("mouseup", () => setTimeout(place, 10));
  document.addEventListener("keyup", (event) => {
    if (event.key === "Shift" || event.key.startsWith("Arrow") || event.key === "Escape") {
      if (event.key === "Escape") hide();
      else setTimeout(place, 10);
    }
  });
  document.addEventListener("selectionchange", () => {
    if (!window.getSelection() || window.getSelection().isCollapsed) hide();
  });
  document.addEventListener("scroll", hide, true);
  window.addEventListener("resize", hide);
  window.addEventListener("blur", hide);

  button.title = `Look up in Margin (${shortcut})`;
})();
