import type { AckResponse, ConsentStatusResponse } from "../shared/messages";
import type { ConsentState } from "../shared/consent";

/** Asks the worker whether code from a repository may be sent. Null when it cannot answer. */
export async function requestConsent(repo: string): Promise<ConsentState | null> {
  try {
    const reply = (await chrome.runtime.sendMessage({ type: "consentStatus", repo })) as
      ConsentStatusResponse | { ok: false } | undefined;
    if (reply === undefined || !reply.ok) return null;
    return reply.state === "denied"
      ? { state: "denied", reason: reply.reason }
      : { state: reply.state };
  } catch {
    return null;
  }
}

export async function sendConsent(repo: string, decision: "once" | "always"): Promise<boolean> {
  try {
    const reply = (await chrome.runtime.sendMessage({ type: "setConsent", repo, decision })) as
      AckResponse | undefined;
    return reply?.ok === true;
  } catch {
    return false;
  }
}

export function endConsent(repo: string): void {
  void chrome.runtime.sendMessage({ type: "endConsent", repo }).catch(() => undefined);
}
