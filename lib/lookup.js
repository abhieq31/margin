export const LANG = { en: "English", hi: "Hindi", gu: "Gujarati" };

export function scriptOf(text) {
  if (/[\u0A80-\u0AFF]/.test(text)) return "gu";
  if (/[\u0900-\u097F]/.test(text)) return "hi";
  return "en";
}

export function isSingleWord(text) {
  return /^[\p{L}][\p{L}'’-]{0,40}$/u.test(text);
}

export function safeHttpUrl(href) {
  const raw = String(href || "").trim();
  if (!raw) return "";
  try {
    const url = new URL(raw, "https://example.invalid");
    if (url.protocol !== "http:" && url.protocol !== "https:") return "";
    if (url.hostname === "example.invalid") return "";
    return url.href;
  } catch {
    return "";
  }
}

export function cleanUrl(href) {
  try {
    const url = new URL(String(href || ""), "https://duckduckgo.com");
    let wrapped = url.searchParams.get("uddg");
    if (wrapped) {
      if (!/^https?:/i.test(wrapped) && wrapped.includes("%")) {
        try {
          wrapped = decodeURIComponent(wrapped);
        } catch {
          /* searchParams already decoded once */
        }
      }
      return safeHttpUrl(wrapped);
    }
    return safeHttpUrl(url.href);
  } catch {
    return "";
  }
}

export function domainOf(href) {
  const safe = safeHttpUrl(href);
  if (!safe) return "";
  try {
    return new URL(safe).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

function safeCodePoint(n) {
  if (!Number.isFinite(n) || n < 0 || n > 0x10ffff || (n >= 0xd800 && n <= 0xdfff)) return "";
  return String.fromCodePoint(n);
}

// Strip tags as text. Do not parse the excerpt as HTML: a side panel runs with the extension origin.
export function decodeHtml(html) {
  return String(html || "")
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_, n) => safeCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => safeCodePoint(parseInt(n, 16)))
    .replace(/\s+/g, " ")
    .trim();
}

export function normalizeQuery(query) {
  return String(query || "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 900);
}

export function planLookup(query) {
  const q = normalizeQuery(query);
  const script = scriptOf(q);
  const words = q.split(/\s+/).filter(Boolean);
  return {
    query: q,
    script,
    dictionary: isSingleWord(q) && script === "en",
    wiki: q.length > 0 && q.length <= 120 && words.length <= 8,
    web: q.length > 0,
    webQuery: words.slice(0, 16).join(" ").slice(0, 180),
    translation: script !== "en",
  };
}

function signalWithTimeout(ms, signal) {
  const timeout = AbortSignal.timeout(ms);
  if (!signal) return timeout;
  return AbortSignal.any([timeout, signal]);
}

async function readJson(url, ms, signal) {
  const res = await fetch(url, {
    headers: { Accept: "application/json" },
    signal: signalWithTimeout(ms, signal),
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(String(res.status));
  return res.json();
}

function httpsOnly(value) {
  const safe = safeHttpUrl(value);
  return safe.startsWith("https://") ? safe : "";
}

export async function defineWord(query, signal) {
  if (!isSingleWord(query) || scriptOf(query) !== "en") return null;
  const data = await readJson(
    `https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(query.toLowerCase())}`,
    6000,
    signal,
  );
  const entry = Array.isArray(data) ? data[0] : null;
  if (!entry) return null;
  const phonetic = entry.phonetic || (entry.phonetics || []).map((item) => item.text).find(Boolean) || "";
  const audio = (entry.phonetics || []).map((item) => httpsOnly(item.audio)).find(Boolean) || "";
  const meanings = (entry.meanings || [])
    .slice(0, 3)
    .map((meaning) => {
      const def = (meaning.definitions || [])[0] || {};
      return {
        part: meaning.partOfSpeech || "",
        definition: def.definition || "",
        example: def.example || "",
      };
    })
    .filter((meaning) => meaning.definition);
  if (!meanings.length) return null;
  return { word: entry.word || query, phonetic, audio, meanings };
}

export function featureWiki(query, title) {
  const words = String(query || "")
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => word.length > 2);
  if (!title || words.length === 0 || words.length > 6) return false;
  const headingWords = new Set(
    title
      .toLowerCase()
      .split(/[^\p{L}\p{N}]+/u)
      .filter((word) => word.length > 2),
  );
  if (!headingWords.size) return false;
  if (words.every((word) => headingWords.has(word))) return true;
  return [...headingWords].every((word) => words.includes(word));
}

export async function wiki(query, signal) {
  const lang = scriptOf(query);
  const search = await readJson(
    `https://${lang}.wikipedia.org/w/rest.php/v1/search/page?q=${encodeURIComponent(query)}&limit=4`,
    6000,
    signal,
  );
  const hits = (search?.pages || [])
    .map((page) => ({
      title: page.title,
      excerpt: decodeHtml(page.excerpt || page.description || ""),
      url: safeHttpUrl(`https://${lang}.wikipedia.org/wiki/${encodeURIComponent(page.key || page.title)}`),
    }))
    .filter((hit) => hit.title && hit.url);
  let summary = null;
  const top = hits[0];
  if (top && featureWiki(query, top.title)) {
    try {
      const data = await readJson(
        `https://${lang}.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(top.title)}`,
        6000,
        signal,
      );
      const pageUrl = safeHttpUrl(data?.content_urls?.desktop?.page || top.url);
      const extract = data?.extract || "";
      if (extract && pageUrl && !/\bmay refer to:/i.test(extract)) {
        summary = {
          title: data.title || top.title,
          extract,
          description: data.description || "",
          url: pageUrl,
          lang,
        };
      }
    } catch {
      summary = null;
    }
  }
  return { summary, hits };
}

export function resultsFromDocument(doc) {
  const out = [];
  const anchors = doc?.querySelectorAll ? doc.querySelectorAll("a.result__a") : [];
  for (const anchor of anchors) {
    const title = (anchor.textContent || "").replace(/\s+/g, " ").trim();
    const url = cleanUrl(anchor.getAttribute?.("href") || "");
    const root = anchor.closest ? anchor.closest(".result") : null;
    const snippetNode = root?.querySelector ? root.querySelector(".result__snippet") : null;
    const snippet = (snippetNode?.textContent || "").replace(/\s+/g, " ").trim();
    const domain = domainOf(url);
    if (!title || !url || !domain || /duckduckgo\.com$/i.test(domain)) continue;
    out.push({ title, url, snippet, domain });
    if (out.length >= 8) break;
  }
  return out;
}

export function parseResults(html) {
  if (typeof DOMParser === "undefined") return [];
  return resultsFromDocument(new DOMParser().parseFromString(String(html || ""), "text/html"));
}

function flattenTopics(topics, out = []) {
  for (const topic of topics || []) {
    if (topic.Topics) flattenTopics(topic.Topics, out);
    else if (topic.FirstURL && topic.Text) {
      const url = safeHttpUrl(topic.FirstURL);
      const domain = domainOf(url);
      if (!url || !domain || /duckduckgo\.com$/i.test(domain)) continue;
      const parts = String(topic.Text).split(" - ");
      out.push({
        title: parts[0],
        url,
        snippet: parts.slice(1).join(" - "),
        domain,
      });
    }
  }
  return out;
}

async function ddgHtml(query, signal) {
  const post = () =>
    fetch("https://html.duckduckgo.com/html/", {
      method: "POST",
      credentials: "include",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Accept: "text/html",
      },
      body: new URLSearchParams({ q: query, kl: "us-en" }),
      signal: signalWithTimeout(7000, signal),
    }).then(async (res) => {
      if (!res.ok) throw new Error(String(res.status));
      return res.text();
    });
  let html = await post();
  // A first hit sometimes comes back empty until DuckDuckGo sets its own cookie.
  if (!html.includes("result__a") && !signal?.aborted) {
    await fetch("https://html.duckduckgo.com/html/", {
      credentials: "include",
      signal: signalWithTimeout(7000, signal),
    });
    html = await post();
  }
  return html;
}

export async function web(query, signal) {
  const [htmlJob, instantJob] = await Promise.allSettled([
    ddgHtml(query, signal),
    readJson(
      `https://api.duckduckgo.com/?q=${encodeURIComponent(query)}&format=json&no_html=1&skip_disambig=1&t=margin`,
      7000,
      signal,
    ),
  ]);

  let results = [];
  if (htmlJob.status === "fulfilled") results = parseResults(htmlJob.value);
  let abstract = "";
  if (instantJob.status === "fulfilled" && instantJob.value) {
    abstract = instantJob.value.AbstractText || "";
    if (!results.length) results = flattenTopics(instantJob.value.RelatedTopics).slice(0, 6);
  }
  return { results, abstract };
}

export async function translate(query, to, signal) {
  const from = scriptOf(query);
  if (from === to) return { text: query, from, to, same: true };
  const piece = String(query || "").slice(0, 450);
  const data = await readJson(
    `https://api.mymemory.translated.net/get?q=${encodeURIComponent(piece)}&langpair=${from}|${to}`,
    7000,
    signal,
  );
  const text = data?.responseData?.translatedText || "";
  if (!text || /MYMEMORY WARNING/i.test(text)) throw new Error("translate");
  return { text, from, to, same: false };
}

export function emptyLookup(query) {
  return {
    query,
    dictionary: null,
    wiki: null,
    wikiHits: [],
    web: [],
    abstract: "",
    translation: null,
    skipped: { dictionary: false, wiki: false, web: false, translation: false },
  };
}

function snapshot(result) {
  return {
    query: result.query,
    dictionary: result.dictionary
      ? { ...result.dictionary, meanings: result.dictionary.meanings.map((item) => ({ ...item })) }
      : null,
    wiki: result.wiki ? { ...result.wiki } : null,
    wikiHits: result.wikiHits.map((hit) => ({ ...hit })),
    web: result.web.map((item) => ({ ...item })),
    abstract: result.abstract,
    translation: result.translation ? { ...result.translation } : null,
    skipped: { ...result.skipped },
  };
}

export async function gather(query, { signal, onPartial } = {}) {
  const plan = planLookup(query);
  const result = emptyLookup(plan.query);
  result.skipped = {
    dictionary: !plan.dictionary,
    wiki: !plan.wiki,
    web: !plan.web,
    translation: !plan.translation,
  };
  if (!plan.query) return snapshot(result);

  const jobs = [];
  const emit = (section) => {
    if (onPartial) onPartial(snapshot(result), section);
  };

  if (plan.dictionary) {
    jobs.push(
      defineWord(plan.query, signal).then((value) => {
        result.dictionary = value;
        emit("dictionary");
      }),
    );
  }
  if (plan.wiki) {
    jobs.push(
      wiki(plan.query, signal).then((value) => {
        result.wiki = value?.summary || null;
        result.wikiHits = value?.hits || [];
        emit("wiki");
      }),
    );
  }
  if (plan.web) {
    jobs.push(
      web(plan.webQuery, signal).then((value) => {
        result.web = value?.results || [];
        result.abstract = value?.abstract || "";
        emit("web");
      }),
    );
  }
  if (plan.translation) {
    jobs.push(
      translate(plan.query, "en", signal).then((value) => {
        result.translation = value;
        emit("translation");
      }),
    );
  }

  await Promise.allSettled(jobs);
  return snapshot(result);
}
