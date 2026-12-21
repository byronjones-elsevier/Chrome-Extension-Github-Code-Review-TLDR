import { FORGES, type Forge } from "../shared/forges";

/** The few `chrome.permissions` and `chrome.scripting` calls the sync needs, so it can be tested. */
export interface SitesApi {
  contains(pattern: string): Promise<boolean>;
  registeredIds(): Promise<string[]>;
  register(script: {
    id: string;
    matches: string[];
    js: string[];
    runAt: "document_idle";
    persistAcrossSessions: boolean;
  }): Promise<void>;
  unregister(ids: string[]): Promise<void>;
}

export const scriptId = (forge: Forge): string => `gfd-${forge.id}`;

/**
 * Makes the content script run on exactly the optional sites the user has allowed
 * (ENGINEERING.md D-20): registered when the permission is held, removed when it
 * is not. Safe to call at any time and as often as needed.
 */
export async function syncSites(
  api: SitesApi,
  contentScript: string,
  forges: readonly Forge[] = FORGES,
): Promise<void> {
  const registered = new Set(await api.registeredIds());
  const remove: string[] = [];
  for (const forge of forges.filter((item) => item.optional)) {
    const id = scriptId(forge);
    const allowed = await api.contains(forge.originPattern);
    if (allowed && !registered.has(id)) {
      await api.register({
        id,
        matches: [forge.contentMatch],
        js: [contentScript],
        runAt: "document_idle",
        persistAcrossSessions: true,
      });
    } else if (!allowed && registered.has(id)) {
      remove.push(id);
    }
  }
  if (remove.length > 0) await api.unregister(remove);
}

/** The real browser calls behind `SitesApi`. */
export function chromeSitesApi(): SitesApi {
  return {
    contains: (pattern) => chrome.permissions.contains({ origins: [pattern] }),
    registeredIds: async () =>
      (await chrome.scripting.getRegisteredContentScripts()).map((s) => s.id),
    register: (script) => chrome.scripting.registerContentScripts([script]),
    unregister: (ids) => chrome.scripting.unregisterContentScripts({ ids }),
  };
}
