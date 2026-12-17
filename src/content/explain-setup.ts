import {
  planExplanations,
  type ExplainController,
  runPlan,
  type ExplainConfig,
  type ExplainDeps,
} from "../ai/orchestrator";
import type { PullRoute } from "../shared/route";
import { cacheClient } from "./cache-client";
import { createLlmClient } from "./llm-client";
import { requestProviders } from "./providers-client";
import { requestPageSettings } from "./settings-client";

/** Builds the controller for the active provider, or null when none is set up. */
export async function createExplainController(
  route: PullRoute,
  title: string,
): Promise<ExplainController | null> {
  const providers = await requestProviders();
  const active = providers?.active;
  if (active === null || active === undefined) return null;
  const settings = await requestPageSettings();
  const config: ExplainConfig = {
    providerKind: active.kind,
    model: active.model,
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
    confirmAboveTokens: settings.privacy.confirmAboveTokens,
    plan: (sections) => planExplanations(sections, config, deps),
    run: (plan, signal, events) => runPlan(plan, config, deps, events, signal),
    close: client.close,
  };
}
