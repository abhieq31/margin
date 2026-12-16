import test from "node:test";
import assert from "node:assert/strict";
import { normalizeHistory, notesToMarkdown } from "../lib/notes.js";
import { parseApiBase } from "../lib/settings.js";

test("history keeps the page and accepts older string entries", () => {
  const history = normalizeHistory([
    "older note",
    { text: "  newer   note ", page: { title: "Notes", url: "https://example.com/n" } },
    { text: "   " },
    null,
  ]);
  assert.deepEqual(history, [
    { text: "older note", page: { title: "", url: "" } },
    { text: "newer note", page: { title: "Notes", url: "https://example.com/n" } },
  ]);
  assert.equal(normalizeHistory("nope").length, 0);
});

test("exported notes keep http(s) links only", () => {
  const markdown = notesToMarkdown([
    { text: "A passage", title: "Notes", url: "https://example.com/a" },
    { text: "Secret", title: "Bad", url: "javascript:alert(1)" },
  ]);
  assert.match(markdown, /https:\/\/example.com\/a/);
  assert.doesNotMatch(markdown, /javascript/);
  assert.match(markdown, /^> A passage/m);
});

test("optional API addresses have to be https and cannot hide a key", () => {
  const parsed = parseApiBase("https://api.example.com/v1/");
  assert.equal(parsed.baseUrl, "https://api.example.com/v1");
  assert.equal(parsed.origin, "https://api.example.com");
  assert.equal(parseApiBase("http://api.example.com/v1").error, "The API address has to start with https.");
  assert.equal(parseApiBase("not a url").error, "That API address is not a URL.");
  assert.match(parseApiBase("https://user:secret@api.example.com/v1").error, /key field/);
  assert.equal(parseApiBase("").origin, "https://api.x.ai");
});
