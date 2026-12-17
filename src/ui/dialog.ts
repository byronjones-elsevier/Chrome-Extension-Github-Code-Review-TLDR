import type { Analysis } from "../core/analyze";
import type { Section } from "../core/blocks";
import type { Move, MoveLocation } from "../core/moves";
import { summaryLine } from "../core/summary";
import type { DiffError } from "../shared/errors";
import type { PullRoute } from "../shared/route";
import { h } from "./dom";
import { renderSection } from "./render-diff";

export interface LoadSuccess {
  ok: true;
  analysis: Analysis;
  /** The GitHub Files changed URL of a section's first line. */
  hrefFor: (section: Section) => string;
  notice?: string;
}

export type LoadResult = LoadSuccess | { ok: false; error: DiffError };

export interface ProviderChoice {
  active: { id: string; name: string; model: string } | null;
  all: { id: string; name: string; model: string; host: string }[];
}

export interface DialogOptions {
  route: PullRoute;
  title: string;
  load: (signal: AbortSignal) => Promise<LoadResult>;
  /** Provider choice for the header (REQ-PROV-6). Omitted when providers are unavailable. */
  providers?: {
    load: () => Promise<ProviderChoice | null>;
    select: (id: string) => Promise<boolean>;
  };
}

export interface Dialog {
  isOpen(): boolean;
  open(): void;
  dispose(): void;
}

