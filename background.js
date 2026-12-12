// Clicking the toolbar icon opens the side panel. Right-click "TLDR selection" opens it with the highlighted text.

chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});

chrome.runtime.onInstalled.addListener(async (details) => {
  chrome.contextMenus.create({
    id: "tldr-selection",
    title: "TLDR selection",
    contexts: ["selection"]
  });
  if (details.reason === "install") {
    const { apiKey } = await chrome.storage.local.get("apiKey");
    if (!apiKey) chrome.runtime.openOptionsPage();
  }
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId !== "tldr-selection" || !info.selectionText) return;
  // open() must be called synchronously inside the user gesture
  chrome.sidePanel.open({ windowId: tab.windowId }).catch(() => {});
  chrome.storage.session.set({
    pendingSelection: {
      text: info.selectionText,
      title: tab?.title || "",
      url: tab?.url || "",
      at: Date.now()
    }
  });
});
