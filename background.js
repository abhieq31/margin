importScripts("lib/read-selection.js");

const MENU_ID = "margin-lookup";

function installMenu() {
  chrome.contextMenus.create(
    {
      id: MENU_ID,
      title: "Look up in Margin",
      contexts: ["selection"],
    },
    () => void chrome.runtime.lastError,
  );
}

installMenu();
chrome.runtime.onInstalled.addListener(installMenu);

let activeTab = null;

function rememberTab(tab) {
  if (!tab?.id) return;
  activeTab = { id: tab.id, windowId: tab.windowId, title: tab.title || "", url: tab.url || "" };
}

chrome.tabs.onActivated.addListener(({ tabId, windowId }) => {
  activeTab = { id: tabId, windowId, title: "", url: "" };
});

chrome.windows.onFocusChanged.addListener((windowId) => {
  if (windowId === chrome.windows.WINDOW_ID_NONE) return;
  chrome.tabs.query({ active: true, windowId }, (tabs) => {
    if (chrome.runtime.lastError || !tabs?.[0]) return;
    rememberTab(tabs[0]);
  });
});

chrome.tabs.query({ active: true, lastFocusedWindow: true }, (tabs) => {
  if (!chrome.runtime.lastError && tabs?.[0]) rememberTab(tabs[0]);
});

function broadcast(payload) {
  chrome.storage.session.set({ pendingLookup: payload });
  chrome.runtime.sendMessage({ type: "show", payload }).catch(() => {});
}

function payloadFrom(text, title, url) {
  return {
    text: String(text || "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 2000),
    page: { title: title || "", url: url || "" },
    ts: Date.now(),
  };
}

function openPanel(tab) {
  if (!tab?.id) return;
  const opening = chrome.sidePanel.open({ tabId: tab.id });
  if (opening && typeof opening.catch === "function") opening.catch(() => {});
}

async function readFrames(tabId) {
  const attempt = async (allFrames) => {
    await chrome.scripting.executeScript({
      target: { tabId, allFrames },
      files: ["lib/read-selection.js"],
    });
    return chrome.scripting.executeScript({
      target: { tabId, allFrames },
      func: () => (typeof marginReadSelection === "function" ? marginReadSelection() : null),
    });
  };
  try {
    return await attempt(true);
  } catch {
    return attempt(false);
  }
}

async function lookupFromTab(tab) {
  let text = "";
  let title = tab.title || "";
  let url = tab.url || "";
  try {
    const best = marginPickSelection(await readFrames(tab.id));
    if (best) {
      text = best.text || "";
      title = best.title || title;
      url = best.url || url;
    }
  } catch {
    // Restricted pages. The right-click menu still receives the selection from the browser.
  }
  broadcast(payloadFrom(text, title, url));
}

// sidePanel.open() has to run in the same turn as the shortcut. The tab is the second argument.
chrome.commands.onCommand.addListener((command, tab) => {
  if (command !== "lookup-selection") return;
  const target = tab?.id ? tab : activeTab;
  if (target?.id) {
    openPanel(target);
    void lookupFromTab(target);
    return;
  }
  chrome.tabs.query({ active: true, lastFocusedWindow: true }, (tabs) => {
    const current = tabs && tabs[0];
    if (!current?.id) return;
    rememberTab(current);
    openPanel(current);
    void lookupFromTab(current);
  });
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId !== MENU_ID || !tab?.id) return;
  openPanel(tab);
  broadcast(payloadFrom(info.selectionText, tab.title, info.pageUrl || tab.url));
});

chrome.runtime.onMessage.addListener((message, sender) => {
  if (message?.type !== "lookup" || !sender.tab?.id) return;
  openPanel(sender.tab);
  broadcast(payloadFrom(message.text, message.title || sender.tab.title, message.url || sender.tab.url));
});

chrome.action.onClicked.addListener((tab) => {
  if (!tab?.id) return;
  openPanel(tab);
  void lookupFromTab(tab);
});
