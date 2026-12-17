import type { SettingsResponse } from "../shared/messages";
import { DEFAULT_PAGE_SETTINGS, type PageSettings } from "../shared/page-settings";

/**
 * Asks the service worker for the filter and context settings. The content
 * script cannot read `storage.local` (it is restricted to trusted contexts), and
 * on any failure the defaults apply so the dialog still works.
 */
export async function requestPageSettings(): Promise<PageSettings> {
  return (await loadPageSettings()) ?? DEFAULT_PAGE_SETTINGS;
}

/**
 * The settings as the worker holds them, or null when they could not be loaded.
 * Anything that sends code must use this, never the display defaults, so a
 * failed load cannot drop the owner's excludes or title choice.
 */
export async function loadPageSettings(): Promise<PageSettings | null> {
  try {
    const response = (await chrome.runtime.sendMessage({ type: "settings" })) as
      SettingsResponse | undefined;
    return response?.ok === true ? response.settings : null;
  } catch {
    return null;
  }
}
