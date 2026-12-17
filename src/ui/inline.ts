import { h } from "./dom";

/**
 * Turns model text into DOM nodes. The only formatting is backtick code spans;
 * everything else, including anything that looks like HTML, stays plain text
 * (REQ-AI-3).
 */
export function renderInline(text: string): (Node | string)[] {
  const parts = text.split("`");
  // An odd number of backticks leaves the last span unclosed: show it as typed.
  const closed = parts.length % 2 === 1 ? parts.length : parts.length - 1;
  const nodes: (Node | string)[] = [];
  parts.forEach((part, index) => {
    if (part === "" && index !== 0) return;
    if (index % 2 === 1 && index < closed) nodes.push(h("code", { text: part }));
    else nodes.push(index % 2 === 1 ? `\`${part}` : part);
  });
  return nodes;
}
