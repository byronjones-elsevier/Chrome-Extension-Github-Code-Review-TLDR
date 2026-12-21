import type {
  ExplainController,
  ExplainPlan,
  RedactedLines,
  SectionState,
} from "../ai/orchestrator";
import type { Analysis } from "../core/analyze";
import type { Section } from "../core/blocks";
import type { Move, MoveLocation } from "../core/moves";
import { summaryLine } from "../core/summary";
import type { DiffError } from "../shared/errors";
import type { PullRoute } from "../shared/route";
import type { PullContext } from "../ai/orchestrator";
import { buildMarkdown } from "../shared/export-markdown";
import { copyText } from "./clipboard";
import { ActivityLog, MAX_LOG_ENTRIES } from "./activity-log";
import { contextNotes } from "./context-notes";
import { h } from "./dom";
import { waitText } from "./wait-text";
import { renderInline } from "./inline";
import { renderSection } from "./render-diff";

export interface LoadSuccess {
  ok: true;
  analysis: Analysis;
  /** The GitHub Files changed URL of a section's first line. */
  hrefFor: (section: Section) => string;
  notice?: string;
  /** Whole-hunk redaction of the diff lines, used when sections are sent to a provider. */
  redacted?: RedactedLines;
}

export type LoadResult = LoadSuccess | { ok: false; error: DiffError };

/** Characters of the payload shown in the consent preview. */
const PREVIEW_CHARS = 30_000;

export interface ProviderChoice {
  active: { id: string; name: string; model: string } | null;
  all: { id: string; name: string; model: string; host: string }[];
}

export interface DialogOptions {
  route: PullRoute;
  title: string;
  load: (signal: AbortSignal) => Promise<LoadResult>;
  /** Builds the explanation controller for the active provider, or null when none is set up. */
  explain?: () => Promise<ExplainController | null>;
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
  let explainAbort: AbortController | null = null;
  let explainCtl: ExplainController | null = null;
  /** Ends the "Send once" grant of this dialog. Kept apart from the run controller, which is replaced and cleared. */
  let revokeOnce: (() => void) | null = null;
  function endGrant(): void {
    revokeOnce?.();
    revokeOnce = null;
  }

  function stopExplaining(): void {
    explainAbort?.abort();
    explainAbort = null;
    explainCtl?.close();
    explainCtl = null;
  }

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
  dialog.addEventListener("close", () => {
    controller?.abort();
    endGrant();
    stopExplaining();
  });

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

