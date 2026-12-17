import type { CachedExplanation, ExplainCache } from "../ai/orchestrator";
import type { CacheGetResponse } from "../shared/messages";

/** The explanation cache lives in the worker (extension origin); this asks it by hash. A failure is a miss. */
export const cacheClient: ExplainCache = {
  async get(keys) {
    if (keys.length === 0) return {};
    try {
      const reply = (await chrome.runtime.sendMessage({ type: "cacheGet", keys })) as
        CacheGetResponse | undefined;
      return reply?.ok === true ? (reply.entries as Record<string, CachedExplanation>) : {};
    } catch {
      return {};
    }
  },
  async put(entries) {
    try {
      await chrome.runtime.sendMessage({ type: "cachePut", entries });
    } catch {
      // A cache that cannot be written only costs a repeat request.
    }
  },
};
