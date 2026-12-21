import { isSupportedPageUrl } from "../shared/forges";
import { siteAllowed } from "./sites";

export interface PresencePort {
  name: string;
  sender?: { id?: string | undefined; url?: string | undefined } | undefined;
  postMessage(message: unknown): void;
  disconnect(): void;
  onDisconnect: { addListener(listener: () => void): void };
}

/**
 * Keeps a line to every page on an optional site, so that when the user revokes the
 * site's permission each open page is told to remove its button and dialog
 * (ENGINEERING.md D-20). A content script cannot hear a permission change itself.
 */
export function createPresence(deps: {
  extensionId: string;
  hasPermission: (pattern: string) => Promise<boolean>;
}): { attach(port: PresencePort): void; recheck(): Promise<void> } {
  const ports = new Set<PresencePort>();

  async function verdict(port: PresencePort): Promise<void> {
    const allowed = await siteAllowed(port.sender?.url, deps.hasPermission);
    if (!ports.has(port)) return;
    try {
      port.postMessage({ type: allowed ? "allowed" : "revoked" });
      if (!allowed) {
        ports.delete(port);
        port.disconnect();
      }
    } catch {
      ports.delete(port);
    }
  }

  return {
    attach(port) {
      if (port.name !== "site") return;
      if (port.sender?.id !== deps.extensionId || !isSupportedPageUrl(port.sender.url)) return;
      ports.add(port);
      port.onDisconnect.addListener(() => ports.delete(port));
      void verdict(port);
    },
    async recheck() {
      await Promise.all([...ports].map(verdict));
    },
  };
}
