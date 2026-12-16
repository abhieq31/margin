import { LANG, domainOf, gather, planLookup, scriptOf, translate, safeHttpUrl } from "./lib/lookup.js";
import { normalizeHistory, notesToMarkdown } from "./lib/notes.js";
import { DEFAULT_MODEL, parseApiBase } from "./lib/settings.js";

const app = document.querySelector("#app");
const state = {
  text: "",
  page: { title: "", url: "" },
  tab: "all",
  loading: false,
  pending: { dictionary: false, wiki: false, web: false, translation: false },
  result: null,
  error: "",
  saved: [],
  history: [],
  showSaved: false,
  quoteOpen: false,
  lang: "en",
  manual: null,
  trLoading: false,
  trError: "",
  explain: null,
  explainError: "",
  explainLoading: false,
  explainConfig: null,
  shortcut: "Alt+Shift+M",
};

const cache = new Map();
const CACHE_MS = 10 * 60 * 1000;
let activeTs = 0;
let generation = 0;
let lookupAbort = null;
let trAbort = null;
let trToken = 0;
let explainAbort = null;
let explainToken = 0;
let pronunciation = null;

function hasExtensionApis() {
  return typeof chrome !== "undefined" && !!chrome.storage?.local && !!chrome.storage?.session;
}

function el(tag, attrs, ...kids) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs || {})) {
    if (value == null || value === false) continue;
    if (key === "class") node.className = value;
    else if (key.startsWith("on") && typeof value === "function") {
      node.addEventListener(key.slice(2).toLowerCase(), value);
    } else node.setAttribute(key, String(value));
  }
  for (const kid of kids.flat()) {
    if (kid == null || kid === false) continue;
    node.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  }
  return node;
}

function announce(text) {
  const node = document.querySelector("#status");
  if (!node || !text || node.textContent === text) return;
  node.textContent = text;
}

function pendingAny() {
  return Object.values(state.pending).some(Boolean);
}

function hasResult(result) {
  return !!(
    result &&
    (result.dictionary ||
      result.wiki ||
      result.wikiHits?.length ||
      result.abstract ||
      result.translation ||
      result.web?.length)
  );
}

function summary(result) {
  if (!hasResult(result)) return "Nothing useful came back.";
  const parts = [];
  if (result.dictionary) parts.push("a definition");
  if (result.wiki || result.wikiHits?.length) parts.push(result.wiki ? "a Wikipedia summary" : "Wikipedia pages");
  if (result.translation?.text) parts.push("a translation");
  if (result.web?.length) parts.push(`${result.web.length} web ${result.web.length === 1 ? "result" : "results"}`);
  if (parts.length === 1) return `Found ${parts[0]}.`;
  return `Found ${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}.`;
}

function pendingHint() {
  const labels = [];
  if (state.pending.dictionary) labels.push("the dictionary");
  if (state.pending.wiki) labels.push("Wikipedia");
  if (state.pending.web) labels.push("the web");
  if (state.pending.translation) labels.push("translation");
  if (!labels.length) return null;
  const phrase = labels.length === 1 ? labels[0] : `${labels.slice(0, -1).join(", ")} and ${labels.at(-1)}`;
  return el("p", { class: "hint" }, `Still checking ${phrase}.`);
}

// Replacing the tree on each update would drop keyboard focus. data-k puts it back.
function render(focusKey, options = {}) {
  const current = document.activeElement;
  const key =
    focusKey === undefined ? (current && app.contains(current) ? current.getAttribute("data-k") : null) : focusKey;
  const scroller = app.querySelector(".scroll");
  const top = scroller ? scroller.scrollTop : 0;
  app.replaceChildren(shell());
  const next = app.querySelector(".scroll");
  if (next && !options.resetScroll) next.scrollTop = top;
  if (!key) return;
  try {
    const node = app.querySelector(`[data-k="${CSS.escape(key)}"]`);
    if (node && typeof node.focus === "function") node.focus({ preventScroll: true });
  } catch {
    /* focus is a convenience */
  }
}

