import type { Section } from "../core/blocks";
import type { ConsentState } from "../shared/consent";
import type { DiffLine } from "../core/diff-parse";
import { isExcluded } from "../core/glob";
import { sha256Hex } from "../core/hash";
import { redactLines } from "../core/redact";
import { MAX_DESCRIPTION_CHARS } from "../shared/constants";
import {
  buildSynthesisSystemPrompt,
  buildSynthesisUserPrompt,
  buildSystemPrompt,
  buildUserPrompt,
  FRAGMENT_FIXED_CHARS,
  CACHE_KEY_VERSION,
  FRAMING_CHARS,
  PROMPT_VERSION,
  type PromptItem,
} from "./prompt";
import {
  parseExplanations,
  parseSynthesis,
  type ExplanationCategory,
  type SynthesisMode,
} from "./schema";

const TRUNCATION_MARKER = "[... truncated ...]";
/** Output tokens one explanation can take (summary, id, category, and JSON framing). */
const OUTPUT_TOKENS_PER_SECTION = 220;
/** Failures that will repeat for every request, so the rest of the run stops (section 8). */
const PROVIDER_WIDE = new Set([
  "auth",
  "no_permission",
  "site_not_allowed",
  "no_consent",
  "endpoint_changed",
  "no_provider",
  "extension_reloaded",
  "unavailable",
  "needs_download",
  "quota",
]);

export type SectionState =
  | { kind: "pending" }
  | {
      kind: "done";
      summary: string;
      category: ExplanationCategory;
      priority?: number;
      /** Why the second pass gave this priority. */
      reason?: string;
    }
  | { kind: "failed"; message: string }
  | { kind: "skipped"; reason: "limit" | "excluded" };

export interface CachedExplanation {
  summary: string;
  category: ExplanationCategory;
  /** Review priority 1 to 5, present only for explanations made with ranking on. */
  priority?: number | undefined;
}

export interface ExplainCache {
  get(keys: string[]): Promise<Record<string, CachedExplanation>>;
  put(entries: Record<string, CachedExplanation>): Promise<void>;
}

export type ExplainReply =
  | { ok: true; result: unknown }
  | { ok: false; error: { code: string; message: string }; detail?: string };

export interface ExplainDeps {
  /** Sends one request through the service worker. Never throws; a failure is a reply. */
  explain(
    request: { system: string; user: string; ranked?: boolean; synthesis?: SynthesisMode },
    signal: AbortSignal,
  ): Promise<ExplainReply>;
  cache: ExplainCache;
}

export interface ExplainConfig {
  providerId: string;
  providerKind: string;
  /** The provider's host, so two endpoints with the same model name never share cached text. */
  providerHost: string;
  model: string;
  /** The provider's output cap, which limits how many sections one request may ask for. */
  maxOutputTokens: number;
  language: string;
  detail: "brief" | "standard";
  redactSecrets: boolean;
  excludeGlobs: readonly string[];
  maxSectionsPerRun: number;
  /** The most sections one request may ask about, for a model that does best with few; unset means only the output budget limits it. */
  maxSectionsPerRequest?: number | undefined;
  maxInputTokensPerRequest: number;
  concurrency: number;
  /** Ask the model to rate each section's review priority from 1 to 5. */
  rankByPriority: boolean;
  /** Write a pull request overview, and re-rate the sections together when ranking, in a second request. */
  overview: boolean;
  /** The pull request title, or undefined when it should not be sent. */
  title?: string | undefined;
  /** The pull request description, or undefined when it should not be sent. */
  description?: string | undefined;
}

