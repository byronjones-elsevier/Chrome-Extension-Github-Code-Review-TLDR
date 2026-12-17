import { h } from "../ui/dom";

export interface Field<T extends HTMLElement> {
  row: HTMLElement;
  label: string;
  control: T;
  /** Shows or clears an error under the control and marks it invalid. */
  setError(message: string | null): void;
}

interface Common {
  label: string;
  hint?: string;
}

function build<T extends HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>(
  id: string,
  control: T,
  common: Common,
  inline: boolean,
): Field<T> {
  control.id = id;
  const error = h("p", { class: "error", id: `${id}-error` });
  const describedBy = [`${id}-error`];
  const children: Node[] = [];
  const label = h("label", { text: common.label, attrs: { for: id } });
  if (common.hint !== undefined) {
    describedBy.unshift(`${id}-hint`);
  }
  control.setAttribute("aria-describedby", describedBy.join(" "));
  if (inline) children.push(control, label);
  else children.push(label, control);
  if (common.hint !== undefined)
    children.push(h("p", { class: "hint", id: `${id}-hint`, text: common.hint }));
  children.push(error);
  return {
    row: h("div", { class: inline ? "field check" : "field" }, children),
    label: common.label,
    control,
    setError(message) {
      error.textContent = message ?? "";
      control.setAttribute("aria-invalid", message === null ? "false" : "true");
    },
  };
}

export function inputField(
  id: string,
  common: Common & {
    type: "text" | "number" | "password";
    value: string;
    attrs?: Record<string, string>;
  },
): Field<HTMLInputElement> {
  const control = h("input", { attrs: { type: common.type, ...common.attrs } });
  control.value = common.value;
  return build(id, control, common, false);
}

export function checkField(
  id: string,
  common: Common & { checked: boolean },
): Field<HTMLInputElement> {
  const control = h("input", { attrs: { type: "checkbox" } });
  control.checked = common.checked;
  return build(id, control, common, true);
}

export function selectField(
  id: string,
  common: Common & { value: string; options: readonly (readonly [string, string])[] },
): Field<HTMLSelectElement> {
  const control = h(
    "select",
    {},
    common.options.map(([value, text]) => h("option", { text, attrs: { value } })),
  );
  control.value = common.value;
  return build(id, control, common, false);
}

export function textareaField(
  id: string,
  common: Common & { value: string; rows: number },
): Field<HTMLTextAreaElement> {
  const control = h("textarea", { attrs: { rows: String(common.rows), spellcheck: "false" } });
  control.value = common.value;
  return build(id, control, common, false);
}

export function fieldset(legend: string, children: Node[]): HTMLFieldSetElement {
  return h("fieldset", {}, [h("legend", { text: legend }), ...children]);
}

export interface ErrorSummary {
  element: HTMLElement;
  /** Lists each invalid field with a link to it, or clears the list when `fields` is empty. */
  show(fields: readonly { field: Field<HTMLElement>; message: string }[]): void;
}

/** The summary at the top of a form that lists every error (REQ-A11Y-7). */
export function errorSummary(): ErrorSummary {
  const element = h("div", {
    class: "error-summary",
    attrs: { role: "alert", tabindex: "-1" },
  });
  return {
    element,
    show(fields) {
      if (fields.length === 0) {
        element.replaceChildren();
        return;
      }
      element.replaceChildren(
        h("p", {
          text: `Fix ${fields.length} ${fields.length === 1 ? "field" : "fields"} before saving:`,
        }),
        h(
          "ul",
          {},
          fields.map(({ field, message }) => {
            const link = h("a", {
              text: `${field.label}: ${message}`,
              attrs: { href: `#${field.control.id}` },
            });
            link.addEventListener("click", (event) => {
              event.preventDefault();
              field.control.focus();
            });
            return h("li", {}, [link]);
          }),
        ),
      );
    },
  };
}
