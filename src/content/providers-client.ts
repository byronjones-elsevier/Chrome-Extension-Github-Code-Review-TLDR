import type { AckResponse, ProvidersResponse } from "../shared/messages";

/** Asks the service worker which providers exist and which is active. Returns null on failure. */
export async function requestProviders(): Promise<ProvidersResponse | null> {
  try {
    const response = (await chrome.runtime.sendMessage({ type: "providers" })) as
      ProvidersResponse | undefined;
    return response?.ok === true ? response : null;
  } catch {
    return null;
  }
}

/** Makes a provider the active one for the next run. */
export async function selectProvider(providerId: string): Promise<boolean> {
  try {
    const response = (await chrome.runtime.sendMessage({
      type: "setActiveProvider",
      providerId,
    })) as AckResponse | undefined;
    return response?.ok === true;
  } catch {
    return false;
  }
}
