import type {
  AckResponse,
  ConsentListResponse,
  KeyStatusResponse,
  StructuredCheck,
  TestResponse,
} from "../shared/messages";
import {
  builtinProvider,
  exportSettings,
  hostOf,
  isBuiltin,
  originPattern,
  validateSettings,
  type Provider,
  type Settings,
} from "../shared/settings";
import { BuiltinError, prepareBuiltin } from "../shared/builtin-model";
import { chromeAreas, loadSettings, saveSettings } from "../shared/storage";
import { FORGES } from "../shared/forges";
import { h } from "../ui/dom";
import { buildProviderForm } from "./provider-form";
import { buildSettingsForm } from "./settings-form";

const areas = chromeAreas();
const root = document.getElementById("app");
const status = document.getElementById("status");
const notices = document.getElementById("notices");
const versionElement = document.getElementById("version");
if (versionElement !== null) versionElement.textContent = chrome.runtime.getManifest().version;

let settings: Settings;
let keys: Record<string, boolean> = {};
let granted: Record<string, boolean> = {};
/** Whether each optional site is allowed, by forge id. */
let sites: Record<string, boolean> = {};
let repos: Record<string, "allow" | "deny"> = {};
/** True when the saved repository decisions could not be read; they may exist and still apply. */
let reposUnavailable = false;
let editing: { provider: Provider | null } | null = null;
const testResults = new Map<string, { ok: boolean; text: string; detail?: string }>();

function announce(message: string): void {
  if (status !== null) status.textContent = message;
}

async function send<T>(message: unknown): Promise<T | undefined> {
  try {
    return (await chrome.runtime.sendMessage(message)) as T | undefined;
  } catch {
    return undefined;
  }
}

/** Sends a key message and reports a failed or unanswered one; resolves true on success. */
async function sendKeyMessage(message: unknown): Promise<boolean> {
  const reply = await send<AckResponse>(message);
  if (reply?.ok === true) return true;
  announce(
    reply === undefined
      ? "The extension did not answer. Reload this page."
      : `Could not complete that. ${reply.error.message}`,
  );
  return false;
}

async function refreshState(): Promise<void> {
  keys = (await send<KeyStatusResponse>({ type: "keyStatus" }))?.status ?? {};
  const listed = await send<ConsentListResponse>({ type: "listConsent" });
  reposUnavailable = listed?.ok !== true;
  repos = listed?.ok === true ? listed.repos : {};
  sites = {};
  for (const forge of FORGES.filter((item) => item.optional)) {
    sites[forge.id] = await chrome.permissions.contains({ origins: [forge.originPattern] });
  }
  granted = {};
  for (const provider of settings.providers.filter((item) => !isBuiltin(item))) {
    granted[provider.id] = await chrome.permissions.contains({
      origins: [originPattern(provider.baseUrl)],
    });
  }
}

async function persist(next: Settings): Promise<void> {
  const checked = validateSettings(next);
  if (!checked.ok) throw new Error(`Invalid settings: ${checked.keys.join(", ")}`);
  await saveSettings(areas, checked.settings);
  settings = checked.settings;
}

function button(text: string, onClick: () => void, label?: string, id?: string): HTMLButtonElement {
  const element = h("button", { class: "btn", text, attrs: { type: "button" } });
  if (id !== undefined) element.id = id;
  if (label !== undefined) element.setAttribute("aria-label", label);
  element.addEventListener("click", onClick);
  return element;
}

async function saveProvider(provider: Provider, key: string | undefined): Promise<void> {
  const pattern = originPattern(provider.baseUrl);
  // The permission prompt needs the user's click, so it comes before any other await (REQ-PROV-3).
  const allowed = await chrome.permissions.request({ origins: [pattern] });
  const others = settings.providers.filter((item) => item.id !== provider.id);
  const index = settings.providers.findIndex((item) => item.id === provider.id);
  const providers =
    index < 0
      ? [...others, provider]
      : settings.providers.map((item) => (item.id === provider.id ? provider : item));
  // A key must never follow a provider to a different origin (REQ-PROV-5).
  const previous = settings.providers.find((item) => item.id === provider.id);
  const moved = previous !== undefined && previous.baseUrl !== provider.baseUrl;
  let keyOk = true;
  let keyDropped = false;
  if (moved && key === undefined && keys[provider.id] === true) {
    keyOk = await sendKeyMessage({ type: "deleteKey", providerId: provider.id });
    keyDropped = keyOk;
  } else if (key !== undefined || keys[provider.id] === true) {
    keyOk = await sendKeyMessage({
      type: "setKey",
      providerId: provider.id,
      persistence: provider.keyPersistence,
      ...(key === undefined ? {} : { key }),
    });
  }
  await persist({
    ...settings,
    providers,
    activeProviderId: settings.activeProviderId ?? provider.id,
  });
  testResults.delete(provider.id);
  editing = null;
  await render(`prov-${provider.id}-edit`);
  if (!keyOk) return;
  announce(
    keyDropped
      ? `Saved ${provider.name}. The address changed, so the saved key was removed; enter the key again.`
      : allowed
        ? `Saved ${provider.name}.`
        : `Saved ${provider.name}. Permission needed for ${new URL(provider.baseUrl).host}; save again and allow access.`,
  );
}

