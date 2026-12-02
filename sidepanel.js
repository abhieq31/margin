import { LANG, gather, translate } from "./lib/lookup.js";

const app = document.querySelector("#app");
const state = {
  text: "",
  page: { title: "", url: "" },
  tab: "all",
  loading: false,
  result: null,
  error: "",
  saved: [],
  history: [],
  showSaved: false,
  quoteOpen: false,
  lang: "en",
  manual: null,
  trLoading: false,
  explain: null,
  explainError: "",
  explainLoading: false,
  explainConfig: null,
  shortcut: "Alt+Shift+M",
};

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

function render() {
  const scroller = app.querySelector(".scroll");
  const top = scroller ? scroller.scrollTop : 0;
  app.replaceChildren(shell());
  const next = app.querySelector(".scroll");
  if (next) next.scrollTop = top;
}

function shell() {
  return el(
    "div",
    { class: "shell" },
    el(
      "header",
      { class: "top" },
      el("div", { class: "mark" }, el("i"), "MARGIN"),
      el(
        "div",
        {},
        el(
          "button",
          {
            class: "icon-btn",
            type: "button",
            "aria-pressed": state.showSaved ? "true" : "false",
            onClick: () => {
              state.showSaved = !state.showSaved;
              render();
            },
          },
          state.showSaved ? "Back" : `Pins${state.saved.length ? ` ${state.saved.length}` : ""}`,
        ),
      ),
    ),
    state.showSaved ? savedView() : lookupView(),
  );
}

function lookupView() {
  if (!state.text) {
    return el(
      "div",
      { class: "scroll" },
      el("p", { class: "empty" }, "Select a passage, then press ", el("kbd", {}, state.shortcut), "."),
      el(
        "p",
        { class: "hint" },
        "Or right-click the selection and choose Look up in Margin. The page stays where it is.",
      ),
      el("p", { class: "privacy" }, "Lookups go from this browser straight to the dictionary, Wikipedia, DuckDuckGo, and the translator. Margin has no account and no server."),
    );
  }
  return el(
    "div",
    { class: "fill" },
    quoteBlock(),
    el(
      "div",
      { class: "tabs", role: "tablist" },
      ...["all", "define", "know", "web", "translate"].map((id) =>
        el(
          "button",
          {
            class: "tab",
            type: "button",
            role: "tab",
            "aria-selected": state.tab === id ? "true" : "false",
            onClick: () => {
              state.tab = id;
              state.showSaved = false;
              render();
              if (id === "translate") loadTranslation(state.lang);
            },
          },
          label(id),
        ),
      ),
    ),
    el("div", { class: "scroll" }, ...body()),
    trail(),
  );
}

function label(id) {
  return { all: "All", define: "Define", know: "Know", web: "Web", translate: "Translate" }[id];
}

function quoteBlock() {
  const long = state.text.length > 180;
  return el(
    "div",
    { class: "quote-wrap" },
    el("blockquote", { class: state.quoteOpen ? "quote open" : "quote" }, state.text),
    long
      ? el(
          "button",
          {
            class: "more",
            type: "button",
            onClick: () => {
              state.quoteOpen = !state.quoteOpen;
              render();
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
        { class: "more", type: "button", onClick: togglePin },
        pinned() ? "Pinned" : "Pin this",
      ),
    ),
  );
}

function pinned() {
  return state.saved.some((note) => note.text === state.text && note.url === state.page.url);
}

function togglePin() {
  if (pinned()) {
    state.saved = state.saved.filter((note) => !(note.text === state.text && note.url === state.page.url));
  } else {
    state.saved = [
      {
        id: crypto.randomUUID(),
        text: state.text,
        title: state.page.title,
        url: state.page.url,
        created: Date.now(),
      },
      ...state.saved,
    ].slice(0, 200);
  }
  chrome.storage.local.set({ marginSaved: state.saved });
  render();
}

function body() {
  if (state.loading) return [el("div", { class: "beam", aria: null }, el("span")), el("p", { class: "hint" }, "Looking that up…")];
  if (state.error) return [el("p", { class: "empty" }, state.error)];
  const result = state.result;
  if (!result) return [el("p", { class: "hint" }, "Nothing yet.")];
  if (state.tab === "all") return allTab(result);
  if (state.tab === "define") return defineTab(result, true);
  if (state.tab === "know") return knowTab(result, true);
  if (state.tab === "web") return webTab(result, true);
  return translateTab(result);
}

function allTab(result) {
  const nodes = [];
  if (result.translation?.text) nodes.push(translationCard(result.translation));
  nodes.push(...defineTab(result, false));
  nodes.push(...knowTab(result, false));
  if (!result.wiki && result.abstract) nodes.push(abstractCard(result.abstract));
  const has =
    result.translation || result.dictionary || result.wiki || result.abstract || result.web?.length;
  if (!has) nodes.push(el("p", { class: "hint" }, "Nothing useful came back for that selection."));
  nodes.push(...webTab(result, false).slice(0, 3));
  nodes.push(explainBlock());
  return nodes;
}

function defineTab(result, empty) {
  const dict = result.dictionary;
  if (!dict) return empty ? [el("p", { class: "hint" }, "No dictionary entry. A single English word works best here.")] : [];
  return [
    el(
      "article",
      { class: "card" },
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
              onClick: () => {
                const audio = new Audio(dict.audio);
                audio.play().catch(() => {});
              },
            },
            "Play pronunciation",
          )
        : null,
    ),
  ];
}

