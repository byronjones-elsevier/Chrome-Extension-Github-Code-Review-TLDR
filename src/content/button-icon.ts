const SVG_NS = "http://www.w3.org/2000/svg";

/** One shape of the icon: the element name and its attributes. */
const SHAPES: readonly [string, Record<string, string>][] = [
  [
    "rect",
    {
      x: "10",
      y: "8",
      width: "80",
      height: "106",
      rx: "10",
      fill: "#f6f8fa",
      stroke: "#57606a",
      "stroke-width": "6",
    },
  ],
  ["rect", { x: "22", y: "24", width: "56", height: "13", rx: "3", fill: "#cf222e" }],
  ["rect", { x: "22", y: "44", width: "56", height: "13", rx: "3", fill: "#1a7f37" }],
  ["rect", { x: "22", y: "64", width: "56", height: "13", rx: "3", fill: "#8c959f" }],
  ["rect", { x: "22", y: "84", width: "40", height: "13", rx: "3", fill: "#8c959f" }],
  [
    "line",
    {
      x1: "104",
      y1: "98",
      x2: "119",
      y2: "113",
      stroke: "#ffffff",
      "stroke-width": "13",
      "stroke-linecap": "round",
    },
  ],
  [
    "circle",
    {
      cx: "82",
      cy: "76",
      r: "27",
      fill: "#ffffff",
      "fill-opacity": "0.55",
      stroke: "#ffffff",
      "stroke-width": "9",
    },
  ],
];

/**
 * The extension icon for the page button, drawn inline so the page needs no
 * access to an extension file. It is decorative: the button has its own label.
 * The magnifier is white here because the button is green.
 */
export function buttonIcon(): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", "0 0 128 128");
  svg.setAttribute("class", "open-icon");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");
  for (const [name, attributes] of SHAPES) {
    const shape = document.createElementNS(SVG_NS, name);
    for (const [key, value] of Object.entries(attributes)) shape.setAttribute(key, value);
    svg.append(shape);
  }
  return svg;
}
