import { parseSettings, type Provider, type ParsedSettings, type Settings } from "./settings";

/** The part of a `chrome.storage` area used here, so tests can fake it. */
export interface AreaLike {
  get(key: string): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
}

export interface Areas {
  local: AreaLike;
  session: AreaLike;
}

const SETTINGS_KEY = "settings";
const SECRETS_KEY = "secrets";

type Secrets = Record<string, string>;

export async function loadSettings(areas: Areas): Promise<ParsedSettings> {
  const stored = await areas.local.get(SETTINGS_KEY);
  return parseSettings(stored[SETTINGS_KEY]);
}

export async function saveSettings(areas: Areas, settings: Settings): Promise<void> {
  await areas.local.set({ [SETTINGS_KEY]: settings });
}

async function readSecrets(area: AreaLike): Promise<Secrets> {
  const stored = (await area.get(SECRETS_KEY))[SECRETS_KEY];
  if (typeof stored !== "object" || stored === null || Array.isArray(stored)) return {};
  return Object.fromEntries(
    Object.entries(stored as Record<string, unknown>).filter(
      (entry): entry is [string, string] => typeof entry[1] === "string",
    ),
  );
}

async function writeSecrets(area: AreaLike, secrets: Secrets): Promise<void> {
  await area.set({ [SECRETS_KEY]: secrets });
}

function areaFor(areas: Areas, persistence: Provider["keyPersistence"]): AreaLike {
  return persistence === "persistent" ? areas.local : areas.session;
}

/** Reads a provider's key from the area its persistence names (REQ-SEC-5). Worker only. */
export async function readKey(areas: Areas, provider: Provider): Promise<string | undefined> {
  const secrets = await readSecrets(areaFor(areas, provider.keyPersistence));
  const key = secrets[provider.id];
  return key === undefined || key === "" ? undefined : key;
}

/** Key mutations run one at a time so concurrent messages cannot overwrite each other (REQ-SEC-4). */
let queue: Promise<unknown> = Promise.resolve();
function serialize<T>(task: () => Promise<T>): Promise<T> {
  const run = queue.then(task, task);
  queue = run.catch(() => undefined);
  return run;
}

async function removeFrom(area: AreaLike, providerId: string): Promise<void> {
  const secrets = await readSecrets(area);
  if (providerId in secrets) {
    delete secrets[providerId];
    await writeSecrets(area, secrets);
  }
}

/**
 * Stores a key in the area for `persistence`, then removes any copy in the
 * other area, so a failed write keeps the old key. With `key` undefined the
 * existing key moves to the new area.
 */
export function storeKey(
  areas: Areas,
  providerId: string,
  persistence: Provider["keyPersistence"],
  key?: string,
): Promise<void> {
  return serialize(async () => {
    const target = areaFor(areas, persistence);
    const other = persistence === "persistent" ? areas.session : areas.local;
    const value =
      key ?? (await readSecrets(other))[providerId] ?? (await readSecrets(target))[providerId];
    if (value === undefined || value === "") return;
    await writeSecrets(target, { ...(await readSecrets(target)), [providerId]: value });
    await removeFrom(other, providerId);
  });
}

export function deleteKey(areas: Areas, providerId: string): Promise<void> {
  return serialize(async () => {
    await removeFrom(areas.local, providerId);
    await removeFrom(areas.session, providerId);
  });
}

/** Which providers have a stored key. Reveals no key material. */
export async function keyStatus(areas: Areas): Promise<Record<string, boolean>> {
  const status: Record<string, boolean> = {};
  for (const area of [areas.local, areas.session]) {
    for (const [id, value] of Object.entries(await readSecrets(area))) {
      if (value !== "") status[id] = true;
    }
  }
  return status;
}

/** Wraps the browser's storage areas. */
export function chromeAreas(): Areas {
  return { local: chrome.storage.local, session: chrome.storage.session };
}
