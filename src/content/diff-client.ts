import { diffError } from "../shared/errors";
import type { DiffRequest, DiffResponse } from "../shared/messages";
import type { PullRoute } from "../shared/route";

/** Asks the service worker for the pull request's diff text. */
export async function requestDiff(route: PullRoute): Promise<DiffResponse> {
  const request: DiffRequest = {
    type: "diff",
    forge: route.forge,
    owner: route.owner,
    repo: route.repo,
    number: route.number,
  };
  try {
    const response = (await chrome.runtime.sendMessage(request)) as DiffResponse | undefined;
    // An undefined reply means no handler answered, as after an extension reload.
    return response ?? { ok: false, error: diffError("extension_reloaded") };
  } catch {
    return { ok: false, error: diffError("extension_reloaded") };
  }
}
