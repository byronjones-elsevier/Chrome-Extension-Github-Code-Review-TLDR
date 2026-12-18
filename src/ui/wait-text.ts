export interface WaitState {
  /** Requests sent and not yet answered. */
  inFlight: number;
  /** Requests sent so far, repair retries included. */
  sent: number;
  /** Requests planned; repair retries can push `sent` past it. */
  planned: number;
  /** Sections explained so far, and the number planned. */
  explained: number;
  sections: number;
  /** Milliseconds the longest-waiting request has been open. */
  elapsedMs: number;
  /** The per-request timeout from settings. */
  timeoutMs: number;
}

const seconds = (ms: number): number => Math.floor(ms / 1000);

/** The line shown while a slow model has not answered yet. */
export function waitText(label: string, state: WaitState): string {
  const requests = `${state.inFlight} ${state.inFlight === 1 ? "request" : "requests"}`;
  const total = Math.max(state.planned, state.sent);
  return `Waiting for ${label}: ${requests} open (${state.sent} of ${total} sent), ${seconds(state.elapsedMs)} s so far; ${state.explained} of ${state.sections} sections explained. Each request times out after ${seconds(state.timeoutMs)} s.`;
}
