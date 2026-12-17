import { failureReply, handleAdminMessage } from "./admin";
import { log } from "../shared/log";
import { createCache, indexedDbStore } from "./cache";
import { attachLlmPort } from "./explain";
import { handleMessage } from "./handle-message";
import { chromeAreas } from "../shared/storage";

// Keys live in `storage.local`, which only extension pages and this worker may
// read, so a content script can never see them (REQ-SEC-4). Page code asks the
// worker for the settings it needs instead of reading storage. If the browser
// cannot apply the restriction, persistent keys are refused (fail closed).
let restricted: Promise<boolean> = Promise.resolve(false);
function restrictStorage(): Promise<boolean> {
  restricted = chrome.storage.local.setAccessLevel({ accessLevel: "TRUSTED_CONTEXTS" }).then(
    () => true,
    () => {
      log("warn", "storage_unrestricted");
      return false;
    },
  );
  return restricted;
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
  storageRestricted: () => restricted,
  cache: createCache(indexedDbStore()),
};

chrome.runtime.onConnect.addListener((port) =>
  attachLlmPort(port, {
    extensionId: deps.extensionId,
    areas: deps.areas,
    hasPermission: deps.hasPermission,
  }),
);

// The content script cannot read the diff itself: GitHub redirects it to a host
// without CORS headers (REQ-PAGE-4), so the worker fetches it.
chrome.runtime.onMessage.addListener((message: unknown, sender, sendResponse) => {
  const pending =
    handleMessage(message, sender, chrome.runtime.id) ?? handleAdminMessage(message, sender, deps);
  if (pending === null) return false;
  void pending.then(sendResponse, () => {
    log("warn", "handler_failed");
    sendResponse(failureReply());
  });
  return true;
});
