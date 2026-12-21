import { forgeById } from "../shared/forges";
import {
  planExplanations,
  previewRequests,
  type ExplainController,
  pullContextOf,
  runPlan,
  synthesize,
  type ExplainConfig,
  type ExplainDeps,
} from "../ai/orchestrator";
import type { PullRoute } from "../shared/route";
import { readDescription } from "./description";
import { cacheClient } from "./cache-client";
import { endConsent, requestConsent, sendConsent } from "./consent-client";
import { builtinCode, resolveLanguage } from "../shared/languages";
import { createBuiltinClient } from "./builtin-client";
import { createLlmClient } from "./llm-client";
import { requestProviders } from "./providers-client";
import { loadPageSettings } from "./settings-client";

/** Builds the controller for the active provider, or null when none is set up. Throws when the settings cannot be loaded. */
export async function createExplainController(
  route: PullRoute,
  title: string | undefined,
  dialogId: string,
): Promise<ExplainController | null> {
  const providers = await requestProviders();
  const active = providers?.active;
  if (active === null || active === undefined) return null;
  // Code is only ever sent under the owner's real privacy settings, never display defaults.
  const settings = await loadPageSettings();
  if (settings === null) throw new Error("settings unavailable");
  const builtin = active.kind === "chrome-builtin";
  const config: ExplainConfig = {
    providerId: active.id,
    providerKind: active.kind,
    providerHost: active.host,
    model: active.model,
    maxOutputTokens: active.maxOutputTokens,
    language: resolveLanguage(settings.explain.language),
    detail: settings.explain.detail,
    rankByPriority: settings.explain.rankByPriority,
    overview: settings.explain.overview,
    redactSecrets: settings.privacy.redactSecrets,
    excludeGlobs: settings.privacy.excludeGlobs,
    maxSectionsPerRun: settings.limits.maxSectionsPerRun,
    // A small on-device model answers fewer sections per request more reliably.
    ...(builtin ? { maxSectionsPerRequest: settings.limits.builtinSectionsPerRequest } : {}),
    maxInputTokensPerRequest: settings.limits.maxInputTokensPerRequest,
    // One local model answers one request at a time; more only queue and time out.
    concurrency: builtin ? 1 : settings.limits.concurrency,
    title: settings.privacy.includePrTitle ? title : undefined,
    description: settings.privacy.includePrDescription ? await readDescription(route) : undefined,
  };
  const repo = forgeById(route.forge)?.consentId(route) ?? `${route.owner}/${route.repo}`;
  const client = builtin
    ? createBuiltinClient(settings.limits.requestTimeoutMs, undefined, builtinCode(config.language))
    : createLlmClient(active.id, active.endpoint, repo, dialogId);
  const deps: ExplainDeps = { explain: client.explain, cache: cacheClient };
  return {
    label: `${active.name} (${active.model})`,
    rankByPriority: settings.explain.rankByPriority,
    pullContext: pullContextOf(config, {
      title: settings.privacy.includePrTitle,
      description: settings.privacy.includePrDescription,
    }),
    providerName: active.name,
    host: active.host,
    repo,
    redactSecrets: settings.privacy.redactSecrets,
    preview: (plan) => previewRequests(plan, config),
    // Nothing leaves the device with the built-in model, so there is nothing to approve.
    consent: () =>
      builtin ? Promise.resolve({ state: "granted" as const }) : requestConsent(repo, dialogId),
    grant: (decision) => (builtin ? Promise.resolve(true) : sendConsent(repo, dialogId, decision)),
    endOnce: () => {
      if (!builtin) endConsent(repo, dialogId);
    },
    confirmAboveTokens: settings.privacy.confirmAboveTokens,
    requestTimeoutMs: settings.limits.requestTimeoutMs,
    plan: (sections, redacted) => planExplanations(sections, config, deps, redacted),
    run: (plan, signal, events) => runPlan(plan, config, deps, events, signal),
    overview: settings.explain.overview,
    synthesize: (inputs, signal, cachedOnly) =>
      synthesize(inputs, config, deps, signal, cachedOnly),
    close: client.close,
  };
}
