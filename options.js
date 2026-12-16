import { DEFAULT_MODEL, parseApiBase } from "./lib/settings.js";

const chip = document.querySelector("#chip");
const base = document.querySelector("#base");
const model = document.querySelector("#model");
const key = document.querySelector("#key");
const status = document.querySelector("#status");
const keyState = document.querySelector("#key-state");
const shortcut = document.querySelector("#shortcut");

let savedKey = "";

function say(text) {
  status.textContent = text;
}

async function load() {
  const data = await chrome.storage.local.get(["marginSettings", "marginExplain"]);
  chip.checked = data.marginSettings?.showChip !== false;
  const explain = data.marginExplain;
  if (explain) {
    base.value = explain.baseUrl || "";
    model.value = explain.model || "";
    savedKey = explain.apiKey || "";
    keyState.textContent = savedKey ? "A key is already saved on this machine. Leave the field blank to keep it." : "";
  }
  const commands = await chrome.commands.getAll();
  const found = commands.find((item) => item.name === "lookup-selection");
  shortcut.textContent = found?.shortcut
    ? `Shortcut: ${found.shortcut}`
    : "Shortcut is not set yet. Assign Alt+Shift+M on the shortcuts page.";
}

chip.addEventListener("change", async () => {
  const data = await chrome.storage.local.get("marginSettings");
  const next = { ...(data.marginSettings || {}), showChip: chip.checked };
  await chrome.storage.local.set({ marginSettings: next });
  say(chip.checked ? "The chip will show on selection." : "The chip is hidden. The shortcut and right-click still work.");
});

async function onSave(event) {
  event.preventDefault();
  const modelName = model.value.trim() || DEFAULT_MODEL;
  const apiKey = key.value.trim() || savedKey;
  const parsed = apiKey ? parseApiBase(base.value.trim()) : null;
  if (parsed?.error) {
    say(parsed.error);
    return;
  }
  const grant = parsed ? chrome.permissions.request({ origins: [`${parsed.origin}/*`] }) : null;
  await chrome.storage.local.set({ marginSettings: { showChip: chip.checked } });
  if (!apiKey) {
    say("Saved the chip setting. No explanation key stored.");
    return;
  }
  const granted = await grant;
  if (!granted) {
    say("Permission for that host was denied.");
    return;
  }
  await chrome.storage.local.set({
    marginExplain: { baseUrl: parsed.baseUrl, model: modelName, apiKey },
  });
  savedKey = apiKey;
  key.value = "";
  base.value = parsed.baseUrl;
  model.value = modelName;
  keyState.textContent = "A key is already saved on this machine. Leave the field blank to keep it.";
  say("Saved on this machine only.");
}

document.querySelector("#explain-form").addEventListener("submit", onSave);

document.querySelector("#clear").addEventListener("click", async () => {
  const data = await chrome.storage.local.get("marginExplain");
  let origin = "";
  try {
    origin = data.marginExplain?.baseUrl ? new URL(data.marginExplain.baseUrl).origin : "";
  } catch {
    origin = "";
  }
  await chrome.storage.local.remove("marginExplain");
  if (origin) chrome.permissions.remove({ origins: [`${origin}/*`] }).catch(() => {});
  savedKey = "";
  key.value = "";
  keyState.textContent = "";
  say("Removed the key.");
});

load();
