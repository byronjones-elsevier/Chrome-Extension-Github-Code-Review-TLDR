import type { CachedExplanation } from "../ai/orchestrator";

/** Maximum cached explanations; the least recently used are evicted (section 4.5). */
export const CACHE_MAX_ENTRIES = 5000;

interface Entry {
  value: CachedExplanation;
  lastUsed: number;
}

/** Storage behind the cache, so the policy can be tested without IndexedDB. */
export interface EntryStore {
  getMany(keys: string[]): Promise<Map<string, Entry>>;
  putMany(entries: Map<string, Entry>): Promise<void>;
  count(): Promise<number>;
  /** Keys of the `limit` least recently used entries. */
  oldest(limit: number): Promise<string[]>;
  deleteMany(keys: string[]): Promise<void>;
  clear(): Promise<void>;
}

export interface ExplanationCache {
  get(keys: string[]): Promise<Record<string, CachedExplanation>>;
  put(entries: Record<string, CachedExplanation>): Promise<void>;
  clear(): Promise<void>;
}

export function createCache(
  store: EntryStore,
  now: () => number = Date.now,
  max = CACHE_MAX_ENTRIES,
): ExplanationCache {
  // One operation at a time, so a lookup that touches entries cannot undo a clear.
  let queue: Promise<unknown> = Promise.resolve();
  const serialize = <T>(task: () => Promise<T>): Promise<T> => {
    const next = queue.then(task, task);
    queue = next.catch(() => undefined);
    return next;
  };
  const raw: ExplanationCache = {
    async get(keys) {
      const found = await store.getMany(keys);
      const touched = new Map<string, Entry>();
      const result: Record<string, CachedExplanation> = {};
      for (const [key, entry] of found) {
        result[key] = entry.value;
        touched.set(key, { value: entry.value, lastUsed: now() });
      }
      if (touched.size > 0) await store.putMany(touched);
      return result;
    },
    async put(entries) {
      const stamp = now();
      await store.putMany(
        new Map(
          Object.entries(entries).map(([key, value]) => [key, { value, lastUsed: stamp }] as const),
        ),
      );
      const excess = (await store.count()) - max;
      if (excess > 0) await store.deleteMany(await store.oldest(excess));
    },
    clear: () => store.clear(),
  };
  return {
    get: (keys) => serialize(() => raw.get(keys)),
    put: (entries) => serialize(() => raw.put(entries)),
    clear: () => serialize(() => raw.clear()),
  };
}

const DB_NAME = "focused-diff-cache";
const STORE = "explanations";

function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("indexeddb"));
  });
}

function done(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error("indexeddb"));
    tx.onabort = () => reject(tx.error ?? new Error("indexeddb"));
  });
}

let opened: Promise<IDBDatabase> | undefined;
function open(): Promise<IDBDatabase> {
  opened ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const store = req.result.createObjectStore(STORE);
      store.createIndex("lastUsed", "lastUsed");
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("indexeddb"));
  });
  return opened;
}

/** The IndexedDB store in the service worker's own origin, so only the extension can read or clear it. */
export function indexedDbStore(): EntryStore {
  return {
    async getMany(keys) {
      const db = await open();
      const store = db.transaction(STORE).objectStore(STORE);
      const found = new Map<string, Entry>();
      for (const key of keys) {
        const entry = (await request(store.get(key))) as Entry | undefined;
        if (entry !== undefined) found.set(key, entry);
      }
      return found;
    },
    async putMany(entries) {
      const db = await open();
      const tx = db.transaction(STORE, "readwrite");
      for (const [key, entry] of entries) tx.objectStore(STORE).put(entry, key);
      await done(tx);
    },
    async count() {
      const db = await open();
      return request(db.transaction(STORE).objectStore(STORE).count());
    },
    async oldest(limit) {
      const db = await open();
      const keys: string[] = [];
      const cursorReq = db.transaction(STORE).objectStore(STORE).index("lastUsed").openKeyCursor();
      await new Promise<void>((resolve, reject) => {
        cursorReq.onsuccess = () => {
          const cursor = cursorReq.result;
          if (cursor === null || keys.length >= limit) return resolve();
          keys.push(String(cursor.primaryKey));
          cursor.continue();
        };
        cursorReq.onerror = () => reject(cursorReq.error ?? new Error("indexeddb"));
      });
      return keys;
    },
    async deleteMany(keys) {
      const db = await open();
      const tx = db.transaction(STORE, "readwrite");
      for (const key of keys) tx.objectStore(STORE).delete(key);
      await done(tx);
    },
    async clear() {
      const db = await open();
      const tx = db.transaction(STORE, "readwrite");
      tx.objectStore(STORE).clear();
      await done(tx);
    },
  };
}
