import { PRODUCT_NAME } from "../shared/constants";
import { parsePullRoute, type PullRoute } from "../shared/route";
import { createDialog, type Dialog } from "../ui/dialog";
import { h } from "../ui/dom";
import styles from "../ui/styles.css?inline";
import { loadFocusedDiff } from "./load";

const HOST_ID = "gfd-host";
/** Preferred places for the button, tried in order (REQ-PAGE-2). */
const ANCHORS = [".pr-review-tools", ".gh-header-actions"];

interface Mounted {
  route: PullRoute;
  host: HTMLElement;
  dialog: Dialog;
}

let mounted: Mounted | null = null;

function findAnchor(): Element | null {
  for (const selector of ANCHORS) {
    const found = document.querySelector(selector);
    if (found !== null) return found;
  }
  return null;
}

function sameRoute(a: PullRoute, b: PullRoute): boolean {
  return a.owner === b.owner && a.repo === b.repo && a.number === b.number;
}

function pullTitle(route: PullRoute): string {
  const text = document.querySelector(".js-issue-title")?.textContent?.trim();
  return text !== undefined && text !== "" ? text : `pull request ${route.number}`;
}

/** Places the host in the page: inside the anchor when found, else fixed (REQ-PAGE-2). */
function place(host: HTMLElement): void {
  const anchor = findAnchor();
  if (anchor === null) {
    host.classList.add("fixed");
    document.body.append(host);
  } else {
    host.classList.remove("fixed");
    anchor.prepend(host);
  }
}

function mount(route: PullRoute): void {
  document.getElementById(HOST_ID)?.remove();
  const host = document.createElement("div");
  host.id = HOST_ID;
  const root = host.attachShadow({ mode: __GFD_SHADOW_MODE__ });
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(styles);
  root.adoptedStyleSheets = [sheet];

  const dialog = createDialog(root, {
    route,
    title: pullTitle(route),
    load: (signal) => loadFocusedDiff(route, signal),
  });
  const button = h("button", {
    class: "open-btn",
    text: "TL;DR",
    attrs: { type: "button", "aria-label": `TL;DR: open ${PRODUCT_NAME}` },
  });
  button.addEventListener("click", () => dialog.open());
  root.append(button);
  place(host);
  mounted = { route, host, dialog };
}

function teardown(): void {
  mounted?.dialog.dispose();
  mounted?.host.remove();
  mounted = null;
}

/** Re-evaluates the route and keeps exactly one button on PR pages (REQ-PAGE-3). */
function evaluate(): void {
  const route = parsePullRoute(location.pathname);
  if (route === null) {
    teardown();
    return;
  }
  if (mounted !== null && sameRoute(mounted.route, route)) {
    if (!mounted.host.isConnected || mounted.host.classList.contains("fixed")) {
      place(mounted.host);
    }
    return;
  }
  teardown();
  mount(route);
}

export function startPage(): void {
  for (const type of ["turbo:load", "turbo:render"]) document.addEventListener(type, evaluate);
  window.addEventListener("popstate", () => setTimeout(evaluate, 0));
  evaluate();
}
