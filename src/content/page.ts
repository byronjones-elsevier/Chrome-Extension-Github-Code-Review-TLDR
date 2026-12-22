import { PRODUCT_NAME } from "../shared/constants";
import { parsePullRoute, type ForgeId, type PullRoute } from "../shared/route";
import { createDialog, type Dialog } from "../ui/dialog";
import { createExplainController } from "./explain-setup";
import { requestProviders, selectProvider } from "./providers-client";
import { h } from "../ui/dom";
import styles from "../ui/styles.css?inline";
import { titleFrom } from "./description";
import { loadFocusedDiff } from "./load";
import { forgeByHost } from "../shared/forges";
import { watchSite } from "./site-watch";
import { buttonIcon } from "./button-icon";

const HOST_ID = "gfd-host";
/** How the host is inserted relative to the element a rule finds. */
interface AnchorRule {
  selector: string;
  /** The element the host goes next to or into; null when the match has none. */
  container: (match: Element) => Element | null;
  insert: "prepend" | "before";
}

interface FoundAnchor {
  container: Element;
  insert: AnchorRule["insert"];
}

/**
 * Preferred places for the button, tried in order (REQ-PAGE-2). The first two
 * are GitHub's classic header. The rest are the new experience, where class
 * names are generated, so they are found through stable attributes: the Files
 * changed view through the gear button's telemetry attribute (the host goes
 * just before the gear's container), and the Conversation view through the page
 * header's actions row, `data-component="PH_Actions"` (the host goes first in
 * the row, before the Preview menu).
 */
const GITHUB_ANCHORS: AnchorRule[] = [
  { selector: ".pr-review-tools", container: (match) => match, insert: "prepend" },
  { selector: ".gh-header-actions", container: (match) => match, insert: "prepend" },
  {
    selector: '[data-telemetry-action="pull_requests.diff_settings.open_menu"]',
    container: (match) => match.parentElement,
    insert: "before",
  },
  { selector: '[data-component="PH_Actions"]', container: (match) => match, insert: "prepend" },
];

/**
 * GitLab's merge request page. The header actions row was not found on the real
 * page, so the toolbar of the changes tab (expand and collapse, preferences) and
 * the reaction row under the description (both confirmed there) are used, and the
 * header row is kept first in case a GitLab layout still has it. When neither
 * is on screen, the button stays at the fixed corner position, which always works.
 */
const GITLAB_ANCHORS: AnchorRule[] = [
  { selector: ".detail-page-header-actions", container: (match) => match, insert: "prepend" },
  {
    selector: 'button[aria-label="Expand all files"]',
    container: (match) => match.parentElement?.parentElement ?? null,
    insert: "prepend",
  },
  { selector: ".js-noteable-awards .awards", container: (match) => match, insert: "prepend" },
];

const ANCHORS: Record<ForgeId, AnchorRule[]> = { github: GITHUB_ANCHORS, gitlab: GITLAB_ANCHORS };

interface Mounted {
  route: PullRoute;
  host: HTMLElement;
  dialog: Dialog;
}

let mounted: Mounted | null = null;

/** Anchors where the host was placed but stayed invisible, so they are not tried again. */
const rejected = new WeakSet<Element>();

function isShown(element: Element): boolean {
  return (
    element.getClientRects().length > 0 && element.checkVisibility({ visibilityProperty: true })
  );
}

/** The first preferred anchor that is on screen. Hidden copies, such as a sticky header, are skipped. */
function findVisibleAnchor(forge: ForgeId): FoundAnchor | null {
  for (const rule of ANCHORS[forge]) {
    for (const match of document.querySelectorAll(rule.selector)) {
      const container = rule.container(match);
      if (container !== null && !rejected.has(container) && isShown(container)) {
        return { container, insert: rule.insert };
      }
    }
  }
  return null;
}

function sameRoute(a: PullRoute, b: PullRoute): boolean {
  return a.forge === b.forge && a.owner === b.owner && a.repo === b.repo && a.number === b.number;
}

/** The title for the dialog header, with a plain fallback so the header is never empty. */
function pullTitle(route: PullRoute): string {
  return titleFrom(document, route.forge) ?? `pull request ${route.number}`;
}