async function addBuiltin(): Promise<void> {
  const provider = builtinProvider(crypto.randomUUID(), "Chrome built-in model");
  const name = settings.providers.some((item) => item.name === provider.name)
    ? `${provider.name} (device)`
    : provider.name;
  await persist({
    ...settings,
    providers: [...settings.providers, { ...provider, name }],
    activeProviderId: settings.activeProviderId ?? provider.id,
  });
  await render(`prov-${provider.id}-test`);
  announce(`Added ${name}. Choose Test connection to download the model if needed.`);
}

async function deleteProvider(provider: Provider): Promise<void> {
  if (!window.confirm(`Delete ${provider.name} and its saved key?`)) return;
  if (!(await sendKeyMessage({ type: "deleteKey", providerId: provider.id }))) return;
  const providers = settings.providers.filter((item) => item.id !== provider.id);
  await persist({
    ...settings,
    providers,
    activeProviderId:
      settings.activeProviderId === provider.id
        ? (providers[0]?.id ?? null)
        : settings.activeProviderId,
  });
  await render("add-provider");
  announce(`Deleted ${provider.name}.`);
}

function structuredText(check: StructuredCheck): string {
  if (!check.ok) return `Structured output check failed: ${check.message}`;
  switch (check.format) {
    case "json_schema":
      return "Structured output: the server accepts JSON schema mode (best).";
    case "json_object":
      return "Structured output: the server accepts JSON mode only; the schema is sent in the prompt.";
    case "prompt":
      return "Structured output: the server has no JSON mode; the schema is sent in the prompt only, so small models may return unusable replies.";
  }
}

/** The model lives in this window, so it is tested and downloaded here, from the user's click. */
async function testBuiltin(provider: Provider): Promise<void> {
  const started = Date.now();
  const show = (ok: boolean, text: string): void => {
    testResults.set(provider.id, { ok, text });
    announce(text);
  };
  show(true, "Checking the built-in model...");
  await render(`prov-${provider.id}-test`);
  try {
    let last = -1;
    await prepareBuiltin((fraction) => {
      const percent = Math.floor(fraction * 100);
      if (percent === last || percent % 10 !== 0) return;
      last = percent;
      show(true, `Downloading the built-in model: ${percent}%`);
      void render(`prov-${provider.id}-test`);
    });
    show(true, `The built-in model is ready (${Date.now() - started} ms).`);
  } catch (error) {
    show(
      false,
      error instanceof BuiltinError ? error.message : "The built-in model could not be prepared.",
    );
  }
  await render(`prov-${provider.id}-test`);
}

async function testProvider(provider: Provider): Promise<void> {
  if (isBuiltin(provider)) {
    await testBuiltin(provider);
    return;
  }
  testResults.set(provider.id, { ok: true, text: "Testing..." });
  await render(`prov-${provider.id}-test`);
  const result = await send<TestResponse>({
    type: "testConnection",
    providerId: provider.id,
  });
  testResults.set(
    provider.id,
    result === undefined
      ? { ok: false, text: "The extension did not answer. Reload this page." }
      : result.ok
        ? {
            ok: true,
            text: `Connected in ${result.durationMs} ms. ${structuredText(result.structured)}`,
            ...(!result.structured.ok && result.structured.detail !== undefined
              ? { detail: result.structured.detail }
              : {}),
          }
        : {
            ok: false,
            text: result.error.message,
            ...(result.detail === undefined ? {} : { detail: result.detail }),
          },
  );
  await render(`prov-${provider.id}-test`);
  announce(testResults.get(provider.id)?.text ?? "");
}

