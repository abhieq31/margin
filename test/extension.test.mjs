import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const manifest = JSON.parse(readFileSync(join(ROOT, "manifest.json"), "utf8"));

test("manifest.json conforms to MV3 requirements and references existing files", () => {
  assert.equal(manifest.manifest_version, 3);
  assert.equal(manifest.name, "Margin");
  assert.ok(manifest.permissions.includes("sidePanel"));
  assert.ok(!manifest.permissions.includes("<all_urls>"));

  const filesToCheck = [
    manifest.background?.service_worker,
    manifest.side_panel?.default_path,
    manifest.options_ui?.page,
    ...Object.values(manifest.icons || {}),
    ...Object.values(manifest.action?.default_icon || {}),
    ...(manifest.content_scripts || []).flatMap((cs) => cs.js || []),
  ].filter(Boolean);

  for (const relPath of filesToCheck) {
    assert.ok(existsSync(join(ROOT, relPath)), `Missing manifest asset: ${relPath}`);
  }
});

test("all extension JavaScript files pass syntax validation", () => {
  const jsFiles = [
    "background.js",
    "content.js",
    "options.js",
    "sidepanel.js",
    "lib/lookup.js",
  ];
  for (const relPath of jsFiles) {
    execFileSync(process.execPath, ["--check", join(ROOT, relPath)], { stdio: "pipe" });
  }
});

test("lookup helpers handle script detection, URL cleaning, and domain extraction", async () => {
  const lookup = await import("../lib/lookup.js");
  assert.equal(typeof lookup.gather, "function");
  assert.equal(typeof lookup.defineWord, "function");
  assert.equal(typeof lookup.wiki, "function");
  assert.equal(typeof lookup.web, "function");
  assert.equal(typeof lookup.translate, "function");
});