  function showResult(result: LoadSuccess, loadSignal: AbortSignal): void {
    const { analysis } = result;
    const summary = summaryLine(analysis);
    const hiddenBlocks = analysis.total - analysis.shown;
    let showHidden = false;
    let details: HTMLDetailsElement[] = [];
    const states = new Map<string, SectionState>();
    const labels = new Map<string, string>();
    /** Focused-section keys whose explanations belong to each displayed section. */
    const keysOf = new Map<HTMLDetailsElement, string[]>();
    const explainLine = h("p", { class: "explain-line" });
    const explainControls = h("div", { class: "toolbar" });
    const explainExtra = h("div", { class: "explain-extra" });
    const explainBar = h("div", { class: "explainbar" }, [
      explainLine,
      explainControls,
      explainExtra,
    ]);
    const activity = new ActivityLog();
    const logSummary = h("summary", { text: "Activity log" });
    const logItems = h("ol", { class: "log-items" });
    const logList = h(
      "div",
      {
        class: "log-list",
        attrs: { tabindex: "0", role: "region", "aria-label": "Activity log" },
      },
      [logItems],
    );
    const logBox = h("details", { class: "log" }, [logSummary, logList]);
    logBox.hidden = true;
    // What each request carries from the pull request page, so the owner can see it (REQ-UI-9).
    const contextBody = h("div", { class: "context-body" });
    const contextBox = h("details", { class: "context" }, [
      h("summary", { text: "Pull request context sent with each request" }),
      contextBody,
    ]);
    contextBox.hidden = true;
    /** Keeps every status line, not only the latest, so a run can be read back. */
    const note = (text: string, detail?: string): void => {
      if (!activity.add(text, new Date(), detail)) return;
      const entry = activity.entries()[activity.size - 1];
      if (entry === undefined) return;
      const atEnd = logList.scrollTop + logList.clientHeight >= logList.scrollHeight - 4;
      logItems.append(
        h("li", {}, [
          h("time", { class: "log-time", text: entry.time }),
          ` ${entry.text}`,
          ...(entry.detail === undefined
            ? []
            : [
                h("details", { class: "call-detail" }, [
                  h("summary", { text: "Show request and response" }),
                  h("pre", { text: entry.detail }),
                ]),
              ]),
        ]),
      );
      while (logItems.children.length > MAX_LOG_ENTRIES) logItems.firstElementChild?.remove();
      logSummary.textContent = `Activity log (${activity.size})`;
      logBox.hidden = false;
      // Follow new lines unless the reader has scrolled up.
      if (atEnd) logList.scrollTop = logList.scrollHeight;
    };

    const expand = h("button", { class: "btn", text: "Expand all", attrs: { type: "button" } });
    const collapse = h("button", { class: "btn", text: "Collapse all", attrs: { type: "button" } });
    expand.addEventListener("click", () => details.forEach((d) => (d.open = true)));
    collapse.addEventListener("click", () => details.forEach((d) => (d.open = false)));
    const copyButton = h("button", {
      class: "btn",
      text: "Copy as Markdown",
      attrs: { type: "button" },
    });
    copyButton.hidden = true;
    /** The overview as written, for the export. */
    let overviewMarkdown: string | undefined;
    const toggle = h("button", {
      class: "btn",
      text: "Show hidden changes",
      attrs: { type: "button", "aria-pressed": "false" },
    });

    // Review priority (REQ-UI-10): the sort button shows once any section has a priority.
    const sortButton = h("button", {
      class: "btn",
      text: "Sort by review priority",
      attrs: { type: "button", "aria-pressed": "false" },
    });
    sortButton.hidden = true;
    let sortByPriority = false;
    let sortChosen = false;
    const priorityOf = (element: HTMLDetailsElement): number =>
      Math.max(
        0,
        ...(keysOf.get(element) ?? []).map((key) => {
          const state = states.get(key);
          return state?.kind === "done" ? (state.priority ?? 0) : 0;
        }),
      );
    /** Puts the sections in priority order (highest first, ties and unrated in page order) or back in page order. */
    function applyOrder(): void {
      const ranked = details.some((element) => priorityOf(element) > 0);
      sortButton.hidden = !ranked;
      sortButton.setAttribute("aria-pressed", String(sortByPriority));
      const host = layoutHost.querySelector(".sections");
      if (host === null) return;
      const ordered =
        ranked && sortByPriority
          ? [...details].sort((a, b) => priorityOf(b) - priorityOf(a))
          : details;
      // Moving the elements keeps which are open and where the reader is.
      host.append(...ordered);
    }
    sortButton.addEventListener("click", () => {
      sortChosen = true;
      sortByPriority = !sortByPriority;
      applyOrder();
      const text = sortByPriority
        ? "Sections sorted by review priority, highest first."
        : "Sections in page order.";
      status.textContent = text;
      note(text);
    });

    // The second pass (REQ-UI-11): a short overview of the whole pull request above the sections.
    const overviewText = h("p", { class: "overview-text" });
    const overviewMeta = h("p", { class: "overview-meta" });
    const overviewBox = h(
      "section",
      { class: "overview", attrs: { "aria-label": "Pull request overview" } },
      [h("h3", { text: "Overview" }), overviewText, overviewMeta],
    );
    overviewBox.hidden = true;

    const layoutHost = h("div", { class: "layout-host" });
    /** Copies the explanations in the order shown now, as Markdown (REQ-UI-12). */
    copyButton.addEventListener("click", () => {
      const byKey = new Map(analysis.allSections.map((section) => [section.key, section]));
      const shown = [...layoutHost.querySelectorAll<HTMLDetailsElement>(".sections > details")];
      const sections = shown.flatMap((element) =>
        (keysOf.get(element) ?? []).flatMap((key) => {
          const state = states.get(key);
          const section = byKey.get(key);
          if (state?.kind !== "done" || section === undefined) return [];
          return [
            {
              path: section.filePath,
              lines: { start: section.range.start, end: section.range.end },
              category: state.category,
              priority: state.priority,
              reason: state.reason,
              summary: state.summary,
            },
          ];
        }),
      );
      const text = buildMarkdown({
        repo: `${options.route.owner}/${options.route.repo}`,
        number: options.route.number,
        title: options.title,
        by: [...labels.values()][0],
        overview: overviewMarkdown,
        sections,
      });
      void copyText(text, root).then((copied) => {
        const message = copied
          ? `Copied ${sections.length} ${sections.length === 1 ? "section" : "sections"} as Markdown.`
          : "Could not copy to the clipboard.";
        status.textContent = message;
        note(message);
      });
    });
    function renderLayout(): void {
      const sections = showHidden ? analysis.allSections : analysis.sections;
      details = sections.map((section) => renderSection(section, result.hrefFor(section)));
      keysOf.clear();
      details.forEach((element, index) => {
        const shown = sections[index];
        if (shown !== undefined) keysOf.set(element, focusedKeys(shown));
      });
      layoutHost.replaceChildren(...(details.length > 0 ? [buildLayout(details)] : []));
      paintAll();
      applyOrder();
    }
    /**
     * The focused sections an displayed section covers. In the all-changes view a
     * section can start at a hidden block or join two focused sections, so it is
     * matched by shared blocks rather than by key.
     */
    function focusedKeys(shown: Section): string[] {
      const keys = analysis.sections
        .filter(
          (focused) =>
            focused.fileIndex === shown.fileIndex &&
            focused.hunkIndex === shown.hunkIndex &&
            focused.blocks.some((block) =>
              shown.blocks.some((other) => other.start === block.start),
            ),
        )
        .map((focused) => focused.key);
      return keys.length > 0 ? keys : [shown.key];
    }
    function paintSlot(element: HTMLDetailsElement): void {
      const slot = element.querySelector(".explain");
      if (slot === null) return;
      const keys = keysOf.get(element) ?? [];
      slot.replaceChildren(
        ...keys.flatMap((key) => explanationNodes(states.get(key), labels.get(key) ?? "")),
      );
    }
    function paintAll(): void {
      for (const element of details) paintSlot(element);
    }
    function paintKey(key: string, state: SectionState | undefined, label?: string): void {
      if (state === undefined) states.delete(key);
      else states.set(key, state);
      if (label !== undefined) labels.set(key, label);
      copyButton.hidden = ![...states.values()].some((item) => item.kind === "done");
      for (const element of details) {
        if (keysOf.get(element)?.includes(key) === true) paintSlot(element);
      }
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
          sortButton,
          copyButton,
        ]),
      );
    }
    children.push(explainBar, contextBox, logBox, overviewBox, layoutHost);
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

    const sectionsWhere = (match: (state: SectionState | undefined) => boolean): Section[] =>
      analysis.sections.filter((section) => match(states.get(section.key)));
    const button = (text: string, onClick: () => void): HTMLButtonElement => {
      const element = h("button", { class: "btn", text, attrs: { type: "button" } });
      element.addEventListener("click", onClick);
      return element;
    };
    const setBar = (text: string, controls: HTMLElement[] = []): void => {
      // Replacing the controls would drop focus to the page; keep it inside the dialog.
      const hadFocus = explainBar.contains(root.activeElement);
      explainLine.textContent = text;
      note(text);
      explainControls.replaceChildren(...controls);
      explainExtra.replaceChildren();
      explainBar.removeAttribute("role");
      explainBar.removeAttribute("aria-label");
      if (hadFocus && !explainBar.contains(root.activeElement)) {
        const target = controls[0] ?? explainLine;
        if (target === explainLine) explainLine.setAttribute("tabindex", "-1");
        target.focus();
      }
    };

    /** The consent prompt of section 7.2: Send once, Always for this repo, or Cancel. */
    function askConsent(
      ctl: ExplainController,
      plan: ExplainPlan,
      estimate: string,
      signal: AbortSignal,
    ): Promise<"once" | "always" | null> {
      const question = ctl.redactSecrets
        ? `Send code from ${ctl.repo} to ${ctl.providerName} (${ctl.host})? Secrets are redacted automatically, but redaction is not guaranteed.`
        : `Send code from ${ctl.repo} to ${ctl.providerName} (${ctl.host})? Warning: secret redaction is turned off in settings, so the original code, including any secrets, will be sent.`;
      return new Promise((resolve) => {
        const finish = (answer: "once" | "always" | null): void => resolve(answer);
        const once = button("Send once", () => finish("once"));
        const requests = ctl.preview(plan);
        const full = [
          `System prompt:\n${requests[0]?.system ?? ""}`,
          ...requests.map((r, i) => `Request ${i + 1} of ${requests.length}:\n${r.user}`),
        ].join("\n\n---\n\n");
        const shown =
          full.length > PREVIEW_CHARS
            ? `${full.slice(0, PREVIEW_CHARS)}\n\n[... ${full.length - PREVIEW_CHARS} more characters not shown ...]`
            : full;
        setBar(question, [
          once,
          button("Always for this repo", () => finish("always")),
          button("Cancel", () => finish(null)),
        ]);
        explainBar.setAttribute("role", "group");
        explainBar.setAttribute("aria-label", "Permission to send code");
        explainExtra.replaceChildren(
          h("p", { class: "explain-line", text: estimate }),
          h("details", { class: "preview" }, [
            h("summary", { text: "Preview payload" }),
            h("pre", {
              class: "payload",
              text: shown,
              attrs: { tabindex: "0", role: "region", "aria-label": "Payload that would be sent" },
            }),
          ]),
        );
        // The estimate is shown here, not through setBar, so keep it in the log too.
        note(estimate);
        status.textContent = `${question} ${estimate}`;
        once.focus();
        signal.addEventListener("abort", () => finish(null), { once: true });
      });
    }

    let loggedContext = "";
    function showContext(context: PullContext): void {
      // Each run reloads the settings, so log again only when the context changed.
      const notes = contextNotes(context);
      if (notes.join("\n") !== loggedContext) {
        loggedContext = notes.join("\n");
        for (const line of notes) note(line);
      }
      const parts: HTMLElement[] = [];
      const block = (heading: string, requested: boolean, text: string | undefined): void => {
        const value =
          text !== undefined
            ? h("pre", {
                class: "context-text",
                text,
                attrs: { tabindex: "0", role: "region", "aria-label": `${heading} as sent` },
              })
            : h("p", {
                class: "muted",
                text: requested
                  ? "Not found on this page, so none is sent."
                  : "Turned off in settings.",
              });
        parts.push(h("h3", { class: "context-heading", text: heading }), value);
      };
      block("Title", context.titleRequested, context.title);
      block("Description", context.descriptionRequested, context.description);
      parts.push(
        h("p", {
          class: "muted",
          text: "Shown as it is sent: redacted when redaction is on, and cut to the description limit.",
        }),
      );
      contextBody.replaceChildren(...parts);
      contextBox.hidden = false;
    }

    /**
     * Plans and runs explanations for some sections. Every run resolves the
     * current provider and settings afresh, so a changed provider applies to the
     * next run and existing explanations keep the label they were made with.
     */
    async function planAndRun(sections: Section[]): Promise<void> {
      stopExplaining();
      if (options.explain === undefined || sections.length === 0) return;
      const abort = new AbortController();
      explainAbort = abort;
      const stale = (): boolean => abort.signal.aborted || loadSignal.aborted || !dialog.open;
      setBar("Preparing explanations...");
      let ctl: ExplainController | null;
      try {
        ctl = await options.explain();
      } catch {
        if (!stale()) {
          setBar(
            "Explanations are unavailable: the settings could not be loaded. Close and reopen this dialog to try again.",
          );
        }
        return;
      }
      if (ctl === null || stale()) {
        ctl?.close();
        if (ctl === null) setBar("");
        return;
      }
      explainCtl = ctl;
      if (!sortChosen) sortByPriority = ctl.rankByPriority;
      const label = ctl.label;
      showContext(ctl.pullContext);
      const consent = await ctl.consent();
      if (stale()) return;
      // Cached explanations and exclusions need no provider request, so they show either way.
      const plan = await ctl.plan(sections, result.redacted);
      if (stale()) return;
      for (const [key, state] of plan.states) {
        paintKey(key, state, state.kind === "done" ? label : undefined);
      }
      applyOrder();
      if (consent === null || consent.state === "denied") {
        for (const [key, state] of plan.states) {
          if (state.kind === "pending") paintKey(key, undefined);
        }
        const text =
          consent === null
            ? "Could not check whether this repository may be sent to the provider. Nothing was sent."
            : consent.reason === "settings"
              ? "AI explanations are disabled in settings."
              : "AI explanations are disabled for this repository.";
        setBar(text);
        status.textContent = text;
        return;
      }
      const { tokens, requests, sections: count } = plan.estimate;
      if (count > 0) {
        const estimate = `About ${tokens.toLocaleString("en-US")} estimated input tokens in ${requests} ${requests === 1 ? "request" : "requests"} to ${label} for ${count} ${count === 1 ? "section" : "sections"}${ctl.overview ? ", then one more request with their summaries for the overview" : ""}.`;
        let confirmed = false;
        if (consent.state === "ask") {
          const answer = await askConsent(ctl, plan, estimate, abort.signal);
          if (stale()) return;
          const saved = answer === null ? false : await ctl.grant(answer);
          if (saved && answer === "once") revokeOnce = ctl.endOnce;
          if (answer === null || !saved) {
            for (const [key, state] of plan.states) {
              if (state.kind === "pending") paintKey(key, undefined);
            }
            const text =
              answer === null
                ? "Explanations were not sent."
                : "Could not save your choice. Nothing was sent.";
            setBar(text, actions());
            status.textContent = text;
            return;
          }
          // Agreeing to the prompt, which shows the estimate, is the explicit confirmation.
          confirmed = true;
        }
        if (tokens > ctl.confirmAboveTokens && !confirmed) {
          status.textContent = `${estimate} Confirm to send.`;
          const send = button("Send", () => resolveConfirm(true));
          let resolveConfirm: (value: boolean) => void = () => {};
          const proceed = await new Promise<boolean>((resolve) => {
            resolveConfirm = resolve;
            setBar(estimate, [send, button("Don't send", () => resolve(false))]);
            abort.signal.addEventListener("abort", () => resolve(false), { once: true });
          });
          if (stale()) return;
          if (!proceed) {
            for (const [key, state] of plan.states) {
              if (state.kind === "pending") paintKey(key, undefined);
            }
            setBar("Explanations were not sent.", actions());
            return;
          }
        } else {
          status.textContent = estimate;
        }
        setBar(estimate, [button("Cancel explanations", () => abort.abort())]);
        // A slow model gives no sign of life until it answers, so count the wait aloud.
        const open = new Map<number, number>();
        let sentCount = 0;
        let explained = 0;
        const paintWait = (): void => {
          if (open.size === 0) return;
          const oldest = Math.min(...open.values());
          explainLine.textContent = waitText(label, {
            inFlight: open.size,
            sent: sentCount,
            planned: requests,
            explained,
            sections: count,
            elapsedMs: Date.now() - oldest,
            timeoutMs: ctl.requestTimeoutMs,
          });
        };
        const ticker = setInterval(paintWait, 1000);
        try {
          await ctl.run(plan, abort.signal, {
            onRequest: ({ phase, sent }) => {
              if (phase === "start") {
                open.set(sent, Date.now());
                sentCount = Math.max(sentCount, sent);
                note(`Sent request ${sent} to ${label}.`);
                paintWait();
              } else {
                open.delete(sent);
                // Back to the section count once nothing is open.
                if (open.size === 0 && explained > 0) {
                  explainLine.textContent = `Explained ${explained} of ${count} sections`;
                }
              }
            },
            onFailureDetail: (message, detail) => note(`Request failed: ${message}`, detail),
            onState: (key, state) => {
              if (state.kind === "failed") note(`A section failed: ${state.message}`);
              paintKey(key, state, label);
            },
            onProgress: (done, total) => {
              explained = done;
              // The estimate stays until the first section finishes.
              if (done === 0) return;
              const text = `Explained ${done} of ${total} sections`;
              if (open.size === 0) explainLine.textContent = text;
              else paintWait();
              note(text);
              if (done === total || done % 5 === 0) status.textContent = text;
            },
          });
        } finally {
          clearInterval(ticker);
        }
        applyOrder();
        if (abort.signal.aborted) {
          if (loadSignal.aborted || !dialog.open) return;
          for (const section of sectionsWhere((state) => state?.kind === "pending")) {
            paintKey(section.key, undefined);
          }
          setBar("Explanations cancelled.", actions());
          status.textContent = "Explanations cancelled.";
          return;
        }
      }
      if (ctl.overview) {
        await writeOverview(ctl, label, consent.state === "granted" || count > 0, abort);
        if (stale()) return;
      }
      const failed = sectionsWhere((state) => state?.kind === "failed").length;
      const text =
        failed > 0
          ? `Explanations finished; ${failed} could not be explained.`
          : "Explanations finished.";
      setBar(text, actions());
      status.textContent = text;
    }

    /**
     * The second pass: an overview of the pull request and, when ranking, ratings of
     * all sections together. It sends the summaries only, and only when sending is
     * allowed; otherwise it shows an overview that is already cached. A failure keeps
     * the first-pass results.
     */
    async function writeOverview(
      ctl: ExplainController,
      label: string,
      allowed: boolean,
      abort: AbortController,
    ): Promise<void> {
      const inputs = sectionsWhere((state) => state?.kind === "done").flatMap((section) => {
        const state = states.get(section.key);
        return state?.kind === "done"
          ? [
              {
                key: section.key,
                path: section.filePath,
                category: state.category,
                summary: state.summary,
                priority: state.priority,
              },
            ]
          : [];
      });
      if (inputs.length === 0) return;
      if (allowed) setBar("Writing the overview...", [button("Cancel", () => abort.abort())]);
      const outcome = await ctl.synthesize(inputs, abort.signal, !allowed);
      if (abort.signal.aborted) return;
      if (!outcome.ok) {
        if (outcome.unavailable !== true) {
          note(`Overview unavailable: ${outcome.message}`, outcome.detail);
        }
        return;
      }
      overviewMarkdown = outcome.value.overview;
      overviewText.replaceChildren(...renderInline(outcome.value.overview));
      overviewMeta.textContent = `AI-generated by ${label}`;
      overviewBox.hidden = false;
      for (const [key, rating] of outcome.value.ratings) {
        const state = states.get(key);
        if (state?.kind !== "done") continue;
        paintKey(key, { ...state, priority: rating.priority, reason: rating.reason }, label);
      }
      applyOrder();
      note(
        outcome.value.ratings.size > 0
          ? "Wrote the overview and re-rated the sections together."
          : "Wrote the overview.",
      );
    }

    function actions(): HTMLElement[] {
      const failed = sectionsWhere((state) => state?.kind === "failed");
      const rest = sectionsWhere(
        (state) => state === undefined || (state.kind === "skipped" && state.reason === "limit"),
      );
      const buttons: HTMLElement[] = [];
      if (failed.length > 0) {
        buttons.push(button(`Retry failed (${failed.length})`, () => void planAndRun(failed)));
      }
      if (rest.length > 0) {
        buttons.push(button(`Explain more (${rest.length})`, () => void planAndRun(rest)));
      }
      return buttons;
    }

    void planAndRun(analysis.sections);
  }

  function explanationNodes(state: SectionState | undefined, label: string): Node[] {
    if (state === undefined) return [];
    switch (state.kind) {
      case "pending":
        return [h("p", { class: "explain-state", text: "Explaining..." })];
      case "done":
        return [
          h("p", { class: "explain-text" }, renderInline(state.summary)),
          h("p", { class: "explain-meta" }, [
            ...(state.priority === undefined
              ? []
              : [
                  h("span", {
                    class: "badge priority",
                    text: `Review priority ${state.priority}/5`,
                  }),
                  " ",
                ]),
            h("span", { class: "badge", text: state.category }),
            ` AI-generated by ${label}`,
          ]),
          ...(state.reason === undefined
            ? []
            : [
                h("p", { class: "explain-reason" }, [
                  h("strong", { text: "Why this priority: " }),
                  ...renderInline(state.reason),
                ]),
              ]),
        ];
      case "failed":
        return [h("p", { class: "explain-state bad", text: state.message })];
      case "skipped":
        return [
          h("p", {
            class: "explain-state",
            text: state.reason === "excluded" ? "Excluded from AI." : "Not explained (run limit).",
          }),
        ];
    }
  }

  async function run(): Promise<void> {
    controller?.abort();
    controller = new AbortController();
    const { signal } = controller;
    showLoading();
    const result = await options.load(signal);
    if (signal.aborted) return;
    if (result.ok) showResult(result, signal);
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
      endGrant();
      stopExplaining();
      if (dialog.open) dialog.close();
      dialog.remove();
    },
  };
}
