import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const manifest = JSON.parse(readFileSync(join(ROOT, "manifest.json"), "utf8"));

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name === ".git") continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path, out);
    else if (name.endsWith(".js") || name.endsWith(".mjs")) out.push(path);
  }
  return out;
}

function sliceBetween(source, start, end) {
  const from = source.indexOf(start);
  const to = source.indexOf(end, from + start.length);
  assert.ok(from !== -1 && to !== -1, `missing ${start}`);
  return source.slice(from, to);
}

test("manifest stays Manifest V3 with the lookup hosts only", () => {
  assert.equal(manifest.manifest_version, 3);
  assert.equal(manifest.name, "Margin");
  assert.equal(manifest.version, "1.1.0");
  assert.deepEqual(manifest.permissions, ["sidePanel", "contextMenus", "storage", "activeTab", "scripting"]);
  assert.deepEqual(manifest.host_permissions, [
    "https://api.dictionaryapi.dev/*",
    "https://*.wikipedia.org/*",
    "https://api.duckduckgo.com/*",
    "https://html.duckduckgo.com/*",
    "https://api.mymemory.translated.net/*",
  ]);
  assert.deepEqual(manifest.optional_host_permissions, ["https://*/*"]);
  assert.deepEqual(manifest.content_scripts[0].js, ["lib/read-selection.js", "content.js"]);
  assert.equal(manifest.content_scripts[0].all_frames, true);
  assert.deepEqual(manifest.content_scripts[0].matches, ["http://*/*", "https://*/*"]);
  assert.equal(manifest.commands["lookup-selection"].suggested_key.default, "Alt+Shift+M");

  const files = [
    manifest.background.service_worker,
    manifest.side_panel.default_path,
    manifest.options_ui.page,
    ...Object.values(manifest.icons),
    ...Object.values(manifest.action.default_icon),
    ...manifest.content_scripts.flatMap((script) => script.js),
  ];
  for (const relPath of files) {
    const file = readFileSync(join(ROOT, relPath));
    assert.ok(file.length > 0, relPath);
    if (relPath.endsWith(".png")) assert.equal(file[0], 0x89);
  }
});

test("extension JavaScript parses", () => {
  for (const path of walk(ROOT)) {
    execFileSync(process.execPath, ["--check", path], { stdio: "pipe" });
  }
});

test("the shortcut and toolbar open the side panel before any await", () => {
  const background = readFileSync(join(ROOT, "background.js"), "utf8");
  const command = sliceBetween(background, "chrome.commands.onCommand.addListener", "chrome.contextMenus.onClicked");
  assert.equal(command.includes("await"), false);
  assert.ok(command.indexOf("openPanel") < command.indexOf("lookupFromTab"));
  assert.equal(background.includes("setPanelBehavior"), false);
  assert.match(background, /chrome\.action\.onClicked/);
  assert.match(background, /importScripts\("lib\/read-selection\.js"\)/);
  assert.doesNotMatch(readFileSync(join(ROOT, "lib/lookup.js"), "utf8"), /innerHTML/);
});

test("saving an API key requests permission before the first await", () => {
  const options = readFileSync(join(ROOT, "options.js"), "utf8");
  const save = sliceBetween(options, "async function onSave", 'document.querySelector("#clear")');
  assert.ok(save.indexOf("chrome.permissions.request") < save.indexOf("await"));
  assert.match(save, /permissions\.request/);
});

test("an empty lookup keeps the page that belongs to the passage", () => {
  const panel = readFileSync(join(ROOT, "sidepanel.js"), "utf8");
  const show = sliceBetween(panel, "async function show(payload)", "state.text = text");
  const empty = show.indexOf("if (!text)");
  assert.ok(empty !== -1);
  assert.ok(empty < show.indexOf("state.page ="));
  assert.ok(empty < show.indexOf("lookupAbort?.abort()"));
});

test("the selection chip does not cover the page", () => {
  const content = readFileSync(join(ROOT, "content.js"), "utf8");
  assert.match(content, /width: max-content/);
  assert.match(content, /pointer-events: none/);
  assert.match(content, /pointerdown/);
});

test("readme stays short and does not invent a store listing or badges", () => {
  const readme = readFileSync(join(ROOT, "README.md"), "utf8");
  assert.match(readme, /^# Margin/m);
  assert.match(readme, /## Install/);
  assert.match(readme, /## How it works/);
  assert.match(readme, /## Limitations/);
  assert.match(readme, /docs\/sidepanel\.png/);
  assert.ok(existsSync(join(ROOT, "docs/sidepanel.png")));
  assert.doesNotMatch(readme, /shields\.io/);
  assert.doesNotMatch(readme, /available on the Chrome Web Store/i);
});

test("the release zip matches the extension sources", () => {
  const expected = [
    "manifest.json",
    "background.js",
    "content.js",
    "sidepanel.html",
    "sidepanel.css",
    "sidepanel.js",
    "options.html",
    "options.css",
    "options.js",
    "LICENSE",
    "lib/lookup.js",
    "lib/read-selection.js",
    "lib/notes.js",
    "lib/settings.js",
    "icons/16.png",
    "icons/32.png",
    "icons/48.png",
    "icons/128.png",
  ];
  const script = `
import json, sys, zipfile
from pathlib import Path
root = Path(sys.argv[1])
expected = json.loads(sys.argv[2])
zip_path = root / "releases" / "margin-1.1.0-mv3.zip"
if not zip_path.exists():
    raise SystemExit("missing zip")
if (root / "releases" / "margin-1.0.0-mv3.zip").exists():
    raise SystemExit("old zip still present")
with zipfile.ZipFile(zip_path) as z:
    names = z.namelist()
    if sorted(names) != sorted(expected):
        raise SystemExit("zip entries differ: " + ", ".join(sorted(names)))
    for name in expected:
        if z.read(name) != (root / name).read_bytes():
            raise SystemExit("zip drifted: " + name)
`;
  execFileSync("python3", ["-c", script, ROOT, JSON.stringify(expected)], { stdio: "pipe" });
});
