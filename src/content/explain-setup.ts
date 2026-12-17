import {
  planExplanations,
  previewRequests,
  type ExplainController,
  runPlan,
  type ExplainConfig,
  type ExplainDeps,
} from "../ai/orchestrator";
import type { PullRoute } from "../shared/route";
import { cacheClient } from "./cache-client";
import { endConsent, requestConsent, sendConsent } from "./consent-client";
import { createLlmClient } from "./llm-client";
import { requestProviders } from "./providers-client";
import { loadPageSettings } from "./settings-client";

/** Builds the controller for the active provider, or null when none is set up. Throws when the settings cannot be loaded. */
export async function createExplainController(
  route: PullRoute,
  title: string,
): Promise<ExplainController | null> {
  const providers = await requestProviders();
  const active = providers?.active;
  if (active === null || active === undefined) return null;
  // Code is only ever sent under the owner's real privacy settings, never display defaults.
  const settings = await loadPageSettings();
  if (settings === null) throw new Error("settings unavailable");
  const config: ExplainConfig = {
    providerId: active.id,
    providerKind: active.kind,
    providerHost: active.host,
    model: active.model,
    maxOutputTokens: active.maxOutputTokens,
    language: settings.explain.language,
    detail: settings.explain.detail,
    redactSecrets: settings.privacy.redactSecrets,
    excludeGlobs: settings.privacy.excludeGlobs,
    maxSectionsPerRun: settings.limits.maxSectionsPerRun,
    maxInputTokensPerRequest: settings.limits.maxInputTokensPerRequest,
    concurrency: settings.limits.concurrency,
    title: settings.privacy.includePrTitle ? title : undefined,
  };
  const client = createLlmClient(active.id, `${route.owner}/${route.repo}`);
  const deps: ExplainDeps = { explain: client.explain, cache: cacheClient };
  return {
    label: `${active.name} (${active.model})`,
    providerName: active.name,
    host: active.host,
    repo: `${route.owner}/${route.repo}`,
    preview: (plan) => previewRequests(plan, config),
    consent: () => requestConsent(`${route.owner}/${route.repo}`),
    grant: (decision) => sendConsent(`${route.owner}/${route.repo}`, decision),
    endOnce: () => endConsent(`${route.owner}/${route.repo}`),
    confirmAboveTokens: settings.privacy.confirmAboveTokens,
    plan: (sections, redacted) => planExplanations(sections, config, deps, redacted),
    run: (plan, signal, events) => runPlan(plan, config, deps, events, signal),
    close: client.close,
  };
}
