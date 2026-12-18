import { providerErrors, normalizeBaseUrl, type Provider } from "../shared/settings";
import { h } from "../ui/dom";
import {
  checkField,
  errorSummary,
  fieldset,
  inputField,
  selectField,
  textareaField,
  type Field,
} from "./fields";

export interface ProviderFormResult {
  provider: Provider;
  /** A newly typed key, or undefined to keep the stored one. */
  key: string | undefined;
}

export interface ProviderFormOptions {
  existing: Provider | null;
  otherNames: string[];
  hasKey: boolean;
  onSave: (result: ProviderFormResult) => void;
  onDeleteKey: () => void;
  onCancel: () => void;
}

const HEADER_LINE = /^\s*([^:\s]+)\s*:\s*(.*?)\s*$/;

function headersToText(headers: Record<string, string>): string {
  return Object.entries(headers)
    .map(([name, value]) => `${name}: ${value}`)
    .join("\n");
}

/** Parses "Name: value" lines; returns null for a malformed line. */
export function parseHeaderLines(text: string): Record<string, string> | null {
  const headers: Record<string, string> = {};
  for (const line of text.split("\n")) {
    if (line.trim() === "") continue;
    const match = HEADER_LINE.exec(line);
    if (match === null) return null;
    headers[match[1] ?? ""] = match[2] ?? "";
  }
  return headers;
}

/**
 * Builds the add or edit form. Validation runs before any asynchronous work so
 * the caller's `chrome.permissions.request` still has the user's click (REQ-PROV-3).
 */
export function buildProviderForm(options: ProviderFormOptions): HTMLFormElement {
  const p = options.existing;
  const name = inputField("p-name", {
    label: "Name",
    type: "text",
    value: p?.name ?? "",
    attrs: { maxlength: "60", autocomplete: "off" },
  });
  const kind = selectField("p-kind", {
    label: "Provider type",
    value: p?.kind ?? "anthropic",
    options: [
      ["anthropic", "Anthropic (Messages API)"],
      ["openai-compatible", "OpenAI-compatible (Chat Completions)"],
    ],
  });
  const baseUrl = inputField("p-url", {
    label: "Base URL",
    type: "text",
    value: p?.baseUrl ?? "https://api.anthropic.com",
    hint: "OpenAI-compatible URLs include the version segment, for example https://api.openai.com/v1.",
    attrs: { autocomplete: "off" },
  });
  const model = inputField("p-model", {
    label: "Model",
    type: "text",
    value: p?.model ?? "",
    attrs: { autocomplete: "off" },
  });
  const key = inputField("p-key", {
    label: "API key",
    type: "password",
    value: "",
    hint: options.hasKey
      ? "A key is saved. Leave this blank to keep it. The key is never shown again."
      : "Optional for local models and gateways that do not need one.",
    attrs: { autocomplete: "off" },
  });
  const remember = checkField("p-remember", {
    label: "Remember API key on this device",
    checked: (p?.keyPersistence ?? "persistent") === "persistent",
    hint: "Checked saves the key in this Chrome profile, readable by anyone with access to the profile folder (Chrome has no keychain for extensions). Unchecked keeps it only until the browser closes.",
  });
  const headers = textareaField("p-headers", {
    label: "Extra headers",
    value: headersToText(p?.extraHeaders ?? {}),
    rows: 3,
    hint: "One per line as Name: value. Names that carry credentials (key, token, secret, auth, cookie) are not allowed; use the API key field.",
  });
  const maxTokens = inputField("p-max", {
    label: "Max output tokens",
    type: "number",
    value: String(p?.maxOutputTokens ?? 2048),
    attrs: { min: "256", max: "16000", step: "1" },
  });
  const temperature = inputField("p-temp", {
    label: "Temperature",
    type: "number",
    value: String(p?.temperature ?? 0.2),
    attrs: { min: "0", max: "1", step: "0.1" },
  });

  kind.control.addEventListener("change", () => {
    const defaults: Record<string, string> = {
      anthropic: "https://api.anthropic.com",
      "openai-compatible": "https://api.openai.com/v1",
    };
    const current = baseUrl.control.value;
    if (Object.values(defaults).includes(current)) {
      baseUrl.control.value = defaults[kind.control.value] ?? current;
    }
  });

  const save = h("button", {
    class: "btn primary",
    text: "Save provider",
    attrs: { type: "submit" },
  });
  const cancel = h("button", { class: "btn", text: "Cancel", attrs: { type: "button" } });
  cancel.addEventListener("click", options.onCancel);
  const actions: Node[] = [save, cancel];
  if (options.hasKey) {
    const deleteKey = h("button", {
      class: "btn",
      text: "Delete saved key",
      attrs: { type: "button" },
    });
    deleteKey.addEventListener("click", options.onDeleteKey);
    actions.push(deleteKey);
  }

  const summary = errorSummary();
  const form = h("form", { class: "provider-form", attrs: { novalidate: "" } }, [
    summary.element,
    h("h3", { text: p === null ? "Add provider" : `Edit ${p.name}` }),
    fieldset("Provider", [name.row, kind.row, baseUrl.row, model.row]),
    fieldset("Credentials", [key.row, remember.row, headers.row]),
    fieldset("Generation", [maxTokens.row, temperature.row]),
    h("div", { class: "actions" }, actions),
  ]);

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const parsedHeaders = parseHeaderLines(headers.control.value);
    const normalizedUrl = normalizeBaseUrl(baseUrl.control.value);
    const candidate = {
      id: p?.id ?? crypto.randomUUID(),
      name: name.control.value.trim(),
      kind: kind.control.value,
      baseUrl: normalizedUrl ?? baseUrl.control.value,
      model: model.control.value.trim(),
      extraHeaders: parsedHeaders ?? {},
      maxOutputTokens: Number(maxTokens.control.value),
      temperature: Number(temperature.control.value),
      keyPersistence: remember.control.checked ? "persistent" : "session",
    };
    const errors = providerErrors(candidate);
    if (options.otherNames.includes(candidate.name)) {
      errors["name"] = "Enter a unique name (1 to 60 characters).";
    }
    if (parsedHeaders === null) errors["extraHeaders"] = "Use Name: value on each line.";
    const fields = [
      ["name", name],
      ["kind", kind],
      ["baseUrl", baseUrl],
      ["model", model],
      ["extraHeaders", headers],
      ["maxOutputTokens", maxTokens],
      ["temperature", temperature],
    ] as const;
    const shown: { field: Field<HTMLElement>; message: string }[] = [];
    for (const [fieldName, control] of fields) {
      const message = errors[fieldName] ?? null;
      control.setError(message);
      if (message !== null) shown.push({ field: control, message });
    }
    summary.show(shown);
    if (shown.length > 0) {
      shown[0]?.field.control.focus();
      return;
    }
    const typedKey = key.control.value.trim();
    options.onSave({
      provider: candidate as Provider,
      key: typedKey === "" ? undefined : typedKey,
    });
  });
  return form;
}