function knowTab(result, empty) {
  const nodes = [];
  if (result.wiki) {
    nodes.push(
      el(
        "article",
        { class: "card" },
        el("h2", {}, result.wiki.title),
        result.wiki.description ? el("p", { class: "hint" }, result.wiki.description) : null,
        el("p", { class: "lede" }, result.wiki.extract),
        el("a", { class: "source", href: result.wiki.url, target: "_blank", rel: "noreferrer" }, "Wikipedia"),
      ),
    );
  }
  for (const hit of result.wikiHits || []) {
    if (result.wiki && hit.title === result.wiki.title) continue;
    nodes.push(linkRow(hit));
  }
  if (!nodes.length && empty) nodes.push(el("p", { class: "hint" }, "No encyclopedia page matched this closely."));
  return nodes;
}

function abstractCard(text) {
  return el("article", { class: "card" }, el("p", { class: "lede" }, text), el("p", { class: "source" }, "DuckDuckGo"));
}

function webTab(result, empty) {
  if (!result.web?.length) {
    return empty ? [el("p", { class: "hint" }, "No web results. The other tabs may still have it.")] : [];
  }
  return result.web.map((item) => linkRow(item));
}

function linkRow(item) {
  return el(
    "a",
    { class: "row", href: item.url, target: "_blank", rel: "noreferrer" },
    el("p", { class: "domain" }, item.domain || "Open"),
    el("h3", {}, item.title),
    item.snippet || item.excerpt ? el("p", { class: "snippet" }, item.snippet || item.excerpt) : null,
  );
}

function translateTab(result) {
  const current = state.manual || result.translation;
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
            "aria-pressed": state.lang === code ? "true" : "false",
            onClick: () => {
              state.lang = code;
              state.manual = null;
              render();
              loadTranslation(code);
            },
          },
          LANG[code],
        ),
      ),
    ),
    state.trLoading ? el("p", { class: "hint" }, "Translating…") : null,
    current ? translationCard(current) : el("p", { class: "hint" }, "Pick a language."),
  ];
}

function translationCard(tr) {
  return el(
    "article",
    { class: "card" },
    el("p", { class: "pos" }, tr.same ? "Already in this language" : `${LANG[tr.from] || tr.from} to ${LANG[tr.to] || tr.to}`),
    el("p", { class: "translation" }, tr.text),
  );
}

function explainBlock() {
  if (!state.explainConfig?.apiKey) {
    return el(
      "button",
      { class: "ghost", type: "button", onClick: () => chrome.runtime.openOptionsPage() },
      "Add your own key in settings if you want a short margin note. Search works without it.",
    );
  }
  if (state.explainLoading) return el("p", { class: "hint" }, "Writing the note…");
  if (state.explainError) return el("p", { class: "hint" }, state.explainError);
  if (state.explain) return el("p", { class: "explain" }, state.explain);
  return el(
    "button",
    { class: "ghost", type: "button", onClick: explain },
    "Explain this in the margin",
  );
}

async function explain() {
  const cfg = state.explainConfig;
  if (!cfg?.apiKey || !state.text) return;
  state.explainLoading = true;
  state.explainError = "";
  render();
  try {
    const base = String(cfg.baseUrl || "https://api.x.ai/v1").replace(/\/$/, "");
    const res = await fetch(`${base}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${cfg.apiKey}`,
      },
      body: JSON.stringify({
        model: cfg.model || "grok-4.5",
        max_tokens: 180,
        temperature: 0.3,
        messages: [
          {
            role: "system",
            content:
              "You write margin notes. 3 to 5 short sentences, plain words, define jargon, no preamble, no bullet list.",
          },
          { role: "user", content: state.text.slice(0, 1200) },
        ],
      }),
    });
    if (!res.ok) throw new Error(`The model returned ${res.status}`);
    const data = await res.json();
    state.explain = data.choices?.[0]?.message?.content?.trim() || "No note came back.";
  } catch (error) {
    state.explainError = error instanceof Error ? error.message : "Could not write the note.";
  } finally {
    state.explainLoading = false;
    render();
  }
}

