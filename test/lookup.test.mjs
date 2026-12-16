import test from "node:test";
import assert from "node:assert/strict";
import {
  cleanUrl,
  decodeHtml,
  domainOf,
  featureWiki,
  gather,
  isSingleWord,
  planLookup,
  resultsFromDocument,
  safeHttpUrl,
  scriptOf,
} from "../lib/lookup.js";

test("script detection and single-word checks", () => {
  assert.equal(scriptOf("margin"), "en");
  assert.equal(scriptOf("hello \u0928"), "hi");
  assert.equal(scriptOf("hello \u0A85"), "gu");
  assert.equal(isSingleWord("margin"), true);
  assert.equal(isSingleWord("well-known"), true);
  assert.equal(isSingleWord("don't"), true);
  assert.equal(isSingleWord("two words"), false);
  assert.equal(isSingleWord("margin."), false);
  assert.equal(isSingleWord("a".repeat(41)), true);
  assert.equal(isSingleWord("a".repeat(42)), false);
});

test("urls stay on http(s) and DuckDuckGo redirects unwrap", () => {
  assert.equal(safeHttpUrl("https://example.com/a"), "https://example.com/a");
  assert.equal(safeHttpUrl("javascript:alert(1)"), "");
  assert.equal(safeHttpUrl("data:text/html,hi"), "");
  assert.equal(safeHttpUrl("/relative"), "");
  assert.equal(
    cleanUrl("//duckduckgo.com/l/?uddg=https%3A%2F%2Fexample.com%2Fpath&rut=abc"),
    "https://example.com/path",
  );
  assert.equal(cleanUrl("https://duckduckgo.com/l/?uddg=javascript:alert(1)"), "");
  assert.equal(domainOf("https://www.example.com/a"), "example.com");
  assert.equal(domainOf("javascript:alert(1)"), "");
});

test("html excerpts are decoded as text", () => {
  assert.equal(decodeHtml('<span class="searchmatch">Margin</span> &amp; edge'), "Margin & edge");
  assert.equal(decodeHtml("<script>alert(1)</script>Hello"), "Hello");
  assert.equal(decodeHtml("&#65;&#x42;"), "AB");
  assert.equal(decodeHtml("&#xD800;"), "");
});

test("wikipedia summaries require a real title match", () => {
  assert.equal(featureWiki("margin", "Margin (typography)"), true);
  assert.equal(featureWiki("Ada Lovelace", "Lovelace"), true);
  assert.equal(featureWiki("the", "Theater"), false);
  assert.equal(featureWiki("quantum", "Basket weaving"), false);
  assert.equal(featureWiki("one two three four five six seven", "Something else entirely"), false);
});

test("long selections skip the dictionary and Wikipedia", () => {
  const words = Array.from({ length: 20 }, (_, i) => `word${i}`);
  const plan = planLookup(words.join(" "));
  assert.equal(plan.dictionary, false);
  assert.equal(plan.wiki, false);
  assert.equal(plan.web, true);
  assert.equal(plan.translation, false);
  assert.equal(plan.webQuery.includes("word16"), false);
  assert.ok(plan.webQuery.length <= 180);
  assert.equal(planLookup("margin").dictionary, true);
  assert.equal(planLookup("\u0928\u092E\u0938\u094D\u0924\u0947").translation, true);
  assert.equal(planLookup("\u0928\u092E\u0938\u094D\u0924\u0947").dictionary, false);
  assert.equal(planLookup("one two three four five six seven eight").wiki, true);
  assert.equal(planLookup("one two three four five six seven eight nine").wiki, false);
});

test("html results keep real links and drop DuckDuckGo and unsafe urls", () => {
  const doc = {
    querySelectorAll() {
      return [
        {
          textContent: "Example",
          getAttribute: () => "https://duckduckgo.com/l/?uddg=https%3A%2F%2Fexample.com%2Fa",
          closest: () => ({ querySelector: () => ({ textContent: "A snippet" }) }),
        },
        {
          textContent: "Bad",
          getAttribute: () => "javascript:alert(1)",
          closest: () => ({ querySelector: () => ({ textContent: "no" }) }),
        },
        {
          textContent: "Search page",
          getAttribute: () => "https://duckduckgo.com/somewhere",
          closest: () => ({ querySelector: () => ({ textContent: "skip" }) }),
        },
      ];
    },
  };
  const results = resultsFromDocument(doc);
  assert.deepEqual(results, [
    { title: "Example", url: "https://example.com/a", snippet: "A snippet", domain: "example.com" },
  ]);
});

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

