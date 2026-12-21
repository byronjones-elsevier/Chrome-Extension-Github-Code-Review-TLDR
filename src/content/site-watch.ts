export interface WatchPort {
  onMessage: { addListener(listener: (message: unknown) => void): void };
  onDisconnect: { addListener(listener: () => void): void };
  disconnect(): void;
}

const RETRY_MS = 1000;
const MAX_RETRIES = 5;

/**
 * Keeps a line to the worker while this page is on an optional site. The worker
 * answers "revoked" when the user takes the site's permission away, and this page
 * then removes its button and dialog (ENGINEERING.md D-20). A content script cannot
 * hear a permission change itself. If the line drops, as when the worker restarts,
 * it is opened again, and the worker answers again.
 */
export function watchSite(
  onRevoked: () => void,
  connect: () => WatchPort = () => chrome.runtime.connect({ name: "site" }),
  schedule: (task: () => void, ms: number) => void = (task, ms) => void setTimeout(task, ms),
): () => void {
  let stopped = false;
  let current: WatchPort | null = null;
  let retries = 0;

  const open = (): void => {
    if (stopped) return;
    let port: WatchPort;
    try {
      port = connect();
    } catch {
      retry();
      return;
    }
    current = port;
    port.onMessage.addListener((message) => {
      const type = (message as { type?: unknown } | null)?.type;
      if (type === "allowed") retries = 0;
      if (type === "revoked" && !stopped) {
        stopped = true;
        onRevoked();
      }
    });
    port.onDisconnect.addListener(() => {
      current = null;
      retry();
    });
  };
  const retry = (): void => {
    if (stopped || retries >= MAX_RETRIES) return;
    retries += 1;
    schedule(open, RETRY_MS);
  };

  open();
  return () => {
    stopped = true;
    current?.disconnect();
  };
}
