import { handleAdminMessage } from "./admin";
import { handleMessage } from "./handle-message";
import { chromeAreas } from "../shared/storage";

// Keys live in `storage.local`, which only extension pages and this worker may
// read, so a content script can never see them (REQ-SEC-4). Page code asks the
// worker for the settings it needs instead of reading storage.
async function restrictStorage(): Promise<void> {
  await chrome.storage.local.setAccessLevel({ accessLevel: "TRUSTED_CONTEXTS" });
}
chrome.runtime.onInstalled.addListener(() => void restrictStorage());
chrome.runtime.onStartup.addListener(() => void restrictStorage());
void restrictStorage();

// Clicking the toolbar icon opens the settings page (manifest `action`).
chrome.action.onClicked.addListener(() => {
  void chrome.runtime.openOptionsPage();
});

const deps = {
  extensionId: chrome.runtime.id,
  optionsUrl: chrome.runtime.getURL("options.html"),
  areas: chromeAreas(),
  hasPermission: (pattern: string): Promise<boolean> =>
    chrome.permissions.contains({ origins: [pattern] }),
};

// The content script cannot read the diff itself: GitHub redirects it to a host
// without CORS headers (REQ-PAGE-4), so the worker fetches it.
chrome.runtime.onMessage.addListener((message: unknown, sender, sendResponse) => {
  const pending =
    handleMessage(message, sender, chrome.runtime.id) ?? handleAdminMessage(message, sender, deps);
  if (pending === null) return false;
  void pending.then(sendResponse);
  return true;
});
