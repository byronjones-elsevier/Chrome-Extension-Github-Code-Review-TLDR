import { OUTPUT_JSON_SCHEMA, RANKED_OUTPUT_JSON_SCHEMA, synthesisSchemaFor } from "../ai/schema";
import { BuiltinError, runBuiltin, type BuiltinApi } from "../shared/builtin-model";
import type { LlmClient } from "./llm-client";

/**
 * The same interface as the worker client, answered by Chrome's built-in model in
 * this page. Nothing is sent anywhere, so the worker, its consent check, and any
 * key or permission are not involved.
 */
export function createBuiltinClient(
  timeoutMs: number,
  api?: BuiltinApi,
  language = "en",
): LlmClient {
  return {
    async explain(request, signal) {
      try {
        const result = await runBuiltin(
          {
            system: request.system,
            user: request.user,
            schema:
              request.synthesis !== undefined
                ? synthesisSchemaFor(request.synthesis)
                : request.ranked === true
                  ? RANKED_OUTPUT_JSON_SCHEMA
                  : OUTPUT_JSON_SCHEMA,
            timeoutMs,
            language,
            signal,
          },
          api,
        );
        return { ok: true, result };
      } catch (error) {
        const failure =
          error instanceof BuiltinError
            ? error
            : new BuiltinError("bad_request", "The built-in model failed.");
        return { ok: false, error: { code: failure.code, message: failure.message } };
      }
    },
    close() {},
  };
}