function shell() {
  return el(
    "div",
    { class: "shell" },
    el(
      "header",
      { class: "top" },
      el("div", { class: "mark" }, el("i", { "aria-hidden": "true" }), "MARGIN"),
      el(
        "button",
        {
          class: "icon-btn",
          type: "button",
          "data-k": "pins",
          "aria-pressed": state.showSaved ? "true" : "false",
          onClick: () => {
            state.showSaved = !state.showSaved;
            render("pins", { resetScroll: true });
          },
        },
        state.showSaved ? "Back" : `Pins${state.saved.length ? ` ${state.saved.length}` : ""}`,
      ),
    ),
    state.showSaved ? savedView() : lookupView(),
  );
}

function lookupView() {
  if (!state.text) {
    return el(
      "main",
      { class: "scroll" },
      el("p", { class: "empty" }, "Select a passage, then press ", el("kbd", {}, state.shortcut), "."),
      el(
        "p",
        { class: "hint" },
        "Or right-click the selection, click the toolbar icon, or use the Margin chip. The page stays where it is.",
      ),
      el(
        "p",
        { class: "privacy" },
        "Lookups go from this browser to the dictionary, Wikipedia, DuckDuckGo, and the translator. Margin has no account and no server.",
      ),
    );
  }
  return el(
    "div",
    { class: "fill" },
    quoteBlock(),
    tabList(),
    el(
      "div",
      {
        class: "scroll",
        id: "panel",
        role: "tabpanel",
        "aria-labelledby": `tab-${state.tab}`,
        "aria-busy": pendingAny() || state.loading ? "true" : "false",
      },
      ...body(),
    ),
    trail(),
  );
}

function tabList() {
  return el(
    "div",
    { class: "tabs", role: "tablist", "aria-label": "Sources" },
    ...["all", "define", "wiki", "web", "translate"].map((id) =>
      el(
        "button",
        {
          class: "tab",
          type: "button",
          id: `tab-${id}`,
          "data-k": `tab-${id}`,
          role: "tab",
          "aria-selected": state.tab === id ? "true" : "false",
          "aria-controls": "panel",
          tabindex: state.tab === id ? "0" : "-1",
          onClick: () => {
            const changed = state.tab !== id;
            state.tab = id;
            render(`tab-${id}`, { resetScroll: changed });
            if (id === "translate") loadTranslation(state.lang);
          },
        },
        { all: "All", define: "Define", wiki: "Wiki", web: "Web", translate: "Translate" }[id],
      ),
    ),
  );
}

function quoteBlock() {
  const long = state.text.length > 180;
  return el(
    "div",
    { class: "quote-wrap", tabindex: "-1", "data-k": "quote" },
    el(
      "blockquote",
      { class: state.quoteOpen ? "quote open" : "quote", lang: scriptOf(state.text) },
      state.text,
    ),
    long
      ? el(
          "button",
          {
            class: "more",
            type: "button",
            "data-k": "quote-more",
            "aria-expanded": state.quoteOpen ? "true" : "false",
            onClick: () => {
              state.quoteOpen = !state.quoteOpen;
              render("quote-more");
            },
          },
          state.quoteOpen ? "Show less" : "Show the rest",
        )
      : null,
    el(
      "p",
      { class: "meta" },
      state.page.title || "This page",
      " · ",
      el(
        "button",
        {
          class: "more",
          type: "button",
          "data-k": "pin",
          "aria-pressed": pinned() ? "true" : "false",
          onClick: togglePin,
        },
        pinned() ? "Pinned" : "Pin this",
      ),
    ),
  );
}

function samePin(note) {
  return note.text === state.text && note.url === state.page.url;
}

function pinned() {
  return state.saved.some(samePin);
}

function togglePin() {
  if (pinned()) state.saved = state.saved.filter((note) => !samePin(note));
  else {
    state.saved = [
      {
        id: globalThis.crypto?.randomUUID?.() || `pin-${Date.now()}`,
        text: state.text,
        title: state.page.title,
        url: state.page.url,
        created: Date.now(),
      },
      ...state.saved,
    ].slice(0, 200);
  }
  if (hasExtensionApis()) chrome.storage.local.set({ marginSaved: state.saved });
  render("pin");
}

