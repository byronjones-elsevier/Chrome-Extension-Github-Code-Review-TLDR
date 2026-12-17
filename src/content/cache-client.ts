import type { CachedExplanation, ExplainCache } from "../ai/orchestrator";
import type { CacheGetResponse } from "../shared/messages";

const CHUNK = 1000;

function chunks<T>(items: T[]): T[][] {
  const result: T[][] = [];
  for (let i = 0; i < items.length; i += CHUNK) result.push(items.slice(i, i + CHUNK));
  return result;
}

/**
 * The explanation cache lives in the worker (extension origin); this asks it by
 * hash, at most 1,000 keys per message. A failure is a miss.
 */
export const cacheClient: ExplainCache = {
  async get(keys) {
    const found: Record<string, CachedExplanation> = {};
    for (const part of chunks(keys)) {
      try {
        const reply = (await chrome.runtime.sendMessage({ type: "cacheGet", keys: part })) as
          CacheGetResponse | undefined;
        if (reply?.ok === true) Object.assign(found, reply.entries);
      } catch {
        // A failed lookup is a miss.
      }
    }
    return found;
  },
  async put(entries) {
    for (const part of chunks(Object.entries(entries))) {
      try {
        await chrome.runtime.sendMessage({ type: "cachePut", entries: Object.fromEntries(part) });
      } catch {
        // A cache that cannot be written only costs a repeat request.
      }
    }
  },
};
