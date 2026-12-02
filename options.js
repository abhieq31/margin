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

document.querySelector("#save").addEventListener("click", async () => {
  const baseUrl = base.value.trim() || "https://api.x.ai/v1";
  const modelName = model.value.trim() || "grok-4.5";
  const apiKey = key.value.trim() || savedKey;
  await chrome.storage.local.set({ marginSettings: { showChip: chip.checked } });
  if (!apiKey) {
    say("Saved the chip setting. No explanation key stored.");
    return;
  }
  let origin = "";
  try {
    origin = new URL(baseUrl).origin;
  } catch {
    say("That API address is not a URL.");
    return;
  }
  const granted = await chrome.permissions.request({ origins: [`${origin}/*`] });
  if (!granted) {
    say("Permission for that host was denied.");
    return;
  }
  await chrome.storage.local.set({
    marginExplain: { baseUrl, model: modelName, apiKey },
  });
  savedKey = apiKey;
  key.value = "";
  keyState.textContent = "A key is already saved on this machine. Leave the field blank to keep it.";
  say("Saved on this machine only.");
});

document.querySelector("#clear").addEventListener("click", async () => {
  await chrome.storage.local.remove("marginExplain");
  savedKey = "";
  key.value = "";
  keyState.textContent = "";
  say("Removed the key.");
});

load();