test("gather shows each source as it arrives and skips English translation", async (t) => {
  const original = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = original;
  });
  globalThis.fetch = async (url, options) => {
    if (options?.signal?.aborted) throw new DOMException("Aborted", "AbortError");
    const href = String(url);
    if (href.includes("dictionaryapi.dev")) {
      return json([
        {
          word: "margin",
          phonetic: "/m/",
          phonetics: [{ audio: "http://insecure.example/a.mp3" }, { audio: "https://api.dictionaryapi.dev/media/a.mp3" }],
          meanings: [{ partOfSpeech: "noun", definitions: [{ definition: "The edge of a page.", example: "in the margin" }] }],
        },
      ]);
    }
    if (href.includes("/search/page")) {
      return json({
        pages: [{ title: "Margin (typography)", key: "Margin_(typography)", excerpt: "<span>Margin</span> &amp; edge" }],
      });
    }
    if (href.includes("/page/summary/")) {
      return json({
        title: "Margin (typography)",
        extract: "The margin is the area between the content and the edge.",
        description: "typography",
        content_urls: { desktop: { page: "https://en.wikipedia.org/wiki/Margin_(typography)" } },
      });
    }
    if (href.includes("html.duckduckgo.com")) return new Response("<html>no results</html>", { status: 200 });
    if (href.includes("api.duckduckgo.com")) {
      return json({
        AbstractText: "",
        RelatedTopics: [
          { Text: "Example - A page", FirstURL: "https://example.com/margin" },
          { Text: "Bad - skip", FirstURL: "javascript:alert(1)" },
        ],
      });
    }
    if (href.includes("mymemory")) throw new Error("English should not be translated");
    return new Response("no", { status: 404 });
  };

  const partials = [];
  const result = await gather("margin", { onPartial: (_value, section) => partials.push(section) });
  assert.equal(result.dictionary.audio, "https://api.dictionaryapi.dev/media/a.mp3");
  assert.equal(result.dictionary.meanings[0].definition, "The edge of a page.");
  assert.equal(result.wiki.title, "Margin (typography)");
  assert.equal(result.wikiHits[0].excerpt, "Margin & edge");
  assert.equal(result.web.length, 1);
  assert.equal(result.web[0].url, "https://example.com/margin");
  assert.equal(result.translation, null);
  assert.ok(partials.includes("dictionary"));
  assert.ok(partials.includes("wiki"));
  assert.ok(partials.includes("web"));
});

test("a disambiguation page stays in the hit list instead of the summary", async (t) => {
  const original = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = original;
  });
  globalThis.fetch = async (url) => {
    const href = String(url);
    if (href.includes("dictionaryapi.dev")) return new Response("missing", { status: 404 });
    if (href.includes("/search/page")) {
      return json({ pages: [{ title: "Margin", key: "Margin", excerpt: "Margin may refer to several things." }] });
    }
    if (href.includes("/page/summary/")) {
      return json({
        title: "Margin",
        extract: "Margin may refer to:",
        content_urls: { desktop: { page: "https://en.wikipedia.org/wiki/Margin" } },
      });
    }
    if (href.includes("duckduckgo")) return json({ AbstractText: "", RelatedTopics: [] });
    return new Response("no", { status: 404 });
  };
  const result = await gather("margin");
  assert.equal(result.wiki, null);
  assert.equal(result.wikiHits[0].title, "Margin");
  assert.equal(result.wikiHits[0].url, "https://en.wikipedia.org/wiki/Margin");
});

test("a missing dictionary entry does not fail the rest of the lookup", async (t) => {
  const original = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = original;
  });
  globalThis.fetch = async (url) => {
    const href = String(url);
    if (href.includes("dictionaryapi.dev")) return new Response("missing", { status: 404 });
    if (href.includes("/search/page")) return json({ pages: [] });
    if (href.includes("duckduckgo")) return json({ AbstractText: "An abstract.", RelatedTopics: [] });
    return new Response("no", { status: 404 });
  };
  const result = await gather("xqzword");
  assert.equal(result.dictionary, null);
  assert.equal(result.abstract, "An abstract.");
});

test("an aborted lookup settles without throwing", async (t) => {
  const original = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = original;
  });
  const controller = new AbortController();
  controller.abort();
  globalThis.fetch = async (_url, options) => {
    if (options?.signal?.aborted) throw new DOMException("Aborted", "AbortError");
    throw new Error("should have aborted");
  };
  const result = await gather("margin", { signal: controller.signal });
  assert.equal(result.dictionary, null);
  assert.deepEqual(result.web, []);
});