function providerItem(provider: Provider): HTMLElement {
  const active = settings.activeProviderId === provider.id;
  const builtin = isBuiltin(provider);
  const host = hostOf(provider);
  const result = testResults.get(provider.id);
  const facts = builtin
    ? ["Chrome built-in model, runs on this device. Nothing is sent, no key or permission needed."]
    : [
        `${provider.kind === "anthropic" ? "Anthropic" : "OpenAI-compatible"}, ${host}, model ${provider.model}`,
        keys[provider.id] === true
          ? `Key saved (${provider.keyPersistence === "persistent" ? "kept on this device" : "until the browser closes"})`
          : "No key",
        granted[provider.id] === true ? "Access granted" : `Permission needed for ${host}`,
      ];
  const buttons: HTMLElement[] = [
    ...(builtin
      ? []
      : [
          button(
            "Edit",
            () => {
              editing = { provider };
              void render("p-name");
            },
            `Edit ${provider.name}`,
            `prov-${provider.id}-edit`,
          ),
        ]),
    button(
      "Test connection",
      () => void testProvider(provider),
      `Test connection to ${provider.name}`,
      `prov-${provider.id}-test`,
    ),
  ];
  if (!active) {
    buttons.push(
      button(
        "Make active",
        () => {
          void persist({ ...settings, activeProviderId: provider.id })
            .then(() => render(`prov-${provider.id}-test`))
            .then(() => announce(`${provider.name} is now the active provider.`));
        },
        `Make ${provider.name} active`,
        `prov-${provider.id}-active`,
      ),
    );
  }
  if (!builtin && granted[provider.id] === true) {
    buttons.push(
      button(
        "Revoke access",
        () => {
          void chrome.permissions
            .remove({ origins: [originPattern(provider.baseUrl)] })
            .then(() => render(`prov-${provider.id}-test`))
            .then(() => announce(`Revoked access to ${host}.`));
        },
        `Revoke access to ${host}`,
        `prov-${provider.id}-revoke`,
      ),
    );
  }
  buttons.push(
    button(
      "Delete",
      () => void deleteProvider(provider),
      `Delete ${provider.name}`,
      `prov-${provider.id}-delete`,
    ),
  );
  return h("li", { class: "provider" }, [
    h("h3", {}, [provider.name, active ? h("span", { class: "badge", text: "Active" }) : ""]),
    h(
      "ul",
      { class: "facts" },
      facts.map((fact) => h("li", { text: fact })),
    ),
    ...(result === undefined
      ? []
      : [
          h("p", { class: result.ok ? "result ok" : "result bad", text: result.text }),
          ...(result.detail === undefined
            ? []
            : [
                h("details", { class: "call-detail" }, [
                  h("summary", { text: "Show request and response" }),
                  h("pre", { text: result.detail }),
                ]),
              ]),
        ]),
    h("div", { class: "actions" }, buttons),
  ]);
}

/**
 * Sites other than GitHub are not in the install-time permissions, so an update never
 * disables the extension; the user allows each one here (ENGINEERING.md D-20).
 */
function sitesSection(): HTMLElement {
  const items = FORGES.filter((forge) => forge.optional).map((forge) => {
    const allowed = sites[forge.id] === true;
    const id = `site-${forge.id}`;
    return h("li", { class: "site" }, [
      h("h3", { text: `${forge.name} (${forge.host})` }),
      h("p", {
        text: allowed
          ? `Allowed. Open ${forge.name} pages show the TL;DR button; reload pages that were already open.`
          : `Not allowed. The extension does nothing on ${forge.name} until you allow it.`,
      }),
      h("div", { class: "actions" }, [
        allowed
          ? button(
              `Stop using on ${forge.name}`,
              // The prompt needs the click, so nothing is awaited before the browser call.
              () =>
                void chrome.permissions
                  .remove({ origins: [forge.originPattern] })
                  .then(() => render(id))
                  .then(() => announce(`Stopped using the extension on ${forge.name}.`)),
              undefined,
              id,
            )
          : button(
              `Use on ${forge.name}`,
              () =>
                void chrome.permissions
                  .request({ origins: [forge.originPattern] })
                  .then((ok) => render(id).then(() => ok))
                  .then((ok) =>
                    announce(
                      ok
                        ? `Allowed on ${forge.name}. Reload open ${forge.name} pages.`
                        : `Not allowed on ${forge.name}.`,
                    ),
                  ),
              undefined,
              id,
            ),
      ]),
    ]);
  });
  return h("section", { attrs: { "aria-labelledby": "sites-h" } }, [
    h("h2", { id: "sites-h", text: "Other sites", attrs: { tabindex: "-1" } }),
    h("p", {
      text: "The extension always works on github.com. Allow another site to use it there as well.",
    }),
    h("ul", { class: "sites" }, items),
  ]);
}

