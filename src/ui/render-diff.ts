import type { Section } from "../core/blocks";
import type { DiffLine } from "../core/diff-parse";
import { h } from "./dom";

function rangeText(section: Section): string {
  const { side, start, end } = section.range;
  const lines = start === end ? `Line ${start}` : `Lines ${start}–${end}`;
  return side === "old" ? `${lines} (removed)` : lines;
}

function markerOf(line: DiffLine): { symbol: string; label: string } {
  if (line.kind === "add") return { symbol: "+", label: "Added: " };
  if (line.kind === "del") return { symbol: "-", label: "Removed: " };
  return { symbol: " ", label: "Unchanged: " };
}

function renderRow(line: DiffLine): HTMLTableRowElement {
  const { symbol, label } = markerOf(line);
  return h("tr", { class: line.kind }, [
    h("td", { class: "num", text: line.oldNo === undefined ? "" : String(line.oldNo) }),
    h("td", { class: "num", text: line.newNo === undefined ? "" : String(line.newNo) }),
    h("td", { class: "mark" }, [
      h("span", { text: symbol, attrs: { "aria-hidden": "true" } }),
      h("span", { class: "sr-only", text: label }),
    ]),
    h("td", { class: "code" }, [h("code", { text: line.text })]),
  ]);
}

/** Renders one section as a collapsible block with its mini-diff (REQ-UI-4, REQ-A11Y-3). */
export function renderSection(section: Section, githubHref: string): HTMLDetailsElement {
  const label = `${section.filePath}, ${rangeText(section)}`;
  const table = h("table", { class: "diff" }, [
    h("caption", { class: "sr-only", text: `Changes in ${label}` }),
    h("thead", { class: "sr-only" }, [
      h("tr", {}, [
        h("th", { text: "Old line", attrs: { scope: "col" } }),
        h("th", { text: "New line", attrs: { scope: "col" } }),
        h("th", { text: "Change", attrs: { scope: "col" } }),
        h("th", { text: "Code", attrs: { scope: "col" } }),
      ]),
    ]),
    h("tbody", {}, section.lines.map(renderRow)),
  ]);
  const scroller = h(
    "div",
    {
      class: "scroller",
      attrs: { role: "region", "aria-label": `Code for ${label}`, tabindex: "0" },
    },
    [table],
  );
  const link = h("a", {
    class: "ghlink",
    text: "View in GitHub's Files changed",
    attrs: { href: githubHref, target: "_blank", rel: "noopener noreferrer" },
  });
  const details = h("details", { class: "section", attrs: { open: "" } }, [
    h("summary", {}, [
      h("h3", { class: "path", text: section.filePath }),
      h("span", { class: "range", text: rangeText(section) }),
    ]),
    h("div", { class: "section-body" }, [link, scroller]),
  ]);
  details.dataset["key"] = section.key;
  details.dataset["path"] = section.filePath;
  return details;
}
