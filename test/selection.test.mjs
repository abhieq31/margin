import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const file = join(dirname(fileURLToPath(import.meta.url)), "..", "lib", "read-selection.js");

function load(document, href = "https://example.com/page") {
  const sandbox = {
    document,
    window: { getSelection: () => document.getSelection?.() || null },
    location: { href },
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(readFileSync(file, "utf8"), sandbox);
  return sandbox;
}

function field(type, value, start, end) {
  return {
    tagName: type === "textarea" ? "TEXTAREA" : "INPUT",
    type,
    value,
    selectionStart: start,
    selectionEnd: end,
    getAttribute(name) {
      return name === "type" ? type : null;
    },
  };
}

test("selection reads text fields, including inputs, and skips passwords", () => {
  const input = load({
    title: "Notes",
    activeElement: field("text", "hello margin", 6, 12),
    hasFocus: () => true,
    getSelection: () => ({ toString: () => "", anchorNode: null, isCollapsed: true }),
  });
  assert.equal(input.marginReadSelection().text, "margin");
  assert.equal(input.marginReadSelection().focused, true);

  const secret = load({
    title: "Login",
    activeElement: field("password", "secret", 0, 6),
    hasFocus: () => true,
    getSelection: () => ({ toString: () => "secret", anchorNode: null, isCollapsed: true }),
  });
  assert.equal(secret.marginReadSelection().text, "");
});

test("selection reads the page, collapses whitespace, and ignores the chip", () => {
  const page = load({
    title: "Article",
    activeElement: { tagName: "DIV" },
    hasFocus: () => false,
    getSelection: () => ({
      toString: () => "  selected   words ",
      isCollapsed: false,
      anchorNode: { nodeType: 3, parentElement: { closest: () => null } },
    }),
  });
  const read = page.marginReadSelection();
  assert.equal(read.text, "selected words");
  assert.equal(read.title, "Article");
  assert.equal(read.url, "https://example.com/page");

  const chip = load({
    title: "Article",
    activeElement: { tagName: "DIV" },
    hasFocus: () => true,
    getSelection: () => ({
      toString: () => "Margin",
      isCollapsed: false,
      anchorNode: {
        nodeType: 1,
        closest: (selector) => (selector === "[data-margin-chip]" ? {} : null),
      },
    }),
  });
  assert.equal(chip.marginReadSelection().text, "");
});

test("the focused frame wins when several frames have a selection", () => {
  const sandbox = load({
    title: "",
    activeElement: null,
    hasFocus: () => false,
    getSelection: () => null,
  });
  const picked = sandbox.marginPickSelection([
    { result: { text: "short", focused: false } },
    { result: { text: "longer text", focused: false } },
    { result: { text: "focused one", focused: true } },
  ]);
  assert.equal(picked.text, "focused one");
  assert.equal(sandbox.marginPickSelection([{ result: { text: "   " } }]), null);
});