async function loadTranslation(to) {
  if (!state.text) return;
  state.trLoading = true;
  render();
  try {
    state.manual = await translate(state.text, to);
  } catch {
    state.manual = null;
    state.error = "";
  } finally {
    state.trLoading = false;
    render();
  }
}

function trail() {
  if (!state.history.length) return el("footer", { class: "foot" }, el("p", { class: "privacy" }, "Direct from this browser. No Margin server."));
  return el(
    "footer",
    { class: "foot" },
    el(
      "div",
      { class: "trail" },
      ...state.history.map((item) =>
        el(
          "button",
          { type: "button", onClick: () => show({ text: item, page: state.page, ts: Date.now() }) },
          item,
        ),
      ),
    ),
  );
}

function savedView() {
  const kids = [
    el(
      "div",
      { class: "top" },
      el("p", { class: "hint" }, "Pinned passages stay on this machine."),
      state.saved.length
        ? el("button", { class: "icon-btn", type: "button", onClick: exportNotes }, "Export")
        : null,
    ),
  ];
  if (!state.saved.length) {
    kids.push(el("p", { class: "empty" }, "Nothing pinned yet. A pin keeps the passage with the page it came from."));
  }
  for (const note of state.saved) {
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
              onClick: () => {
                state.saved = state.saved.filter((item) => item.id !== note.id);
                chrome.storage.local.set({ marginSaved: state.saved });
                render();
              },
            },
            "Remove",
          ),
        ),
        el("p", { class: "note-text" }, note.text),
        note.url ? el("a", { class: "source", href: note.url, target: "_blank", rel: "noreferrer" }, "Open page") : null,
        el(
          "button",
          {
            class: "ghost",
            type: "button",
            onClick: () => {
              state.showSaved = false;
              show({ text: note.text, page: { title: note.title, url: note.url }, ts: Date.now() });
            },
          },
          "Look up again",
        ),
      ),
    );
  }
  return el("div", { class: "scroll" }, ...kids);
}

function exportNotes() {
  const md = state.saved
    .map((note) => `> ${note.text}\n\n— ${note.title || "Untitled"}\n${note.url || ""}\n`)
    .join("\n");
  const url = URL.createObjectURL(new Blob([md], { type: "text/markdown" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = "margin-notes.md";
  link.click();
  URL.revokeObjectURL(url);
}

let activeTs = 0;

async function show(payload) {
  if (payload?.ts && payload.ts === activeTs) return;
  activeTs = payload?.ts || Date.now();
  const text = (payload?.text || "").replace(/\s+/g, " ").trim();
  state.page = payload?.page || { title: "", url: "" };
  state.quoteOpen = false;
  state.manual = null;
  state.explain = null;
  state.explainError = "";
  state.showSaved = false;
  state.tab = "all";
  if (!text) {
    state.text = "";
    state.result = null;
    state.loading = false;
    render();
    return;
  }
  state.text = text;
  state.history = [text, ...state.history.filter((item) => item !== text)].slice(0, 12);
  chrome.storage.session.set({ marginHistory: state.history });
  state.loading = true;
  state.error = "";
  state.result = null;
  render();
  try {
    state.result = await gather(text);
    const empty =
      !state.result.dictionary &&
      !state.result.wiki &&
      !state.result.web.length &&
      !state.result.abstract &&
      !state.result.translation;
    if (empty) state.error = "Those sources didn't answer. Try a shorter selection.";
  } catch {
    state.error = "Those sources didn't answer. Try again in a moment.";
  } finally {
    state.loading = false;
    render();
  }
}

chrome.runtime.onMessage.addListener((message) => {
  if (message?.type === "show") show(message.payload);
});

chrome.storage.session.onChanged.addListener((changes) => {
  const next = changes.pendingLookup?.newValue;
  if (next && next.text !== state.text) show(next);
});

async function boot() {
  const [local, session, commands] = await Promise.all([
    chrome.storage.local.get(["marginSaved", "marginExplain"]),
    chrome.storage.session.get(["pendingLookup", "marginHistory"]),
    chrome.commands.getAll(),
  ]);
  state.saved = local.marginSaved || [];
  state.explainConfig = local.marginExplain || null;
  state.history = session.marginHistory || [];
  const command = commands.find((item) => item.name === "lookup-selection");
  if (command?.shortcut) state.shortcut = command.shortcut;
  render();
  if (session.pendingLookup) show(session.pendingLookup);
}

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && changes.marginExplain) {
    state.explainConfig = changes.marginExplain.newValue || null;
    render();
  }
});

boot();
