(() => {
  if (window.__marginChip) return;
  window.__marginChip = true;

  const host = document.createElement("div");
  host.setAttribute("data-margin-chip", "");
  const shadow = host.attachShadow({ mode: "open" });
  shadow.innerHTML = `
    <style>
      :host {
        all: initial;
        position: fixed;
        z-index: 2147483646;
        left: 0;
        top: 0;
        display: none;
        width: max-content;
        height: max-content;
        pointer-events: none;
      }
      button {
        all: unset;
        pointer-events: auto;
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
        touch-action: manipulation;
      }
      button:focus-visible {
        outline: 2px solid #f6f1e8;
        outline-offset: 2px;
        box-shadow: 0 0 0 4px #1a1612;
      }
      i { width: 2px; height: 14px; background: #c4843c; display: block; }
      @media (pointer: coarse) {
        button { height: 44px; }
      }
    </style>
    <button type="button">
      <i aria-hidden="true"></i>
      <span>Margin</span>
    </button>
  `;
  const button = shadow.querySelector("button");
  (document.documentElement || document.body).appendChild(host);

  let enabled = true;
  let pending = "";
  let shortcut = "Alt+Shift+M";
  let timer = 0;

  function labelShortcut() {
    button.title = `Look up in Margin (${shortcut})`;
    button.setAttribute("aria-label", "Look up selection in Margin");
    button.setAttribute("aria-keyshortcuts", shortcut);
  }

  function applySettings(value) {
    enabled = !value || value.showChip !== false;
    if (!enabled) host.style.display = "none";
  }

  try {
    chrome.storage.local.get("marginSettings", (data) => {
      if (chrome.runtime.lastError) return;
      applySettings(data.marginSettings);
    });
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === "local" && changes.marginSettings) applySettings(changes.marginSettings.newValue);
    });
    chrome.commands.getAll((cmds) => {
      const found = (cmds || []).find((command) => command.name === "lookup-selection");
      if (found?.shortcut) {
        shortcut = found.shortcut;
        labelShortcut();
      }
    });
  } catch {
    // The page outlived an extension update.
  }

  function hide() {
    clearTimeout(timer);
    host.style.display = "none";
    pending = "";
  }

  function read() {
    if (typeof marginReadSelection !== "function") return { text: "" };
    return marginReadSelection();
  }

  function place() {
    if (!enabled) return hide();
    const text = read().text || "";
    if (text.length < 2) return hide();
    let rect = null;
    const sel = window.getSelection && window.getSelection();
    if (sel && !sel.isCollapsed && sel.rangeCount) {
      const range = sel.getRangeAt(0);
      const rects = range.getClientRects();
      rect = rects.length ? rects[rects.length - 1] : range.getBoundingClientRect();
    }
    const active = document.activeElement;
    if (
      (!rect || (!rect.width && !rect.height)) &&
      active &&
      active.getBoundingClientRect &&
      /^(INPUT|TEXTAREA)$/.test(active.tagName || "")
    ) {
      rect = active.getBoundingClientRect();
    }
    if (!rect || (!rect.width && !rect.height)) return hide();
    pending = text;
    host.style.display = "block";
    const margin = 8;
    const width = host.offsetWidth || 120;
    const height = host.offsetHeight || 44;
    let x = rect.right + margin;
    let y = rect.bottom + margin;
    if (x + width > window.innerWidth - margin) x = rect.left - width - margin;
    if (x < margin) x = Math.max(margin, window.innerWidth - width - margin);
    if (y + height > window.innerHeight - margin) y = rect.top - height - margin;
    if (y < margin) y = margin;
    host.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
  }

  function schedule() {
    clearTimeout(timer);
    timer = setTimeout(place, 30);
  }

  button.addEventListener("pointerdown", (event) => {
    event.preventDefault();
    event.stopPropagation();
  });
  button.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    const text = pending || read().text;
    if (!text) return;
    chrome.runtime.sendMessage({
      type: "lookup",
      text,
      title: document.title,
      url: location.href,
    }).catch(() => {});
    hide();
  });

  document.addEventListener("pointerup", schedule);
  document.addEventListener("keyup", (event) => {
    if (event.key === "Escape") hide();
    else schedule();
  });
  document.addEventListener("selectionchange", () => {
    const sel = window.getSelection && window.getSelection();
    const active = document.activeElement;
    const fieldSelected =
      active &&
      typeof active.selectionStart === "number" &&
      typeof active.selectionEnd === "number" &&
      active.selectionEnd > active.selectionStart;
    if ((!sel || sel.isCollapsed) && !fieldSelected) hide();
  });
  document.addEventListener("scroll", hide, true);
  window.addEventListener("resize", hide);
  window.addEventListener("blur", hide);
  labelShortcut();
})();
