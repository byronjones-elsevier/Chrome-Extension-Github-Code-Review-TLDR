import type { Section } from "../core/blocks";
import type { DiffLine } from "../core/diff-parse";
import { sha256Hex } from "../core/hash";
import { isExcluded } from "../core/glob";
import { redactLines } from "../core/redact";
import { buildSystemPrompt, buildUserPrompt, PROMPT_VERSION, type PromptItem } from "./prompt";
import { parseExplanations, type ExplanationCategory } from "./schema";

/** Tokens added to every request for the system prompt and framing (section 5.6). */
export const REQUEST_OVERHEAD_TOKENS = 400;
const TRUNCATION_MARKER = "[... truncated ...]";

export type SectionState =
  | { kind: "pending" }
  | { kind: "done"; summary: string; category: ExplanationCategory }
  | { kind: "failed"; message: string }
  | { kind: "skipped"; reason: "limit" | "excluded" };

export interface CachedExplanation {
  summary: string;
  category: ExplanationCategory;
}

export interface ExplainCache {
  get(keys: string[]): Promise<Record<string, CachedExplanation>>;
  put(entries: Record<string, CachedExplanation>): Promise<void>;
}

export type ExplainReply =
  { ok: true; result: unknown } | { ok: false; error: { code: string; message: string } };

export interface ExplainDeps {
  /** Sends one request through the service worker. Never throws; a failure is a reply. */
  explain(request: { system: string; user: string }, signal: AbortSignal): Promise<ExplainReply>;
  cache: ExplainCache;
}

export interface ExplainConfig {
  providerKind: string;
  model: string;
  language: string;
  detail: "brief" | "standard";
  redactSecrets: boolean;
  excludeGlobs: readonly string[];
  maxSectionsPerRun: number;
  maxInputTokensPerRequest: number;
  concurrency: number;
  /** The pull request title, or undefined when it should not be sent. */
  title?: string | undefined;
}

interface Item {
  key: string;
  id: string;
  cacheKey: string;
  path: string;
  diff: string;
  tokens: number;
}

interface Batch {
  items: Item[];
  tokens: number;
}

export interface ExplainPlan {
  /** The state of every planned section, keyed by `Section.key`. */
  states: Map<string, SectionState>;
  batches: Batch[];
  estimate: { tokens: number; requests: number; sections: number };
}

export interface RunEvents {
  onState(key: string, state: SectionState): void;
  onProgress(done: number, total: number): void;
}

const estimateTokens = (text: string): number => Math.ceil(text.length / 4);

function diffText(lines: readonly DiffLine[], redact: boolean): string {
  const texts = lines.map((line) => line.text);
  const safe = redact ? redactLines(texts) : texts;
  return lines
    .map(
      (line, i) => `${line.kind === "add" ? "+" : line.kind === "del" ? "-" : " "}${safe[i] ?? ""}`,
    )
    .join("\n");
}

function truncate(diff: string, maxTokens: number): string {
  if (estimateTokens(diff) <= maxTokens) return diff;
  const budget = Math.max(0, maxTokens * 4 - TRUNCATION_MARKER.length - 1);
  const kept = diff.slice(0, budget);
  const cut = kept.lastIndexOf("\n");
  return `${cut > 0 ? kept.slice(0, cut) : kept}\n${TRUNCATION_MARKER}`;
}

/** Packs consecutive items of one file into requests under the token budget (section 5.6). */
function pack(items: Item[], maxTokens: number): Batch[] {
  const batches: Batch[] = [];
  let current: Batch | null = null;
  for (const item of items) {
    const fits =
      current !== null &&
      current.items[0]?.path === item.path &&
      current.tokens + item.tokens <= maxTokens;
    if (current !== null && fits) {
      current.items.push(item);
      current.tokens += item.tokens;
    } else {
      current = { items: [item], tokens: REQUEST_OVERHEAD_TOKENS + item.tokens };
      batches.push(current);
    }
  }
  return batches;
}

/**
 * Builds the plan for a set of sections: excluded files are skipped, cached
 * explanations are reused, the run limit is applied, and the rest is batched
 * (REQ-AI-6, REQ-AI-7, REQ-AI-8, REQ-SEC-3).
 */