function providersSection(): HTMLElement {
  const children: Node[] = [
    h("h2", { id: "providers-h", text: "AI providers", attrs: { tabindex: "-1" } }),
  ];
  if (settings.providers.length === 0) {
    children.push(
      h("p", {
        text: "No provider yet. The focused diff works without one; add a provider to get explanations.",
      }),
    );
  } else {
    children.push(h("ul", { class: "providers" }, settings.providers.map(providerItem)));
  }
  if (editing === null) {
    children.push(
      button(
        "Add provider",
        () => {
          editing = { provider: null };
          void render("p-name");
        },
        undefined,
        "add-provider",
      ),
    );
    if (!settings.providers.some(isBuiltin)) {
      children.push(
        button(
          "Add Chrome built-in model",
          () => void addBuiltin(),
          "Add Chrome built-in model, which runs on this device",
          "add-builtin",
        ),
      );
    }
  } else {
    const current = editing.provider;
    children.push(
      buildProviderForm({
        existing: current,
        otherNames: settings.providers.filter((p) => p.id !== current?.id).map((p) => p.name),
        hasKey: current !== null && keys[current.id] === true,
        onSave: (result) => void saveProvider(result.provider, result.key),
        onDeleteKey: () => {
          if (current === null) return;
          void sendKeyMessage({ type: "deleteKey", providerId: current.id }).then(async (ok) => {
            if (!ok) return;
            await render("p-name");
            announce("Deleted the saved key.");
          });
        },
        onCancel: () => {
          const back = current === null ? "add-provider" : `prov-${current.id}-edit`;
          editing = null;
          void render(back);
        },
      }),
    );
  }
  return h("section", { attrs: { "aria-labelledby": "providers-h" } }, children);
}

/**
 * Before an import replaces the providers, drops keys that would reach another
 * origin or belong to a removed provider, and moves keys whose persistence changed.
 */
async function reconcileKeys(before: Provider[], after: Provider[]): Promise<boolean> {
  for (const old of before) {
    const next = after.find((item) => item.id === old.id);
    if (next === undefined || next.baseUrl !== old.baseUrl) {
      if (!(await sendKeyMessage({ type: "deleteKey", providerId: old.id }))) return false;
    } else if (next.keyPersistence !== old.keyPersistence && keys[old.id] === true) {
      const moved = await sendKeyMessage({
        type: "setKey",
        providerId: old.id,
        persistence: next.keyPersistence,
      });
      if (!moved) return false;
    }
  }
  return true;
}

function consentSection(): HTMLElement {
  const entries = Object.entries(repos);
  const mode = settings.privacy.consentMode;
  return h("section", { attrs: { "aria-labelledby": "consent-h" } }, [
    h("h2", { id: "consent-h", text: "Repositories", attrs: { tabindex: "-1" } }),
    h("p", {
      text:
        mode === "ask"
          ? "Repositories you chose to always send to your provider. Others ask first."
          : mode === "allow"
            ? 'Privacy is set to "Always allow", so every repository is sent. These choices apply if you switch back to asking.'
            : 'Privacy is set to "Never send code", so nothing is sent whatever is listed here.',
    }),
    reposUnavailable
      ? h("div", {}, [
          h("p", {
            class: "error",
            text: "Could not read the saved repository decisions. Some repositories may already be allowed.",
            attrs: { role: "alert" },
          }),
          button(
            "Try again",
            () => {
              void refreshState().then(() => render("consent-h"));
            },
            "Try reading the repository decisions again",
            "consent-retry",
          ),
        ])
      : entries.length === 0
        ? h("p", { text: "No repository has been allowed yet." })
        : h(
            "ul",
            { class: "providers" },
            entries.map(([repo, decision], index) =>
              h("li", { class: "provider" }, [
                h("h3", { text: repo }),
                h("p", { text: decision === "allow" ? "Always send" : "Never send" }),
                button(
                  "Remove",
                  () => {
                    void sendKeyMessage({ type: "removeConsent", repo }).then(async (ok) => {
                      if (!ok) return;
                      await render(index > 0 ? `consent-remove-${index - 1}` : "consent-h");
                      announce(
                        `Removed the saved decision for ${repo}. ${
                          mode === "ask"
                            ? "It will ask before sending again."
                            : mode === "allow"
                              ? 'Privacy is still "Always allow", so it will still be sent.'
                              : 'Privacy is still "Never send code", so nothing is sent.'
                        }`,
                      );
                    });
                  },
                  `Remove ${repo}`,
                  `consent-remove-${index}`,
                ),
              ]),
            ),
          ),
  ]);
}

