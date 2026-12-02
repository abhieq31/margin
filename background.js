const MENU_ID = "margin-lookup";

chrome.runtime.onInstalled.addListener(() => {
  chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});
  chrome.contextMenus.create({
    id: MENU_ID,
    title: "Look up in Margin",
    contexts: ["selection"],
  });
});

function broadcast(payload) {
  chrome.storage.session.set({ pendingLookup: payload });
  chrome.runtime.sendMessage({ type: "show", payload }).catch(() => {});
}

function payloadFrom(text, title, url) {
  return {
    text: String(text || "").replace(/\s+/g, " ").trim().slice(0, 2000),
    page: { title: title || "", url: url || "" },
    ts: Date.now(),
  };
}

chrome.commands.onCommand.addListener(async (command) => {
  if (command !== "lookup-selection") return;
  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  if (!tab?.id) return;
  await chrome.sidePanel.open({ tabId: tab.id });
  let text = "";
  let title = tab.title || "";
  let url = tab.url || "";
  try {
    const [injected] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: () => ({
        text: window.getSelection ? window.getSelection().toString() : "",
        title: document.title,
        url: location.href,
      }),
    });
    if (injected?.result) {
      text = injected.result.text || "";
      title = injected.result.title || title;
      url = injected.result.url || url;
    }
  } catch {
    // Restricted pages (web store, some PDFs). The right-click path still has the selection.
  }
  broadcast(payloadFrom(text, title, url));
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId !== MENU_ID || !tab?.id) return;
  chrome.sidePanel.open({ tabId: tab.id }).catch(() => {});
  broadcast(payloadFrom(info.selectionText, tab.title, info.pageUrl || tab.url));
});

chrome.runtime.onMessage.addListener((message, sender) => {
  if (message?.type !== "lookup" || !sender.tab?.id) return;
  chrome.sidePanel.open({ tabId: sender.tab.id }).catch(() => {});
  broadcast(payloadFrom(message.text, message.title || sender.tab.title, message.url || sender.tab.url));
});
