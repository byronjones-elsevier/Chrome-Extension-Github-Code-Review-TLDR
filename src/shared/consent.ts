import type { AreaLike, Areas } from "./storage";

/** What the owner decided for one repository (section 3.1). */
export type RepoDecision = "allow" | "deny";

const CONSENT_KEY = "repoConsent";
const ONCE_KEY = "onceGrants";
/** A "Send once" grant lapses after this long even if the dialog is never closed cleanly. */
export const ONCE_TTL_MS = 15 * 60 * 1000;

export type ConsentMode = "ask" | "allow" | "deny";

/** The state the worker enforces and the dialog acts on. */
export type ConsentState =
  { state: "granted" } | { state: "ask" } | { state: "denied"; reason: "settings" | "repository" };

/** `owner/repo`, lowercased, or null when it is not a valid repository name. */
export function repoKey(repo: string): string | null {
  return /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repo) ? repo.toLowerCase() : null;
}

async function readRecord(area: AreaLike, key: string): Promise<Record<string, unknown>> {
  const value = (await area.get(key))[key];
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

export async function loadRepoConsent(areas: Areas): Promise<Record<string, RepoDecision>> {
  const record = await readRecord(areas.local, CONSENT_KEY);
  const result: Record<string, RepoDecision> = {};
  for (const [repo, value] of Object.entries(record)) {
    if ((value === "allow" || value === "deny") && repoKey(repo) === repo) result[repo] = value;
  }
  return result;
}

// Writes are queued so two quick changes cannot overwrite each other.
let queue: Promise<unknown> = Promise.resolve();
function serialize<T>(task: () => Promise<T>): Promise<T> {
  const next = queue.then(task, task);
  queue = next.catch(() => undefined);
  return next;
}

export function setRepoConsent(areas: Areas, repo: string, decision: RepoDecision): Promise<void> {
  const key = repoKey(repo);
  if (key === null) return Promise.reject(new Error("repository"));
  return serialize(async () => {
    const current = await loadRepoConsent(areas);
    await areas.local.set({ [CONSENT_KEY]: { ...current, [key]: decision } });
  });
}

export function removeRepoConsent(areas: Areas, repo: string): Promise<void> {
  return serialize(async () => {
    const current = await loadRepoConsent(areas);
    delete current[repo.toLowerCase()];
    await areas.local.set({ [CONSENT_KEY]: current });
  });
}

async function liveGrants(areas: Areas, now: number): Promise<Record<string, number>> {
  const record = await readRecord(areas.session, ONCE_KEY);
  const grants: Record<string, number> = {};
  for (const [repo, expires] of Object.entries(record)) {
    if (typeof expires === "number" && expires > now) grants[repo] = expires;
  }
  return grants;
}

/** Identifies one open dialog: the sender's tab plus the dialog's own random id. */
export function dialogScope(tabId: number | undefined, dialogId: string): string | null {
  return tabId !== undefined && /^[A-Za-z0-9-]{8,64}$/.test(dialogId)
    ? `${tabId}:${dialogId}`
    : null;
}

function grantKey(scope: string, repo: string): string | null {
  const key = repoKey(repo);
  return key === null ? null : `${scope}|${key}`;
}

/**
 * "Send once": allowed for this repository in one dialog (`scope`) until that
 * dialog ends it or the grant lapses. Another tab or dialog is not covered.
 */
export function grantOnce(
  areas: Areas,
  scope: string,
  repo: string,
  now: number = Date.now(),
): Promise<void> {
  const key = grantKey(scope, repo);
  if (key === null) return Promise.reject(new Error("repository"));
  return serialize(async () => {
    const grants = await liveGrants(areas, now);
    await areas.session.set({ [ONCE_KEY]: { ...grants, [key]: now + ONCE_TTL_MS } });
  });
}

export function endOnce(
  areas: Areas,
  scope: string,
  repo: string,
  now: number = Date.now(),
): Promise<void> {
  return serialize(async () => {
    const grants = await liveGrants(areas, now);
    const key = grantKey(scope, repo);
    if (key !== null) delete grants[key];
    await areas.session.set({ [ONCE_KEY]: grants });
  });
}

/**
 * Whether code from `repo` may be sent now. Settings "allow" and "deny" apply to
 * every repository; under "ask" a repository decision or a live one-time grant
 * for this dialog (`scope`) decides, and without either the user must be asked
 * (REQ-SEC-1, section 7.2).
 */
export async function consentFor(
  areas: Areas,
  mode: ConsentMode,
  repo: string,
  scope: string | null,
  now: number = Date.now(),
): Promise<ConsentState> {
  if (mode === "allow") return { state: "granted" };
  if (mode === "deny") return { state: "denied", reason: "settings" };
  const key = repoKey(repo);
  if (key === null) return { state: "denied", reason: "repository" };
  const decision = (await loadRepoConsent(areas))[key];
  if (decision === "deny") return { state: "denied", reason: "repository" };
  if (decision === "allow") return { state: "granted" };
  const grant = scope === null ? null : grantKey(scope, repo);
  return grant !== null && (await liveGrants(areas, now))[grant] !== undefined
    ? { state: "granted" }
    : { state: "ask" };
}
