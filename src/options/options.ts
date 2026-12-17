import type { AckResponse, KeyStatusResponse, TestResponse } from "../shared/messages";
import {
  exportSettings,
  originPattern,
  validateSettings,
  type Provider,
  type Settings,
} from "../shared/settings";
import { chromeAreas, loadSettings, saveSettings } from "../shared/storage";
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
let editing: { provider: Provider | null } | null = null;
const testResults = new Map<string, { ok: boolean; text: string }>();

function announce(message: string): void {
  if (status !== null) status.textContent = message;
}

async function send<T>(message: unknown): Promise<T> {
  return (await chrome.runtime.sendMessage(message)) as T;
}

async function refreshState(): Promise<void> {
  keys = (await send<KeyStatusResponse>({ type: "keyStatus" })).status;
  granted = {};
  for (const provider of settings.providers) {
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

function button(text: string, onClick: () => void, label?: string): HTMLButtonElement {
  const element = h("button", { class: "btn", text, attrs: { type: "button" } });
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
  await persist({
    ...settings,
    providers,
    activeProviderId: settings.activeProviderId ?? provider.id,
  });
  const keyMessage = {
    type: "setKey",
    providerId: provider.id,
    persistence: provider.keyPersistence,
    ...(key === undefined ? {} : { key }),
  };
  if (key !== undefined || keys[provider.id] === true) await send<AckResponse>(keyMessage);
  testResults.delete(provider.id);
  editing = null;
  await render();
  announce(
    allowed
      ? `Saved ${provider.name}.`
      : `Saved ${provider.name}. Permission needed for ${new URL(provider.baseUrl).host}; save again and allow access.`,
  );
}

async function deleteProvider(provider: Provider): Promise<void> {
  if (!window.confirm(`Delete ${provider.name} and its saved key?`)) return;
  await send<AckResponse>({ type: "deleteKey", providerId: provider.id });
  const providers = settings.providers.filter((item) => item.id !== provider.id);
  await persist({
    ...settings,
    providers,
    activeProviderId:
      settings.activeProviderId === provider.id
        ? (providers[0]?.id ?? null)
        : settings.activeProviderId,
  });
  await render();
  announce(`Deleted ${provider.name}.`);
}

async function testProvider(provider: Provider): Promise<void> {
  testResults.set(provider.id, { ok: true, text: "Testing..." });
  await render();
  const result = await send<TestResponse | undefined>({
    type: "testConnection",
    providerId: provider.id,
  });
  testResults.set(
    provider.id,
    result === undefined
      ? { ok: false, text: "The extension did not answer. Reload this page." }
      : result.ok
        ? { ok: true, text: `Connected in ${result.durationMs} ms.` }
        : { ok: false, text: result.error.message },
  );
  await render();
  announce(testResults.get(provider.id)?.text ?? "");
}

function providerItem(provider: Provider): HTMLElement {
  const active = settings.activeProviderId === provider.id;
  const host = new URL(provider.baseUrl).host;
  const result = testResults.get(provider.id);
  const facts = [
    `${provider.kind === "anthropic" ? "Anthropic" : "OpenAI-compatible"}, ${host}, model ${provider.model}`,
    keys[provider.id] === true
      ? `Key saved (${provider.keyPersistence === "persistent" ? "kept on this device" : "until the browser closes"})`
      : "No key",
    granted[provider.id] === true ? "Access granted" : `Permission needed for ${host}`,
  ];
  const buttons: HTMLElement[] = [
    button(
      "Edit",
      () => {
        editing = { provider };
        void render();
      },
      `Edit ${provider.name}`,
    ),
    button(
      "Test connection",
      () => void testProvider(provider),
      `Test connection to ${provider.name}`,
    ),
  ];
  if (!active) {
    buttons.push(
      button(
        "Make active",
        () => {
          void persist({ ...settings, activeProviderId: provider.id })
            .then(render)
            .then(() => announce(`${provider.name} is now the active provider.`));
        },
        `Make ${provider.name} active`,
      ),
    );
  }
  if (granted[provider.id] === true) {
    buttons.push(
      button(
        "Revoke access",
        () => {
          void chrome.permissions
            .remove({ origins: [originPattern(provider.baseUrl)] })
            .then(refreshState)
            .then(render)
            .then(() => announce(`Revoked access to ${host}.`));
        },
        `Revoke access to ${host}`,
      ),
    );
  }
  buttons.push(button("Delete", () => void deleteProvider(provider), `Delete ${provider.name}`));
  return h("li", { class: "provider" }, [
    h("h3", {}, [provider.name, active ? h("span", { class: "badge", text: "Active" }) : ""]),
    h(
      "ul",
      { class: "facts" },
      facts.map((fact) => h("li", { text: fact })),
    ),
    ...(result === undefined
      ? []
      : [h("p", { class: result.ok ? "result ok" : "result bad", text: result.text })]),
    h("div", { class: "actions" }, buttons),
  ]);
}

function providersSection(): HTMLElement {
  const children: Node[] = [h("h2", { id: "providers-h", text: "AI providers" })];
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
      button("Add provider", () => {
        editing = { provider: null };
        void render().then(() => document.getElementById("p-name")?.focus());
      }),
    );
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
          void send<AckResponse>({ type: "deleteKey", providerId: current.id })
            .then(refreshState)
            .then(render)
            .then(() => announce("Deleted the saved key."));
        },
        onCancel: () => {
          editing = null;
          void render();
        },
      }),
    );
  }
  return h("section", { attrs: { "aria-labelledby": "providers-h" } }, children);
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
      await persist(checked.settings);
      await refreshState();
      await render();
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
  ]);
}

async function render(): Promise<void> {
  if (root === null) return;
  await refreshState();
  const active = document.activeElement?.id ?? "";
  root.replaceChildren(
    providersSection(),
    h("section", { attrs: { "aria-labelledby": "settings-h" } }, [
      h("h2", { id: "settings-h", text: "Settings" }),
      buildSettingsForm(
        settings,
        (next) => {
          void persist(next)
            .then(render)
            .then(() => announce("Saved settings."));
        },
        (message) => announce(message),
      ),
    ]),
    transferSection(),
  );
  if (active !== "") document.getElementById(active)?.focus();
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
