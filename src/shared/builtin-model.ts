/**
 * Chrome's built-in model (the Prompt API, `LanguageModel`). It is only exposed
 * to window contexts, so it runs in the page's content script and in the options
 * page, never in the service worker. Nothing leaves the device.
 */

export type BuiltinAvailability = "unavailable" | "downloadable" | "downloading" | "available";

export interface BuiltinSession {
  prompt(
    input: string,
    options?: { responseConstraint?: unknown; signal?: AbortSignal },
  ): Promise<string>;
  destroy(): void;
}

export interface BuiltinCreateOptions {
  expectedInputs: { type: "text"; languages: string[] }[];
  expectedOutputs: { type: "text"; languages: string[] }[];
  initialPrompts?: { role: "system"; content: string }[];
  signal?: AbortSignal;
  monitor?: (monitor: EventTarget) => void;
}

export interface BuiltinApi {
  availability(
    options: Pick<BuiltinCreateOptions, "expectedInputs" | "expectedOutputs">,
  ): Promise<BuiltinAvailability>;
  create(options: BuiltinCreateOptions): Promise<BuiltinSession>;
}

/** The API in this window, or undefined when this Chrome does not offer it. */
export function builtinApi(scope: object = globalThis): BuiltinApi | undefined {
  const api = (scope as { LanguageModel?: BuiltinApi }).LanguageModel;
  return typeof api?.availability === "function" && typeof api.create === "function"
    ? api
    : undefined;
}

// The docs list English, Japanese, Spanish, German, and French. The prompt and diff are in
// English, so input stays "en"; only the reply language varies.
function io(language: string): Pick<BuiltinCreateOptions, "expectedInputs" | "expectedOutputs"> {
  return {
    expectedInputs: [{ type: "text", languages: ["en"] }],
    expectedOutputs: [{ type: "text", languages: [language] }],
  };
}

export type BuiltinFailureCode =
  "unavailable" | "needs_download" | "timeout" | "cancelled" | "bad_request" | "bad_output";

export class BuiltinError extends Error {
  constructor(
    readonly code: BuiltinFailureCode,
    message: string,
  ) {
    super(message);
  }
}

const NEEDS_DOWNLOAD =
  "The Chrome built-in model is not on this device yet. Open the extension settings and choose Test connection on it to download it.";

/** Maps what `availability()` said to an error, or null when the model can be used now. */
export function availabilityError(status: BuiltinAvailability): BuiltinError | null {
  if (status === "available") return null;
  if (status === "unavailable") {
    return new BuiltinError(
      "unavailable",
      "This device or this Chrome cannot run the built-in model (it needs Chrome 138 or later, about 22 GB free disk space, and a supported GPU or CPU).",
    );
  }
  return new BuiltinError("needs_download", NEEDS_DOWNLOAD);
}

function classify(
  error: unknown,
  signal: AbortSignal | undefined,
  timedOut: () => boolean,
): BuiltinError {
  if (timedOut()) return new BuiltinError("timeout", "The built-in model did not respond in time.");
  if (signal?.aborted === true) return new BuiltinError("cancelled", "Cancelled.");
  const name = error instanceof Error ? error.name : "";
  if (name === "QuotaExceededError") {
    return new BuiltinError(
      "bad_request",
      "A section is too large for the built-in model's context window.",
    );
  }
  if (name === "NotSupportedError") {
    return new BuiltinError("unavailable", "The built-in model does not support this request.");
  }
  if (name === "AbortError") return new BuiltinError("cancelled", "Cancelled.");
  return new BuiltinError("bad_request", "The built-in model failed to answer.");
}

export interface BuiltinRequest {
  system: string;
  user: string;
  schema: unknown;
  timeoutMs: number;
  /** Reply language code: en, es, fr, de, or ja. Default "en". */
  language?: string;
  signal?: AbortSignal;
}

/**
 * Asks the model once, in a fresh session that is always destroyed. The reply is
 * parsed JSON. Throws a BuiltinError; it never needs a user click because the
 * model must already be downloaded (`Test connection` in settings does that).
 */
export async function runBuiltin(
  request: BuiltinRequest,
  api: BuiltinApi | undefined = builtinApi(),
): Promise<unknown> {
  if (api === undefined) {
    throw new BuiltinError(
      "unavailable",
      "This Chrome does not offer the built-in model (it needs Chrome 138 or later).",
    );
  }
  const timeout = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    timeout.abort();
  }, request.timeoutMs);
  const signal = AbortSignal.any([timeout.signal, ...(request.signal ? [request.signal] : [])]);
  let session: BuiltinSession | undefined;
  try {
    const problem = availabilityError(await api.availability(io(request.language ?? "en")));
    if (problem !== null) throw problem;
    session = await api.create({
      ...io(request.language ?? "en"),
      initialPrompts: [{ role: "system", content: request.system }],
      signal,
    });
    // A cancel that came during setup would otherwise never reach the model.
    signal.throwIfAborted();
    const text = await session.prompt(request.user, {
      responseConstraint: request.schema,
      signal,
    });
    try {
      return JSON.parse(text) as unknown;
    } catch {
      throw new BuiltinError("bad_output", "The built-in model did not return valid JSON.");
    }
  } catch (error) {
    throw error instanceof BuiltinError ? error : classify(error, request.signal, () => timedOut);
  } finally {
    clearTimeout(timer);
    session?.destroy();
  }
}

/**
 * Makes sure the model is on the device and loadable. Starting a download needs
 * a user click, so call this from a click handler. Reports download progress 0..1.
 */
export async function prepareBuiltin(
  onProgress: (fraction: number) => void,
  api: BuiltinApi | undefined = builtinApi(),
): Promise<BuiltinAvailability> {
  if (api === undefined) {
    throw new BuiltinError(
      "unavailable",
      "This Chrome does not offer the built-in model (it needs Chrome 138 or later).",
    );
  }
  const status = await api.availability(io("en"));
  if (status === "unavailable") throw availabilityError(status);
  const session = await api.create({
    ...io("en"),
    monitor(monitor) {
      monitor.addEventListener("downloadprogress", (event) => {
        const loaded = (event as Event & { loaded?: number }).loaded;
        if (typeof loaded === "number") onProgress(Math.min(1, Math.max(0, loaded)));
      });
    },
  });
  session.destroy();
  return "available";
}