function body() {
  let nodes;
  if (state.loading && !state.result) {
    nodes = [el("div", { class: "beam", "aria-hidden": "true" }, el("span")), el("p", { class: "hint" }, "Looking that up.")];
  } else if (!state.result && state.error) nodes = [el("p", { class: "empty" }, state.error)];
  else if (state.tab === "all") nodes = allTab(state.result);
  else if (state.tab === "define") nodes = defineTab(state.result, true);
  else if (state.tab === "wiki") nodes = wikiTab(state.result, true);
  else if (state.tab === "web") nodes = webTab(state.result, true);
  else nodes = translateTab();
  const hint = state.tab === "all" ? pendingHint() : null;
  if (hint) nodes.push(hint);
  return nodes;
}

function allTab(result) {
  const nodes = [];
  if (!result) return [el("p", { class: "hint" }, "Nothing yet.")];
  if (result.translation?.text) nodes.push(translationCard(result.translation));
  nodes.push(...defineTab(result, false));
  nodes.push(...wikiTab(result, false));
  if (!result.wiki && result.abstract) nodes.push(abstractCard(result.abstract));
  if (!hasResult(result) && !pendingAny()) {
    nodes.push(el("p", { class: "hint" }, state.error || "Nothing useful came back for that selection."));
  }
  nodes.push(...webTab(result, false).slice(0, 3));
  nodes.push(explainBlock());
  return nodes;
}

function defineTab(result, empty) {
  if (state.pending.dictionary) return [el("p", { class: "hint" }, "Checking the dictionary.")];
  const dict = result?.dictionary;
  if (!dict) {
    if (!empty) return [];
    return [
      el(
        "p",
        { class: "hint" },
        result?.skipped?.dictionary ? "The dictionary is for one English word." : "No dictionary entry for that word.",
      ),
    ];
  }
  return [
    el(
      "article",
      { class: "card", lang: "en" },
      el("h2", {}, dict.word, dict.phonetic ? el("span", { class: "phonetic" }, dict.phonetic) : null),
      ...dict.meanings.map((meaning) =>
        el(
          "div",
          {},
          el("p", { class: "pos" }, meaning.part),
          el("p", {}, meaning.definition),
          meaning.example ? el("p", { class: "example" }, meaning.example) : null,
        ),
      ),
      dict.audio
        ? el(
            "button",
            {
              class: "play",
              type: "button",
              "data-k": "play",
              onClick: () => {
                pronunciation?.pause();
                pronunciation = new Audio(dict.audio);
                pronunciation.play().catch(() => {});
              },
            },
            "Play pronunciation",
          )
        : null,
    ),
  ];
}

function wikiTab(result, empty) {
  if (state.pending.wiki) return [el("p", { class: "hint" }, "Checking Wikipedia.")];
  const nodes = [];
  if (result?.wiki) {
    nodes.push(
      el(
        "article",
        { class: "card" },
        el("h2", { lang: result.wiki.lang || "en" }, result.wiki.title),
        result.wiki.description ? el("p", { class: "hint" }, result.wiki.description) : null,
        el("p", { class: "lede", lang: result.wiki.lang || "en" }, result.wiki.extract),
        newTab(result.wiki.url, "source", "Wikipedia"),
      ),
    );
  }
  for (const hit of result?.wikiHits || []) {
    if (result?.wiki && hit.title === result.wiki.title) continue;
    const row = linkRow(hit);
    if (row) nodes.push(row);
  }
  if (!nodes.length && empty) {
    nodes.push(
      el(
        "p",
        { class: "hint" },
        result?.skipped?.wiki
          ? "Wikipedia is for a name or a short phrase."
          : "No encyclopedia page matched this closely.",
      ),
    );
  }
  return nodes;
}

function abstractCard(text) {
  return el("article", { class: "card" }, el("p", { class: "lede" }, text), el("p", { class: "source" }, "DuckDuckGo"));
}

function webTab(result, empty) {
  if (state.pending.web) return empty ? [el("p", { class: "hint" }, "Checking the web.")] : [];
  const rows = (result?.web || []).map((item) => linkRow(item)).filter(Boolean);
  if (!rows.length) return empty ? [el("p", { class: "hint" }, "No web results. The other tabs may still have it.")] : [];
  return rows;
}

function newTab(href, className, ...kids) {
  const url = safeHttpUrl(href);
  if (!url) return null;
  return el(
    "a",
    {
      class: className,
      href: url,
      target: "_blank",
      rel: "noopener noreferrer",
      "data-k": `link-${url}`,
    },
    ...kids,
    el("span", { class: "sr" }, " (opens in a new tab)"),
  );
}