function transferSection(): HTMLElement {
  const file = h("input", {
    attrs: { type: "file", accept: "application/json,.json", id: "import-file" },
  });
  file.addEventListener("change", () => {
    const chosen = file.files?.[0];
    if (chosen === undefined) return;
    void chosen.text().then(async (text) => {
      let parsed: unknown;
      try {
        parsed = JSON.parse(text);
      } catch {
        announce("That file is not valid JSON. Nothing was imported.");
        return;
      }
      const checked = validateSettings(parsed);
      if (!checked.ok) {
        announce(`Nothing was imported. Check these sections: ${checked.keys.join(", ")}.`);
        return;
      }
      if (!(await reconcileKeys(settings.providers, checked.settings.providers))) return;
      await persist(checked.settings);
      await render("import-file");
      announce("Imported settings. Add API keys and allow access for each provider again.");
    });
  });
  const exportButton = button("Export settings", () => {
    const blob = new Blob([exportSettings(settings)], { type: "application/json" });
    const link = h("a", {
      attrs: { href: URL.createObjectURL(blob), download: "github-focused-diff-settings.json" },
    });
    link.click();
    URL.revokeObjectURL(link.href);
    announce("Exported settings without API keys.");
  });
  const clearCache = button(
    "Clear explanation cache",
    () => {
      void sendKeyMessage({ type: "clearCache" }).then((ok) => {
        if (ok) announce("Cleared the explanation cache.");
      });
    },
    undefined,
    "clear-cache",
  );
  return h("section", { attrs: { "aria-labelledby": "transfer-h" } }, [
    h("h2", { id: "transfer-h", text: "Export and import" }),
    h("p", {
      text: "Exports never include API keys. Imports are validated before they are applied.",
    }),
    h("div", { class: "actions" }, [
      exportButton,
      h("label", { class: "btn", attrs: { for: "import-file" }, text: "Import settings" }),
      file,
    ]),
    h("h2", { id: "cache-h", text: "Explanation cache" }),
    h("p", {
      text: "Explanations are kept on this device so reopening a pull request makes no repeat request. They are model summaries and may include information from the diff; clear them if that matters.",
    }),
    h("div", { class: "actions" }, [clearCache]),
  ]);
}

/** Redraws the page; `focusId` names the control to focus afterwards, falling back to the previously focused one. */
async function render(focusId?: string): Promise<void> {
  if (root === null) return;
  await refreshState();
  const active = focusId ?? document.activeElement?.id ?? "";
  root.replaceChildren(
    providersSection(),
    sitesSection(),
    h("section", { attrs: { "aria-labelledby": "settings-h" } }, [
      h("h2", { id: "settings-h", text: "Settings" }),
      buildSettingsForm(
        settings,
        (next) => {
          void persist(next)
            .then(() => render("save-settings"))
            .then(() => announce("Saved settings."));
        },
        (message) => announce(message),
      ),
    ]),
    consentSection(),
    transferSection(),
  );
  const target = active === "" ? null : document.getElementById(active);
  (target ?? document.getElementById("providers-h"))?.focus();
}

async function start(): Promise<void> {
  const loaded = await loadSettings(areas);
  settings = loaded.settings;
  if (loaded.invalidKeys.length > 0 && notices !== null) {
    notices.replaceChildren(
      h("p", {
        class: "notice",
        attrs: { role: "note" },
        text: `These settings were invalid and were reset to their defaults: ${loaded.invalidKeys.join(", ")}.`,
      }),
    );
  }
  await render();
}

void start();
