import { handleMessage } from "./handle-message";

// Clicking the toolbar icon opens the settings page (manifest `action`).
chrome.action.onClicked.addListener(() => {
  void chrome.runtime.openOptionsPage();
});

// The content script cannot read the diff itself: GitHub redirects it to a host
// without CORS headers (REQ-PAGE-4), so the worker fetches it.
chrome.runtime.onMessage.addListener((message: unknown, sender, sendResponse) => {
  const pending = handleMessage(message, sender, chrome.runtime.id);
  if (pending === null) return false;
  void pending.then(sendResponse);
  return true;
});