interface Item {
  key: string;
  id: string;
  cacheKey: string;
  path: string;
  /** The redacted, possibly truncated text that is actually sent. */
  diff: string;
  chars: number;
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

/** A request to the provider started or got its answer; lets the dialog show that a slow model is still working. */
export interface RequestEvent {
  phase: "start" | "end";
  /** Requests sent so far, repair retries included. */
  sent: number;
}

export interface RunEvents {
  onState(key: string, state: SectionState): void;
  onProgress(done: number, total: number): void;
  onRequest?(event: RequestEvent): void;
  /** A request failed and the worker kept its call and reply (the owner turned that on). */
  onFailureDetail?(message: string, detail: string): void;
}

/** Redacted text of the lines of a diff, keyed by line object (see `redactHunks`). */
export type RedactedLines = WeakMap<DiffLine, string>;

const tokensOf = (chars: number): number => Math.ceil(chars / 4);

/** What each request will carry from the pull request page, for the dialog to show (REQ-UI-9). */
export interface PullContext {
  /** The setting is on. */
  titleRequested: boolean;
  /** The title as sent (redacted), or undefined when off or not found. */
  title: string | undefined;
  descriptionRequested: boolean;
  /** The description as sent (cut, then redacted), or undefined when off or not found. */
  description: string | undefined;
  /** The description was longer than the limit and was cut. */
  descriptionCut: boolean;
}

export function pullContextOf(
  config: ExplainConfig,
  requested: { title: boolean; description: boolean },
): PullContext {
  return {
    titleRequested: requested.title,
    title: sentTitle(config),
    descriptionRequested: requested.description,
    description: sentDescription(config),
    descriptionCut: (config.description?.trim().length ?? 0) > MAX_DESCRIPTION_CHARS,
  };
}

/** The title as it will be sent: redacted like the code when redaction is on. */
function sentTitle(config: ExplainConfig): string | undefined {
  if (config.title === undefined || config.title === "") return undefined;
  return config.redactSecrets ? (redactLines([config.title])[0] ?? "") : config.title;
}

/** The description as it will be sent: cut to a fixed length, then redacted like the code. */
function sentDescription(config: ExplainConfig): string | undefined {
  const text = config.description?.trim();
  if (text === undefined || text === "") return undefined;
  const cut =
    text.length > MAX_DESCRIPTION_CHARS ? `${text.slice(0, MAX_DESCRIPTION_CHARS)}...` : text;
  return config.redactSecrets ? redactLines(cut.split("\n")).join("\n") : cut;
}

function diffText(
  lines: readonly DiffLine[],
  config: ExplainConfig,
  redacted: RedactedLines | undefined,
): string {
  const texts = lines.map((line) => line.text);
  const local = config.redactSecrets ? redactLines(texts) : texts;
  return lines
    .map((line, i) => {
      const text = config.redactSecrets
        ? (redacted?.get(line) ?? local[i] ?? "")
        : (texts[i] ?? "");
      return `${line.kind === "add" ? "+" : line.kind === "del" ? "-" : " "}${text}`;
    })
    .join("\n");
}

function truncate(diff: string, maxChars: number): string {
  if (diff.length <= maxChars) return diff;
  const budget = Math.max(0, maxChars - TRUNCATION_MARKER.length - 1);
  const kept = diff.slice(0, budget);
  const cut = kept.lastIndexOf("\n");
  return `${cut > 0 ? kept.slice(0, cut) : kept}\n${TRUNCATION_MARKER}`;
}

const fragmentChars = (path: string, diff: string): number =>
  FRAGMENT_FIXED_CHARS + path.length + diff.length;

/**
 * Packs consecutive items of one file into requests. A request holds the whole
 * prompt (system text, title, framing, and every section's fragment) within the
 * input budget, and no more sections than the output budget can answer.
 */
function pack(items: Item[], baseChars: number, config: ExplainConfig): Batch[] {
  const maxChars = config.maxInputTokensPerRequest * 4;
  const perBatch = Math.max(
    1,
    Math.min(
      Math.floor(config.maxOutputTokens / OUTPUT_TOKENS_PER_SECTION),
      config.maxSectionsPerRequest ?? Number.POSITIVE_INFINITY,
    ),
  );
  const groups: { items: Item[]; chars: number }[] = [];
  let current: { items: Item[]; chars: number } | null = null;
  for (const item of items) {
    const fits =
      current !== null &&
      current.items[0]?.path === item.path &&
      current.items.length < perBatch &&
      current.chars + item.chars <= maxChars;
    if (current !== null && fits) {
      current.items.push(item);
      current.chars += item.chars;
    } else {
      current = { items: [item], chars: baseChars + item.chars };
      groups.push(current);
    }
  }
  return groups.map((group) => ({ items: group.items, tokens: tokensOf(group.chars) }));
}

/**
 * Builds the plan for a set of sections: excluded files are skipped, cached
 * explanations are reused, the run limit is applied, and the rest is batched
 * (REQ-AI-6, REQ-AI-7, REQ-AI-8, REQ-SEC-3). `redacted` carries whole-hunk
 * redaction so a key block that starts outside a section is still masked.
 */
export async function planExplanations(
  sections: readonly Section[],
  config: ExplainConfig,
  deps: ExplainDeps,
  redacted?: RedactedLines,
): Promise<ExplainPlan> {
  const states = new Map<string, SectionState>();
  const items: Item[] = [];
  const title = sentTitle(config);
  const description = sentDescription(config);
  const baseChars =
    buildSystemPrompt(config).length +
    (title === undefined ? 0 : title.length) +
    (description === undefined ? 0 : description.length) +
    FRAMING_CHARS;
  for (const section of sections) {
    const excluded =
      isExcluded(section.filePath, config.excludeGlobs) ||
      (section.oldPath !== null && isExcluded(section.oldPath, config.excludeGlobs));
    if (excluded) {
      states.set(section.key, { kind: "skipped", reason: "excluded" });
      continue;
    }
    const full = diffText(section.lines, config, redacted);
    const room =
      config.maxInputTokensPerRequest * 4 -
      baseChars -
      FRAGMENT_FIXED_CHARS -
      section.filePath.length;
    const diff = truncate(full, Math.max(200, room));
    const first = section.blocks[0];
    const id = (await sha256Hex(`${section.filePath}\0${first?.start ?? 0}\0${full}`)).slice(0, 16);
    const cacheKey = await sha256Hex(
      [
        config.providerId,
        config.providerKind,
        config.providerHost,
        config.model,
        PROMPT_VERSION,
        CACHE_KEY_VERSION,
        config.language,
        config.detail,
        section.filePath,
        diff,
        // Only when sent, and labelled so a title and a description never collide: both go into
        // the prompt, so an explanation made with different ones must not be reused.
        ...(title === undefined ? [] : [`title:${title}`]),
        ...(description === undefined ? [] : [`description:${description}`]),
        // Entries made without ranking carry no priority, so a ranking run must not reuse them.
        ...(config.rankByPriority ? ["rank:1"] : []),
      ].join("\0"),
    );
    items.push({
      key: section.key,
      id,
      cacheKey,
      path: section.filePath,
      diff,
      chars: fragmentChars(section.filePath, diff),
    });
  }

  const cached = await deps.cache.get([...new Set(items.map((item) => item.cacheKey))]);
  const todo: Item[] = [];
  for (const item of items) {
    const hit = cached[item.cacheKey];
    if (hit !== undefined) {
      states.set(item.key, {
        kind: "done",
        summary: hit.summary,
        category: hit.category,
        ...(hit.priority === undefined ? {} : { priority: hit.priority }),
      });
    } else {
      todo.push(item);
    }
  }
  const run = todo.slice(0, config.maxSectionsPerRun);
  for (const item of todo.slice(config.maxSectionsPerRun)) {
    states.set(item.key, { kind: "skipped", reason: "limit" });
  }
  for (const item of run) states.set(item.key, { kind: "pending" });
  const batches = pack(run, baseChars, config);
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

function userPrompt(
  items: Item[],
  context: { title: string | undefined; description: string | undefined; language: string },
  repair: boolean,
): string {
  const prompt: PromptItem[] = items.map((item) => ({
    id: item.id,
    path: item.path,
    diff: item.diff,
  }));
  return buildUserPrompt(prompt, { ...context, repair });
}

/**
 * The exact request texts a plan will send, for "Preview payload" (section 7.2).
 * Already redacted and truncated, because the plan holds only what is sent.
 */
export function previewRequests(
  plan: ExplainPlan,
  config: ExplainConfig,
): { system: string; user: string }[] {
  const system = buildSystemPrompt(config);
  const context = {
    title: sentTitle(config),
    description: sentDescription(config),
    language: config.language,
  };
  return plan.batches.map((batch) => ({ system, user: userPrompt(batch.items, context, false) }));
}

/**
 * Runs a plan: bounded concurrency, one repair retry for missing, invalid, or
 * malformed output, results cached as they arrive, and no further requests
 * after a failure that every request would repeat. Cancelling leaves unfinished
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
  const context = {
    title: sentTitle(config),
    description: sentDescription(config),
    language: config.language,
  };
  const total = plan.estimate.sections;
  let done = 0;
  let halted: string | undefined;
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

  let sent = 0;
  const ask = async (items: Item[], repair: boolean): Promise<ExplainReply> => {
    sent += 1;
    events.onRequest?.({ phase: "start", sent });
    try {
      return await deps.explain(
        {
          system,
          user: userPrompt(items, context, repair),
          ...(config.rankByPriority ? { ranked: true } : {}),
        },
        signal,
      );
    } finally {
      events.onRequest?.({ phase: "end", sent });
    }
  };

  const runBatch = async (batch: Batch): Promise<void> => {
    let remaining = batch.items;
    for (const repair of [false, true]) {
      if (signal.aborted || remaining.length === 0) return;
      const reply = await ask(remaining, repair);
      if (signal.aborted) return;
      if (!reply.ok) {
        // Malformed output is worth one repair request; every other failure is final.
        if (reply.error.code === "bad_output" && !repair) continue;
        if (reply.detail !== undefined) events.onFailureDetail?.(reply.error.message, reply.detail);
        if (PROVIDER_WIDE.has(reply.error.code)) halted = reply.error.message;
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
        const value = {
          summary: found.summary,
          category: found.category,
          ...(config.rankByPriority && found.priority !== undefined
            ? { priority: found.priority }
            : {}),
        };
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
      if (halted !== undefined) fail(batch.items, halted);
      else await runBatch(batch);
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
  /** Whether explanations carry a review priority and the dialog can sort by it. */
  rankByPriority: boolean;
  /** The pull request title and description each request carries. */
  pullContext: PullContext;
  /** The per-request timeout, shown while a slow model has not answered. */
  requestTimeoutMs: number;
  providerName: string;
  host: string;
  /** `owner/repo` of the pull request. */
  repo: string;
  /** Whether the payload is redacted before sending; false means it carries the original code. */
  redactSecrets: boolean;
  plan(sections: Section[], redacted?: RedactedLines): Promise<ExplainPlan>;
  /** The request texts the plan would send, for the consent preview. */
  preview(plan: ExplainPlan): { system: string; user: string }[];
  /** Whether sending code from this repository is allowed, must be asked, or is refused. */
  consent(): Promise<ConsentState | null>;
  /** Records the owner's answer to the prompt. Resolves false when it could not be saved. */
  grant(decision: "once" | "always"): Promise<boolean>;
  /** Ends a "Send once" grant when the dialog closes. */
  endOnce(): void;
  run(plan: ExplainPlan, signal: AbortSignal, events: RunEvents): Promise<void>;
  /** Whether a second request writes an overview (and re-rates the sections when ranking). */
  overview: boolean;
  /** The second pass over finished summaries; `cachedOnly` never sends a request. */
  synthesize(
    inputs: SynthesisInput[],
    signal: AbortSignal,
    cachedOnly: boolean,
  ): Promise<SynthesisOutcome>;
  close(): void;
}

/** One finished section as the second pass sees it. `key` is the dialog's section key. */
export interface SynthesisInput {
  key: string;
  path: string;
  category: ExplanationCategory;
  summary: string;
  priority?: number | undefined;
}

export interface Synthesis {
  overview: string;
  /** New priority and reason by section key; a section the model skipped is absent. */
  ratings: Map<string, { priority: number; reason: string }>;
}

export type SynthesisOutcome =
  | { ok: true; value: Synthesis; cached: boolean }
  | { ok: false; message: string; detail?: string; unavailable?: boolean };

/**
 * The second pass (REQ-AI-10): one request with the finished summaries, never the
 * code, that writes the overview and, when ranking, rates every section against
 * the others. The result is cached like an explanation, with the JSON in
 * `summary`. A failure leaves the first-pass results as they are.
 */
export async function synthesize(
  inputs: readonly SynthesisInput[],
  config: ExplainConfig,
  deps: ExplainDeps,
  signal: AbortSignal,
  cachedOnly = false,
): Promise<SynthesisOutcome> {
  if (inputs.length === 0) return { ok: false, message: "Nothing to summarize." };
  const mode: SynthesisMode = config.rankByPriority ? "ranked" : "overview";
  // Stable ids per position, so the model never sees or invents the dialog's keys.
  const ids = inputs.map((_, index) => `s${index + 1}`);
  const title = sentTitle(config);
  const cacheKey = await sha256Hex(
    [
      config.providerId,
      config.providerKind,
      config.providerHost,
      config.model,
      PROMPT_VERSION,
      CACHE_KEY_VERSION,
      `synthesis:${mode}`,
      config.language,
      title ?? "",
      ...inputs.map((item) =>
        [item.path, item.category, item.priority ?? "", item.summary].join("\u0001"),
      ),
    ].join("\0"),
  );
  const toValue = (overview: string, list: { priority: number; reason: string }[]): Synthesis => ({
    overview,
    ratings: new Map(
      list.flatMap((rating, index) => {
        const key = inputs[index]?.key;
        return key === undefined ? [] : [[key, rating] as const];
      }),
    ),
  });
  const hit = (await deps.cache.get([cacheKey]))[cacheKey];
  if (hit !== undefined) {
    try {
      const stored = JSON.parse(hit.summary) as {
        overview?: unknown;
        ratings?: unknown;
      };
      if (
        typeof stored.overview === "string" &&
        Array.isArray(stored.ratings) &&
        stored.ratings.length === inputs.length
      ) {
        const list = (stored.ratings as ({ priority: number; reason: string } | null)[]).map(
          (rating) => rating ?? { priority: 0, reason: "" },
        );
        const value = toValue(stored.overview, list);
        for (const [key, rating] of [...value.ratings]) {
          if (rating.priority === 0) value.ratings.delete(key);
        }
        return { ok: true, value, cached: true };
      }
    } catch {
      // A damaged entry is treated as a miss.
    }
  }
  if (cachedOnly) return { ok: false, message: "No overview yet.", unavailable: true };

  const reply = await deps.explain(
    {
      system: buildSynthesisSystemPrompt({ language: config.language, mode }),
      user: buildSynthesisUserPrompt(
        inputs.map((item, index) => ({
          id: ids[index] ?? "",
          path: item.path,
          category: item.category,
          priority: item.priority,
          summary: item.summary,
        })),
        { title, language: config.language },
      ),
      synthesis: mode,
    },
    signal,
  );
  if (!reply.ok) {
    return {
      ok: false,
      message: reply.error.message,
      ...(reply.detail === undefined ? {} : { detail: reply.detail }),
    };
  }
  const parsed = parseSynthesis(reply.result, ids, mode);
  if (parsed === null) return { ok: false, message: "Overview unavailable." };
  const list = ids.map((id) => parsed.ratings.get(id) ?? { priority: 0, reason: "" });
  await deps.cache
    .put({
      [cacheKey]: {
        summary: JSON.stringify({ overview: parsed.overview, ratings: list }),
        category: "other",
      },
    })
    .catch(() => undefined);
  const value = toValue(parsed.overview, list);
  for (const [key, rating] of [...value.ratings]) {
    if (rating.priority === 0) value.ratings.delete(key);
  }
  return { ok: true, value, cached: false };
}