let observer: MutationObserver | null = null;
let checkTimer: ReturnType<typeof setTimeout> | undefined;

function observe(): void {
  observer?.disconnect();
  observer?.observe(document.body, { childList: true, subtree: true });
}

/**
 * Places the host in a visible anchor, or fixed at the corner (REQ-PAGE-2). Our own
 * DOM changes are made while the observer is paused so they do not retrigger it.
 */
function place(host: HTMLElement, route: PullRoute): void {
  observer?.disconnect();
  const anchor = findVisibleAnchor(route.forge);
  let placed = false;
  if (anchor !== null) {
    host.classList.remove("fixed");
    // The page's controls do not leave room for the button: it keeps a gap to the control on
    // its left, and one to the control on its right when it leads a row.
    host.classList.add("anchored");
    host.classList.toggle("leading", anchor.insert === "prepend");
    if (anchor.insert === "prepend") anchor.container.prepend(host);
    else anchor.container.before(host);
    placed = isShown(host);
    if (!placed) rejected.add(anchor.container);
  }
  if (!placed) {
    host.classList.remove("anchored", "leading");
    host.classList.add("fixed");
    document.body.append(host);
  }
  observe();
}

/** Re-places the button when the page removed it, hid it, or revealed a better anchor. */
function ensurePlaced(): void {
  if (mounted === null || mounted.dialog.isOpen()) return;
  const { host } = mounted;
  const fixed = host.classList.contains("fixed");
  if (
    !host.isConnected ||
    !isShown(host) ||
    (fixed && findVisibleAnchor(mounted.route.forge) !== null)
  ) {
    place(host, mounted.route);
  }
}

function scheduleCheck(): void {
  clearTimeout(checkTimer);
  checkTimer = setTimeout(ensurePlaced, 250);
}

function mount(route: PullRoute): void {
  document.getElementById(HOST_ID)?.remove();
  const host = document.createElement("div");
  host.id = HOST_ID;
  const root = host.attachShadow({ mode: __GFD_SHADOW_MODE__ });
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(styles);
  root.adoptedStyleSheets = [sheet];

  // One id per dialog: a "Send once" grant covers this dialog in this tab and nothing else.
  const dialogId = crypto.randomUUID();
  const dialog = createDialog(root, {
    route,
    title: pullTitle(route),
    load: (signal) => loadFocusedDiff(route, signal),
    providers: { load: requestProviders, select: selectProvider },
    explain: () => createExplainController(route, titleFrom(document, route.forge), dialogId),
  });
  const button = h("button", {
    class: "open-btn",
    attrs: { type: "button", "aria-label": `TL;DR: open ${PRODUCT_NAME}` },
  });
  button.append(buttonIcon(), "TL;DR");
  button.addEventListener("click", () => dialog.open());
  root.append(button);
  mounted = { route, host, dialog };
  observer = new MutationObserver(scheduleCheck);
  place(host, route);
}

function teardown(): void {
  clearTimeout(checkTimer);
  observer?.disconnect();
  observer = null;
  mounted?.dialog.dispose();
  mounted?.host.remove();
  mounted = null;
}

/** Re-evaluates the route and keeps exactly one button on PR pages (REQ-PAGE-3). */
function evaluate(): void {
  if (revoked) return;
  const route = parsePullRoute(location.pathname, location.hostname);
  if (route === null) {
    teardown();
    return;
  }
  if (mounted !== null && sameRoute(mounted.route, route)) {
    // A Turbo render may have replaced <body>, so the observer must follow it.
    observe();
    ensurePlaced();
    return;
  }
  teardown();
  mount(route);
}

/** The user took this site's permission away: nothing may stay on the page or run again. */
let revoked = false;

function revoke(): void {
  revoked = true;
  teardown();
}

export function startPage(): void {
  for (const type of ["turbo:load", "turbo:render"]) document.addEventListener(type, evaluate);
  window.addEventListener("popstate", () => setTimeout(evaluate, 0));
  // Only a site the user allowed from settings can be taken away again.
  if (forgeByHost(location.hostname)?.optional === true) watchSite(revoke);
  evaluate();
}