function sourceLabel(item) {
  const domain = item.domain || domainOf(item.url);
  if (domain.endsWith("wikipedia.org")) return "Wikipedia";
  return domain || "Open";
}

function linkRow(item) {
  return newTab(
    item.url,
    "row",
    el("p", { class: "domain" }, sourceLabel(item)),
    el("h3", {}, item.title),
    item.snippet || item.excerpt ? el("p", { class: "snippet" }, item.snippet || item.excerpt) : null,
  );
}

function translateTab() {
  const current = state.manual || (state.result?.translation?.to === state.lang ? state.result.translation : null);
  return [
    el(
      "div",
      { class: "langs" },
      ...["en", "hi", "gu"].map((code) =>
        el(
          "button",
          {
            class: "lang",
            type: "button",
            "data-k": `lang-${code}`,
            "aria-pressed": state.lang === code ? "true" : "false",
            onClick: () => {
              state.lang = code;
              state.manual = null;
              render(`lang-${code}`);
              loadTranslation(code);
            },
          },
          LANG[code],
        ),
      ),
    ),
    state.trLoading ? el("p", { class: "hint" }, "Translating.") : null,
    !state.trLoading && state.trError ? el("p", { class: "empty", role: "status" }, state.trError) : null,
    current && !state.trError ? translationCard(current) : null,
    !state.trLoading && !state.trError && !current ? el("p", { class: "hint" }, "Pick a language.") : null,
  ];
}

function translationCard(tr) {
  return el(
    "article",
    { class: "card" },
    el(
      "p",
      { class: "pos" },
      tr.same ? "Already in this language" : `${LANG[tr.from] || tr.from} to ${LANG[tr.to] || tr.to}`,
    ),
    el("p", { class: "translation", lang: tr.to || "en" }, tr.text),
  );
}

function explainBlock() {
  if (!state.explainConfig?.apiKey) {
    return el(
      "button",
      {
        class: "ghost",
        type: "button",
        "data-k": "explain-settings",
        onClick: () => chrome.runtime.openOptionsPage(),
      },
      "Add a key in settings for a short margin note. Search works without it.",
    );
  }
  if (state.explainLoading) return el("p", { class: "hint" }, "Writing the note.");
  if (state.explainError) return el("p", { class: "hint", role: "status" }, state.explainError);
  if (state.explain) return el("p", { class: "explain" }, state.explain);
  return el(
    "button",
    { class: "ghost", type: "button", "data-k": "explain", onClick: explain },
    "Explain this in the margin",
  );
}