export async function planExplanations(
  sections: readonly Section[],
  config: ExplainConfig,
  deps: ExplainDeps,
): Promise<ExplainPlan> {
  const states = new Map<string, SectionState>();
  const items: Item[] = [];
  const itemBudget = Math.max(1, config.maxInputTokensPerRequest - REQUEST_OVERHEAD_TOKENS);
  for (const section of sections) {
    if (isExcluded(section.filePath, config.excludeGlobs)) {
      states.set(section.key, { kind: "skipped", reason: "excluded" });
      continue;
    }
    const full = diffText(section.lines, config.redactSecrets);
    const diff = truncate(full, itemBudget);
    const first = section.blocks[0];
    const id = (await sha256Hex(`${section.filePath}\0${first?.start ?? 0}\0${full}`)).slice(0, 16);
    const cacheKey = await sha256Hex(
      [
        config.providerKind,
        config.model,
        PROMPT_VERSION,
        config.language,
        config.detail,
        full,
      ].join("|"),
    );
    items.push({
      key: section.key,
      id,
      cacheKey,
      path: section.filePath,
      diff,
      tokens: estimateTokens(diff),
    });
  }

  const cached = await deps.cache.get([...new Set(items.map((item) => item.cacheKey))]);
  const todo: Item[] = [];
  for (const item of items) {
    const hit = cached[item.cacheKey];
    if (hit !== undefined) {
      states.set(item.key, { kind: "done", summary: hit.summary, category: hit.category });
    } else {
      todo.push(item);
    }
  }
  const run = todo.slice(0, config.maxSectionsPerRun);
  for (const item of todo.slice(config.maxSectionsPerRun)) {
    states.set(item.key, { kind: "skipped", reason: "limit" });
  }
  for (const item of run) states.set(item.key, { kind: "pending" });
  const batches = pack(run, config.maxInputTokensPerRequest);
  return {
    states,
    batches,
    estimate: {
      tokens: batches.reduce((sum, batch) => sum + batch.tokens, 0),
      requests: batches.length,
      sections: run.length,
    },
  };
}

/**
 * Runs a plan: bounded concurrency, one repair retry for missing or invalid
 * explanations, results cached as they arrive. Cancelling leaves unfinished
 * sections pending (REQ-AI-5, REQ-AI-6).
 */
export async function runPlan(
  plan: ExplainPlan,
  config: ExplainConfig,
  deps: ExplainDeps,
  events: RunEvents,
  signal: AbortSignal,
): Promise<void> {
  const system = buildSystemPrompt(config);
  const total = plan.estimate.sections;
  let done = 0;
  const finish = (item: Item, state: SectionState): void => {
    plan.states.set(item.key, state);
    events.onState(item.key, state);
    done += 1;
    events.onProgress(done, total);
  };
  const fail = (items: Item[], message: string): void => {
    for (const item of items) finish(item, { kind: "failed", message });
  };
  events.onProgress(0, total);

  const ask = async (items: Item[], repair: boolean): Promise<ExplainReply> => {
    const prompt: PromptItem[] = items.map((item) => ({
      id: item.id,
      path: item.path,
      diff: item.diff,
    }));
    return deps.explain(
      { system, user: buildUserPrompt(prompt, { title: config.title, repair }) },
      signal,
    );
  };

  const runBatch = async (batch: Batch): Promise<void> => {
    let remaining = batch.items;
    for (const attempt of [false, true]) {
      if (signal.aborted || remaining.length === 0) return;
      const reply = await ask(remaining, attempt);
      if (signal.aborted) return;
      if (!reply.ok) {
        fail(remaining, reply.error.message);
        return;
      }
      const parsed = parseExplanations(
        reply.result,
        remaining.map((item) => item.id),
      );
      const fresh: Record<string, CachedExplanation> = {};
      for (const item of remaining) {
        const found = parsed.found.get(item.id);
        if (found === undefined) continue;
        const value = { summary: found.summary, category: found.category };
        fresh[item.cacheKey] = value;
        finish(item, { kind: "done", ...value });
      }
      if (Object.keys(fresh).length > 0) await deps.cache.put(fresh).catch(() => undefined);
      remaining = remaining.filter((item) => parsed.missing.includes(item.id));
    }
    fail(remaining, "Explanation unavailable.");
  };

  let next = 0;
  const worker = async (): Promise<void> => {
    while (!signal.aborted) {
      const batch = plan.batches[next++];
      if (batch === undefined) return;
      await runBatch(batch);
    }
  };
  const count = Math.max(1, Math.min(config.concurrency, plan.batches.length));
  await Promise.all(Array.from({ length: count }, worker));
}

/** What the dialog needs to plan and run explanations for the active provider. */
export interface ExplainController {
  /** "Provider name (model)", shown beside every explanation (REQ-AI-4). */
  label: string;
  confirmAboveTokens: number;
  plan(sections: Section[]): Promise<ExplainPlan>;
  run(plan: ExplainPlan, signal: AbortSignal, events: RunEvents): Promise<void>;
  close(): void;
}
