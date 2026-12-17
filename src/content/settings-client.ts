import type { SettingsResponse } from "../shared/messages";
import { DEFAULT_PAGE_SETTINGS, type PageSettings } from "../shared/page-settings";

/**
 * Asks the service worker for the filter and context settings. The content
 * script cannot read `storage.local` (it is restricted to trusted contexts), and
 * on any failure the defaults apply so the dialog still works.
 */
export async function requestPageSettings(): Promise<PageSettings> {
  try {
    const response = (await chrome.runtime.sendMessage({ type: "settings" })) as
      SettingsResponse | undefined;
    return response?.ok === true ? response.settings : DEFAULT_PAGE_SETTINGS;
  } catch {
    return DEFAULT_PAGE_SETTINGS;
  }
}