async function explain() {
  const cfg = state.explainConfig;
  if (!cfg?.apiKey || !state.text) return;
  const token = ++explainToken;
  explainAbort?.abort();
  explainAbort = new AbortController();
  state.explainLoading = true;
  state.explainError = "";
  render("explain");
  try {
    const parsed = parseApiBase(cfg.baseUrl || "");
    if (parsed.error) throw new Error(parsed.error);
    const res = await fetch(`${parsed.baseUrl}/chat/completions`, {
      method: "POST",
      signal: explainAbort.signal,
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${cfg.apiKey}`,
      },
      body: JSON.stringify({
        model: cfg.model || DEFAULT_MODEL,
        max_tokens: 180,
        temperature: 0.3,
        messages: [
          {
            role: "system",
            content: "You write margin notes. 3 to 5 short sentences, plain words, define jargon, no preamble, no bullet list.",
          },
          { role: "user", content: state.text.slice(0, 1200) },
        ],
      }),
    });
    if (!res.ok) throw new Error(`The model returned ${res.status}`);
    const data = await res.json();
    if (token !== explainToken) return;
    state.explain = data.choices?.[0]?.message?.content?.trim() || "No note came back.";
  } catch (error) {
    if (token !== explainToken || error?.name === "AbortError") return;
    state.explainError = error instanceof Error ? error.message : "Could not write the note.";
  } finally {
    if (token === explainToken) {
      state.explainLoading = false;
      render("explain");
    }
  }
}

async function loadTranslation(to) {
  if (!state.text) return;
  if (state.manual?.to === to && !state.trError) return;
  if (!state.manual && state.result?.translation?.to === to) {
    state.manual = state.result.translation;
    state.trError = "";
    render("tab-translate");
    return;
  }
  const token = ++trToken;
  trAbort?.abort();
  trAbort = new AbortController();
  state.lang = to;
  state.trLoading = true;
  state.trError = "";
  render("tab-translate");
  try {
    const value = await translate(state.text, to, trAbort.signal);
    if (token !== trToken) return;
    state.manual = value;
    state.trError = "";
  } catch (error) {
    if (token !== trToken || error?.name === "AbortError") return;
    state.manual = null;
    state.trError = "The translator didn't answer.";
  } finally {
    if (token === trToken) {
      state.trLoading = false;
      render("tab-translate");
    }
  }
}

function trail() {
  if (!state.history.length) {
    return el("footer", { class: "foot" }, el("p", { class: "privacy" }, "Direct from this browser. No Margin server."));
  }
  return el(
    "footer",
    { class: "foot" },
    el(
      "div",
      { class: "trail" },
      ...state.history.map((item, index) =>
        el(
          "button",
          {
            type: "button",
            "data-k": `history-${index}`,
            onClick: () => show({ text: item.text, page: item.page, ts: Date.now(), fresh: false }),
          },
          item.text,
        ),
      ),
    ),
  );
}

function savedView() {
  const kids = [
    el(
      "div",
      { class: "saved-head" },
      el("p", { class: "hint" }, "Pinned passages stay on this machine."),
      state.saved.length
        ? el("button", { class: "icon-btn", type: "button", "data-k": "export", onClick: exportNotes }, "Export")
        : null,
    ),
  ];
  if (!state.saved.length) {
    kids.push(el("p", { class: "empty" }, "Nothing pinned yet. A pin keeps the passage with the page it came from."));
  }
  state.saved.forEach((note, index) => {
    kids.push(
      el(
        "article",
        { class: "card" },
        el(
          "div",
          { class: "rowish" },
          el("p", { class: "note-title" }, note.title || "Untitled page"),
          el(
            "button",
            {
              class: "danger",
              type: "button",
              "data-k": `remove-${index}`,
              onClick: () => {
                state.saved = state.saved.filter((item) => item !== note);
                if (hasExtensionApis()) chrome.storage.local.set({ marginSaved: state.saved });
                render("pins");
              },
            },
            "Remove",
          ),
        ),
        el("p", { class: "note-text", lang: scriptOf(note.text || "") }, note.text),
        note.url ? newTab(note.url, "source", "Open page") : null,
        el(
          "button",
          {
            class: "ghost",
            type: "button",
            "data-k": `again-${index}`,
            onClick: () => {
              state.showSaved = false;
              show({ text: note.text, page: { title: note.title, url: note.url }, ts: Date.now() });
            },
          },
          "Look up again",
        ),
      ),
    );
  });
  return el("main", { class: "scroll" }, ...kids);
}

function exportNotes() {
  const url = URL.createObjectURL(new Blob([notesToMarkdown(state.saved)], { type: "text/markdown" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = "margin-notes.md";
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function rememberCache(text, result) {
  if (!hasResult(result)) return;
  cache.set(text, { at: Date.now(), result });
  while (cache.size > 20) cache.delete(cache.keys().next().value);
}

async function show(payload) {
  if (payload?.ts && payload.ts === activeTs) return;
  activeTs = payload?.ts || Date.now();
  const text = (payload?.text || "").replace(/\s+/g, " ").trim();
  // No selection on this page: keep the passage, its page, and any lookup still in flight.
  if (!text) {
    const wasSaved = state.showSaved;
    state.showSaved = false;
    if (wasSaved) render();
    announce(state.text ? "No selection on this page. Showing the last lookup." : "Select some text, then use the shortcut.");
    return;
  }

  const token = ++generation;
  lookupAbort?.abort();
  trAbort?.abort();
  explainAbort?.abort();
  state.page = payload?.page || { title: "", url: "" };
  state.quoteOpen = false;
  state.manual = null;
  state.trError = "";
  state.explain = null;
  state.explainError = "";
  state.showSaved = false;
  state.tab = "all";

  state.text = text;
  state.history = normalizeHistory([{ text, page: state.page }, ...state.history.filter((item) => item.text !== text)]);
  if (hasExtensionApis()) chrome.storage.session.set({ marginHistory: state.history }).catch(() => {});

  if (payload.fresh === false) {
    const hit = cache.get(text);
    if (hit && Date.now() - hit.at < CACHE_MS) {
      state.result = hit.result;
      state.loading = false;
      state.error = "";
      state.pending = { dictionary: false, wiki: false, web: false, translation: false };
      render("quote", { resetScroll: true });
      announce(summary(hit.result));
      return;
    }
  }

  const plan = planLookup(text);
  state.pending = {
    dictionary: plan.dictionary,
    wiki: plan.wiki,
    web: plan.web,
    translation: plan.translation,
  };
  state.loading = true;
  state.error = "";
  state.result = null;
  lookupAbort = new AbortController();
  render("quote", { resetScroll: true });
  announce("Looking that up.");

  try {
    const result = await gather(text, {
      signal: lookupAbort.signal,
      onPartial: (partial, section) => {
        if (token !== generation) return;
        state.result = partial;
        state.loading = false;
        if (section && Object.prototype.hasOwnProperty.call(state.pending, section)) state.pending[section] = false;
        render();
      },
    });
    if (token !== generation) return;
    state.result = result;
    state.pending = { dictionary: false, wiki: false, web: false, translation: false };
    if (!hasResult(result)) state.error = "Those sources didn't answer. Try a shorter selection.";
    else {
      state.error = "";
      rememberCache(text, result);
    }
  } catch (error) {
    if (token !== generation || error?.name === "AbortError") return;
    state.error = "Those sources didn't answer. Try again in a moment.";
  } finally {
    if (token === generation) {
      state.loading = false;
      state.pending = { dictionary: false, wiki: false, web: false, translation: false };
      render();
      if (state.result || state.error) announce(state.error || summary(state.result));
    }
  }
}

document.addEventListener("keydown", (event) => {
  if (event.altKey || event.ctrlKey || event.metaKey) return;
  const target = event.target;
  if (target && target.closest && target.closest("input, textarea")) return;
  if (event.key === "Escape") {
    if (state.quoteOpen) {
      state.quoteOpen = false;
      render("quote-more");
      event.preventDefault();
    } else if (state.showSaved) {
      state.showSaved = false;
      render("pins");
      event.preventDefault();
    }
    return;
  }
  const tab = target && target.closest ? target.closest("[role='tab']") : null;
  if (!tab || !app.contains(tab)) return;
  const tabs = [...app.querySelectorAll("[role='tab']")];
  const index = tabs.indexOf(tab);
  if (index < 0) return;
  let next = index;
  if (event.key === "ArrowRight") next = (index + 1) % tabs.length;
  else if (event.key === "ArrowLeft") next = (index - 1 + tabs.length) % tabs.length;
  else if (event.key === "Home") next = 0;
  else if (event.key === "End") next = tabs.length - 1;
  else return;
  event.preventDefault();
  tabs[next].click();
});

if (hasExtensionApis()) {
  chrome.runtime.onMessage.addListener((message) => {
    if (message?.type === "show") show(message.payload);
  });

  chrome.storage.session.onChanged.addListener((changes) => {
    const next = changes.pendingLookup?.newValue;
    if (next && next.ts !== activeTs) show(next);
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && changes.marginExplain) {
      state.explainConfig = changes.marginExplain.newValue || null;
      render();
    }
    if (area === "local" && changes.marginSaved && Array.isArray(changes.marginSaved.newValue)) {
      state.saved = changes.marginSaved.newValue;
      render();
    }
  });
}

async function boot() {
  if (!hasExtensionApis()) {
    render();
    return;
  }
  const [local, session, commands] = await Promise.all([
    chrome.storage.local.get(["marginSaved", "marginExplain"]),
    chrome.storage.session.get(["pendingLookup", "marginHistory"]),
    chrome.commands.getAll(),
  ]);
  state.saved = Array.isArray(local.marginSaved) ? local.marginSaved : [];
  state.explainConfig = local.marginExplain || null;
  state.history = normalizeHistory(session.marginHistory || []);
  const command = commands.find((item) => item.name === "lookup-selection");
  if (command?.shortcut) state.shortcut = command.shortcut;
  render();
  if (session.pendingLookup) show(session.pendingLookup);
}

boot();
