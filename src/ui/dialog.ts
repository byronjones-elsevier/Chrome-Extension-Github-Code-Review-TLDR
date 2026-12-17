import type { Analysis } from "../core/analyze";
import { summaryLine } from "../core/summary";
import type { DiffError } from "../shared/errors";
import type { PullRoute } from "../shared/route";
import { h } from "./dom";
import { renderSection } from "./render-diff";

export interface LoadSuccess {
  ok: true;
  analysis: Analysis;
  /** Section key to the GitHub Files changed URL of that location. */
  links: ReadonlyMap<string, string>;
  notice?: string;
}

export type LoadResult = LoadSuccess | { ok: false; error: DiffError };

export interface DialogOptions {
  route: PullRoute;
  title: string;
  load: (signal: AbortSignal) => Promise<LoadResult>;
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

/** Creates the modal dialog inside the shadow root (REQ-UI-1 to REQ-UI-4, REQ-A11Y-*). */
export function createDialog(root: ShadowRoot, options: DialogOptions): Dialog {
  const status = h("div", {
    class: "sr-only",
    attrs: { role: "status", "aria-live": "polite" },
  });
  const body = h("div", { class: "body" });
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
      closeButton,
    ]),
    status,
    body,
  ]);
  root.append(dialog);

  let controller: AbortController | null = null;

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
    const details = analysis.sections.map((section) =>
      renderSection(section, result.links.get(section.key) ?? "#"),
    );

    const expand = h("button", { class: "btn", text: "Expand all", attrs: { type: "button" } });
    const collapse = h("button", { class: "btn", text: "Collapse all", attrs: { type: "button" } });
    expand.addEventListener("click", () => details.forEach((d) => (d.open = true)));
    collapse.addEventListener("click", () => details.forEach((d) => (d.open = false)));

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

    const children: Node[] = [h("p", { class: "summary", text: summary })];
    if (result.notice !== undefined) {
      children.push(h("p", { class: "notice", text: result.notice, attrs: { role: "note" } }));
    }
    if (details.length > 0) {
      children.push(h("div", { class: "toolbar" }, [expand, collapse]));
      children.push(
        h("div", { class: "layout" }, [
          h("nav", { attrs: { "aria-label": "Files with changes" } }, [nav]),
          h("div", { class: "sections" }, details),
        ]),
      );
    }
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
      void run();
    },
    dispose(): void {
      controller?.abort();
      if (dialog.open) dialog.close();
      dialog.remove();
    },
  };
}