function colorTheme(): "dark" | "light" {
  const mode = document.documentElement.getAttribute("data-color-mode");
  if (mode === "dark" || mode === "light") return mode;
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

function buildLayout(details: HTMLDetailsElement[]): HTMLElement {
  const byFile = new Map<string, HTMLDetailsElement[]>();
  for (const element of details) {
    const path = element.dataset["path"] ?? "";
    byFile.set(path, [...(byFile.get(path) ?? []), element]);
  }
  const fileList = h(
    "ul",
    { class: "files" },
    [...byFile.entries()].map(([path, items]) => {
      const jump = h("button", {
        class: "linkbtn",
        text: `${path} (${items.length})`,
        attrs: { type: "button" },
      });
      jump.addEventListener("click", () => {
        const first = items[0];
        if (first === undefined) return;
        first.open = true;
        first.scrollIntoView({ block: "start" });
        first.querySelector("summary")?.focus();
      });
      return h("li", {}, [jump]);
    }),
  );
  const nav = h("details", { class: "filenav" }, [
    h("summary", { text: `Files (${byFile.size})` }),
    fileList,
  ]);
  nav.open = window.matchMedia("(min-width: 800px)").matches;
  return h("div", { class: "layout" }, [
    h("nav", { attrs: { "aria-label": "Files with changes" } }, [nav]),
    h("div", { class: "sections" }, details),
  ]);
}

function locationText(location: MoveLocation): string {
  const lines =
    location.start === location.end ? `${location.start}` : `${location.start}-${location.end}`;
  return `${location.path}:${lines}`;
}

function renderMoves(moves: Move[]): HTMLElement {
  return h("section", { class: "listings", attrs: { "aria-labelledby": "gfd-moves" } }, [
    h("h3", { id: "gfd-moves", text: "Moved code" }),
    h(
      "ul",
      {},
      moves.map((move) =>
        h("li", {}, [
          h("code", { text: locationText(move.from) }),
          " moved to ",
          h("code", { text: locationText(move.to) }),
          ` (${move.lines} lines)`,
        ]),
      ),
    ),
  ]);
}

/** Creates the modal dialog inside the shadow root (REQ-UI-1 to REQ-UI-4, REQ-A11Y-*). */
export function createDialog(root: ShadowRoot, options: DialogOptions): Dialog {
  const status = h("div", {
    class: "sr-only",
    attrs: { role: "status", "aria-live": "polite" },
  });
  const body = h("div", { class: "body" });
  const providerBox = h("div", { class: "provider-box" });
  const closeButton = h("button", { class: "btn", text: "Close", attrs: { type: "button" } });
  const dialog = h("dialog", { class: "gfd-dialog", attrs: { "aria-labelledby": "gfd-title" } }, [
    h("header", { class: "head" }, [
      h("div", {}, [
        h("h2", { id: "gfd-title", text: "GitHub Focused Diff" }),
        h("p", {
          class: "subtitle",
          text: `${options.route.owner}/${options.route.repo} #${options.route.number}: ${options.title}`,
        }),
      ]),
      h("div", { class: "head-actions" }, [providerBox, closeButton]),
    ]),
    status,
    body,
  ]);
  root.append(dialog);

  let controller: AbortController | null = null;

  async function showProviders(): Promise<void> {
    const source = options.providers;
    if (source === undefined) return;
    const choice = await source.load();
    if (choice === null || choice.all.length === 0) {
      providerBox.replaceChildren(
        h("span", { class: "muted", text: "No AI provider set up (open the extension settings)." }),
      );
      return;
    }
    const select = h(
      "select",
      { id: "gfd-provider" },
      choice.all.map((item) =>
        h("option", { text: `${item.name} (${item.model})`, attrs: { value: item.id } }),
      ),
    );
    select.value = choice.active?.id ?? "";
    select.addEventListener("change", () => {
      void source.select(select.value).then((ok) => {
        status.textContent = ok
          ? "Provider changed. It applies to the next run."
          : "Could not change the provider.";
        if (!ok) select.value = choice.active?.id ?? "";
      });
    });
    providerBox.replaceChildren(
      h("label", { text: "AI provider", attrs: { for: "gfd-provider" } }),
      select,
    );
  }

  closeButton.addEventListener("click", () => dialog.close());
  dialog.addEventListener("close", () => controller?.abort());

  function showLoading(): void {
    const message = "Loading pull request diff...";
    body.replaceChildren(h("p", { class: "state", text: message }));
    status.textContent = message;
  }

  function showError(error: DiffError): void {
    const retry = h("button", { class: "btn", text: "Try again", attrs: { type: "button" } });
    retry.addEventListener("click", () => void run());
    body.replaceChildren(
      h("p", { class: "state error", text: error.message, attrs: { role: "alert" } }),
      retry,
    );
    retry.focus();
  }

  function showResult(result: LoadSuccess): void {
    const { analysis } = result;
    const summary = summaryLine(analysis);
    const hiddenBlocks = analysis.total - analysis.shown;
    let showHidden = false;
    let details: HTMLDetailsElement[] = [];

    const expand = h("button", { class: "btn", text: "Expand all", attrs: { type: "button" } });
    const collapse = h("button", { class: "btn", text: "Collapse all", attrs: { type: "button" } });
    expand.addEventListener("click", () => details.forEach((d) => (d.open = true)));
    collapse.addEventListener("click", () => details.forEach((d) => (d.open = false)));
    const toggle = h("button", {
      class: "btn",
      text: "Show hidden changes",
      attrs: { type: "button", "aria-pressed": "false" },
    });

    const layoutHost = h("div", { class: "layout-host" });
    function renderLayout(): void {
      const sections = showHidden ? analysis.allSections : analysis.sections;
      details = sections.map((section) => renderSection(section, result.hrefFor(section)));
      layoutHost.replaceChildren(...(details.length > 0 ? [buildLayout(details)] : []));
    }
    toggle.addEventListener("click", () => {
      showHidden = !showHidden;
      toggle.setAttribute("aria-pressed", String(showHidden));
      toggle.textContent = showHidden ? "Hide hidden changes" : "Show hidden changes";
      renderLayout();
      status.textContent = showHidden
        ? `Showing all ${analysis.total} changed blocks, hidden ones labeled.`
        : `Showing ${analysis.shown} of ${analysis.total} changed blocks.`;
    });
    renderLayout();

    const children: Node[] = [h("p", { class: "summary", text: summary })];
    if (result.notice !== undefined) {
      children.push(h("p", { class: "notice", text: result.notice, attrs: { role: "note" } }));
    }
    if (analysis.sections.length > 0 || hiddenBlocks > 0) {
      children.push(
        h("div", { class: "toolbar" }, [
          ...(analysis.sections.length > 0 || hiddenBlocks > 0 ? [expand, collapse] : []),
          ...(hiddenBlocks > 0 ? [toggle] : []),
        ]),
      );
    }
    children.push(layoutHost);
    if (analysis.moves.length > 0) children.push(renderMoves(analysis.moves));
    if (analysis.listings.length > 0) {
      children.push(
        h("section", { class: "listings", attrs: { "aria-labelledby": "gfd-listings" } }, [
          h("h3", { id: "gfd-listings", text: "Files without a diff to show" }),
          h(
            "ul",
            {},
            analysis.listings.map((item) =>
              h("li", {}, [h("code", { text: item.path }), `: ${item.label}`]),
            ),
          ),
        ]),
      );
    }
    body.replaceChildren(...children);
    status.textContent = summary;
  }

  async function run(): Promise<void> {
    controller?.abort();
    controller = new AbortController();
    const { signal } = controller;
    showLoading();
    const result = await options.load(signal);
    if (signal.aborted) return;
    if (result.ok) showResult(result);
    else {
      status.textContent = result.error.message;
      showError(result.error);
    }
  }

  return {
    isOpen: () => dialog.open,
    open(): void {
      dialog.dataset["theme"] = colorTheme();
      if (!dialog.open) dialog.showModal();
      void showProviders();
      void run();
    },
    dispose(): void {
      controller?.abort();
      if (dialog.open) dialog.close();
      dialog.remove();
    },
  };
}
