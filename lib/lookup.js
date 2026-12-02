export const LANG = { en: "English", hi: "Hindi", gu: "Gujarati" };

export function scriptOf(text) {
  if (/[\u0A80-\u0AFF]/.test(text)) return "gu";
  if (/[\u0900-\u097F]/.test(text)) return "hi";
  return "en";
}

export function isSingleWord(text) {
  return /^[\p{L}][\p{L}'’-]{0,40}$/u.test(text);
}

function decode(html) {
  const box = document.createElement("textarea");
  box.innerHTML = html;
  return box.value.replace(/\s+/g, " ").trim();
}

function cleanUrl(href) {
  try {
    const url = new URL(href, "https://duckduckgo.com");
    const wrapped = url.searchParams.get("uddg");
    if (wrapped) return wrapped;
    return url.toString();
  } catch {
    return href;
  }
}

function domainOf(href) {
  try {
    return new URL(href).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

async function readJson(url, ms = 8000) {
  const res = await fetch(url, {
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(ms),
  });
  if (!res.ok) throw new Error(String(res.status));
  return res.json();
}

export async function defineWord(query) {
  if (!isSingleWord(query) || scriptOf(query) !== "en") return null;
  const data = await readJson(
    `https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(query.toLowerCase())}`,
  );
  const entry = Array.isArray(data) ? data[0] : null;
  if (!entry) return null;
  const phonetic =
    entry.phonetic || (entry.phonetics || []).map((item) => item.text).find(Boolean) || "";
  const audio = (entry.phonetics || []).map((item) => item.audio).find(Boolean) || "";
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

function featureWiki(query, title) {
  const words = query
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => word.length > 2);
  if (!title || words.length === 0 || words.length > 6) return false;
  const heading = title.toLowerCase();
  const q = query.toLowerCase().trim();
  if (heading === q || heading.includes(q) || q.includes(heading)) return true;
  return words.some((word) => word.length >= 5 && heading.includes(word));
}

export async function wiki(query) {
  const lang = scriptOf(query);
  const search = await readJson(
    `https://${lang}.wikipedia.org/w/rest.php/v1/search/page?q=${encodeURIComponent(query)}&limit=4`,
  );
  const hits = (search.pages || []).map((page) => ({
    title: page.title,
    excerpt: decode(page.excerpt || page.description || ""),
    url: `https://${lang}.wikipedia.org/wiki/${encodeURIComponent(page.key || page.title)}`,
  }));
  let summary = null;
  const top = hits[0];
  if (top && featureWiki(query, top.title)) {
    try {
      const data = await readJson(
        `https://${lang}.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(top.title)}`,
      );
      if (data?.extract) {
        summary = {
          title: data.title || top.title,
          extract: data.extract,
          description: data.description || "",
          url: data.content_urls?.desktop?.page || top.url,
          lang,
        };
      }
    } catch {
      summary = null;
    }
  }
  return { summary, hits };
}

function parseResults(html) {
  const doc = new DOMParser().parseFromString(html, "text/html");
  const out = [];
  for (const anchor of doc.querySelectorAll("a.result__a")) {
    const title = (anchor.textContent || "").replace(/\s+/g, " ").trim();
    const url = cleanUrl(anchor.getAttribute("href") || "");
    const root = anchor.closest(".result");
    const snippet = (root?.querySelector(".result__snippet")?.textContent || "")
      .replace(/\s+/g, " ")
      .trim();
    if (!title || !url || /duckduckgo\.com\/y\.js/i.test(url)) continue;
    out.push({ title, url, snippet, domain: domainOf(url) });
    if (out.length >= 8) break;
  }
  return out;
}

function flattenTopics(topics, out = []) {
  for (const topic of topics || []) {
    if (topic.Topics) flattenTopics(topic.Topics, out);
    else if (topic.FirstURL && topic.Text) {
      const parts = String(topic.Text).split(" - ");
      out.push({
        title: parts[0],
        url: topic.FirstURL,
        snippet: parts.slice(1).join(" - "),
        domain: domainOf(topic.FirstURL),
      });
    }
  }
  return out;
}

async function ddgHtml(query) {
  const post = () =>
    fetch("https://html.duckduckgo.com/html/", {
      method: "POST",
      credentials: "include",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Accept: "text/html",
      },
      body: new URLSearchParams({ q: query, kl: "us-en" }),
      signal: AbortSignal.timeout(9000),
    }).then(async (res) => {
      if (!res.ok) throw new Error(String(res.status));
      return res.text();
    });
  let html = await post();
  if (!html.includes("result__a")) {
    await fetch("https://html.duckduckgo.com/html/", { credentials: "include" });
    html = await post();
  }
  return html;
}

export async function web(query) {
  const [htmlJob, instantJob] = await Promise.allSettled([
    ddgHtml(query),
    readJson(
      `https://api.duckduckgo.com/?q=${encodeURIComponent(query)}&format=json&no_html=1&skip_disambig=1&t=margin`,
    ),
  ]);

  let results = [];
  if (htmlJob.status === "fulfilled") {
    results = parseResults(htmlJob.value).filter((item) => item.domain && !/duckduckgo\.com$/i.test(item.domain));
  }
  let abstract = "";
  if (instantJob.status === "fulfilled") {
    abstract = instantJob.value.AbstractText || "";
    if (!results.length) {
      results = flattenTopics(instantJob.value.RelatedTopics)
        .filter((item) => item.domain && !/duckduckgo\.com$/i.test(item.domain))
        .slice(0, 6);
    }
  }
  return { results, abstract };
}

export async function translate(query, to) {
  const from = scriptOf(query);
  if (from === to) return { text: query, from, to, same: true };
  const piece = query.slice(0, 450);
  const data = await readJson(
    `https://api.mymemory.translated.net/get?q=${encodeURIComponent(piece)}&langpair=${from}|${to}`,
  );
  const text = data?.responseData?.translatedText || "";
  if (!text || /MYMEMORY WARNING/i.test(text)) throw new Error("translate");
  return { text, from, to, same: false };
}

export async function gather(query) {
  const q = query.replace(/\s+/g, " ").trim().slice(0, 900);
  const [dictionary, knowledge, search, translation] = await Promise.allSettled([
    defineWord(q),
    wiki(q),
    web(q),
    scriptOf(q) === "en" ? Promise.resolve(null) : translate(q, "en"),
  ]);
  return {
    query: q,
    dictionary: dictionary.status === "fulfilled" ? dictionary.value : null,
    wiki: knowledge.status === "fulfilled" ? knowledge.value.summary : null,
    wikiHits: knowledge.status === "fulfilled" ? knowledge.value.hits : [],
    web: search.status === "fulfilled" ? search.value.results : [],
    abstract: search.status === "fulfilled" ? search.value.abstract : "",
    translation: translation.status === "fulfilled" ? translation.value : null,
  };
}
