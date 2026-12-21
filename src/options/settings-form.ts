import { AUTO_LANGUAGE, LANGUAGE_CHOICES, nameForTag } from "../shared/languages";
import { validateSettings, type Settings } from "../shared/settings";
import { h } from "../ui/dom";
import {
  checkField,
  errorSummary,
  fieldset,
  inputField,
  selectField,
  textareaField,
  type Field,
} from "./fields";

const RANGE_MESSAGE = "Enter a value in the allowed range.";

/** The non-provider settings sections, edited together and saved with one button. */
export function buildSettingsForm(
  current: Settings,
  onSave: (next: Settings) => void,
  onError: (message: string) => void,
): HTMLFormElement {
  const formatting = checkField("f-formatting", {
    label: "Formatting and whitespace",
    checked: current.filters.formatting,
  });
  const comment = checkField("f-comment", {
    label: "Comment-only changes",
    checked: current.filters.comment,
  });
  const imports = checkField("f-imports", {
    label: "Import reordering",
    checked: current.filters.importReorder,
  });
  const moves = checkField("f-moves", {
    label: "Moves and renames",
    checked: current.filters.movesAndRenames,
  });
  const context = inputField("d-context", {
    label: "Context lines around each change",
    type: "number",
    value: String(current.diff.contextLines),
    attrs: { min: "0", max: "10", step: "1" },
  });

  const consent = selectField("pr-consent", {
    label: "Sending code to a provider",
    value: current.privacy.consentMode,
    options: [
      ["ask", "Ask for each repository"],
      ["allow", "Always allow"],
      ["deny", "Never send code"],
    ],
  });
  const redact = checkField("pr-redact", {
    label: "Redact secrets before sending",
    checked: current.privacy.redactSecrets,
    hint: "A safety net, not a guarantee.",
  });
  const title = checkField("pr-title", {
    label: "Include the pull request title",
    checked: current.privacy.includePrTitle,
  });
  const description = checkField("pr-desc", {
    label: "Include the pull request description",
    checked: current.privacy.includePrDescription,
  });
  const confirm = inputField("pr-confirm", {
    label: "Ask before sending more than this many estimated tokens",
    type: "number",
    value: String(current.privacy.confirmAboveTokens),
    attrs: { min: "1", step: "1" },
  });
  const excludes = textareaField("pr-excludes", {
    label: "Files never sent to a provider",
    value: current.privacy.excludeGlobs.join("\n"),
    rows: 8,
    hint: "One glob per line. These files still appear in the focused diff.",
  });

  // A value saved earlier (or imported) that is not in the list stays selectable.
  const known = new Set(LANGUAGE_CHOICES.map((choice) => choice.name));
  const savedLanguage = current.explain.language;
  const language = selectField("e-language", {
    label: "Explanation language",
    value: savedLanguage,
    options: [
      [AUTO_LANGUAGE, `Browser language (${nameForTag(navigator.language)})`],
      ...(savedLanguage === AUTO_LANGUAGE || known.has(savedLanguage)
        ? []
        : [[savedLanguage, savedLanguage] as const]),
      ...LANGUAGE_CHOICES.map((choice) => [choice.name, choice.name] as const),
    ],
  });
  const detail = selectField("e-detail", {
    label: "Detail",
    value: current.explain.detail,
    options: [
      ["standard", "Standard (up to 3 sentences)"],
      ["brief", "Brief (1 sentence)"],
    ],
  });

  const rank = checkField("e-rank", {
    label: "Rank sections by review priority",
    checked: current.explain.rankByPriority,
    hint: "The AI also rates each section from 1 to 5 for how closely a person should review it, and the dialog lists the highest first. Each request rates its own sections, so ratings are approximate across files.",
  });

  const overview = checkField("e-overview", {
    label: "Write a pull request overview",
    checked: current.explain.overview,
    hint: "After the sections are explained, one more request sends only their summaries, not the code, and asks for a short overview of the pull request. With ranking on, it also rates all sections against each other and gives a reason for each rating, which corrects the per-request ratings.",
  });

  const errorDetails = checkField("e-details", {
    label: "Show request and reply details for failed explanations",
    checked: current.explain.errorDetails,
    hint: "A failed request adds a collapsed panel to the activity log with the call and the reply, so you can see why a provider refused it. The call includes the code that was sent, as shown in the dialog. The key is hidden. Off by default.",
  });

  const limits = [
    ["concurrency", "Parallel requests", "1", "8", current.limits.concurrency],
    [
      "requestTimeoutMs",
      "Request timeout (milliseconds)",
      "5000",
      "300000",
      current.limits.requestTimeoutMs,
    ],
    [
      "maxInputTokensPerRequest",
      "Input tokens per request",
      "2000",
      "200000",
      current.limits.maxInputTokensPerRequest,
    ],
    ["maxSectionsPerRun", "Sections per run", "1", "1000", current.limits.maxSectionsPerRun],
    [
      "builtinSectionsPerRequest",
      "Sections per request (built-in AI)",
      "1",
      "20",
      current.limits.builtinSectionsPerRequest,
    ],
  ] as const;
  const limitFields = limits.map(([key, label, min, max, value]) => ({
    key,
    field: inputField(`l-${key}`, {
      label,
      type: "number",
      value: String(value),
      attrs: { min, max, step: "1" },
    }),
  }));

  const save = h("button", {
    class: "btn primary",
    text: "Save settings",
    attrs: { type: "submit" },
  });
  save.id = "save-settings";
  const summary = errorSummary();
  const form = h("form", { class: "settings-form", attrs: { novalidate: "" } }, [
    summary.element,
    fieldset("Hide these kinds of change", [formatting.row, comment.row, imports.row, moves.row]),
    fieldset("Diff", [context.row]),
    fieldset("Privacy", [
      consent.row,
      redact.row,
      title.row,
      description.row,
      confirm.row,
      excludes.row,
    ]),
    fieldset("Explanations", [language.row, detail.row, rank.row, overview.row, errorDetails.row]),
    fieldset(
      "Limits",
      limitFields.map(({ field }) => field.row),
    ),
    h("div", { class: "actions" }, [save]),
  ]);

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const next: Settings = structuredClone(current);
    next.filters = {
      formatting: formatting.control.checked,
      comment: comment.control.checked,
      importReorder: imports.control.checked,
      movesAndRenames: moves.control.checked,
    };
    next.diff = { contextLines: Number(context.control.value) };
    next.privacy = {
      consentMode: consent.control.value as Settings["privacy"]["consentMode"],
      redactSecrets: redact.control.checked,
      includePrTitle: title.control.checked,
      includePrDescription: description.control.checked,
      confirmAboveTokens: Number(confirm.control.value),
      excludeGlobs: excludes.control.value
        .split("\n")
        .map((line) => line.trim())
        .filter((line) => line !== ""),
    };
    next.explain = {
      language: language.control.value,
      detail: detail.control.value as Settings["explain"]["detail"],
      rankByPriority: rank.control.checked,
      overview: overview.control.checked,
      errorDetails: errorDetails.control.checked,
    };
    const limitValues = Object.fromEntries(
      limitFields.map(({ key, field }) => [key, Number(field.control.value)]),
    );
    next.limits = limitValues as Settings["limits"];

    const controls: Record<string, Field<HTMLElement>> = {
      "diff.contextLines": context,
      "privacy.confirmAboveTokens": confirm,
      "privacy.excludeGlobs": excludes,
      "explain.language": language,
      ...Object.fromEntries(limitFields.map(({ key, field }) => [`limits.${key}`, field])),
    };
    for (const field of Object.values(controls)) field.setError(null);
    const checked = validateSettings(next);
    if (!checked.ok) {
      // A nested path such as `privacy.excludeGlobs.0` belongs to the control for `privacy.excludeGlobs`.
      const owners = new Set<Field<HTMLElement>>();
      for (const path of checked.fields) {
        const owner = Object.entries(controls).find(
          ([name]) => path === name || path.startsWith(`${name}.`),
        );
        if (owner !== undefined) owners.add(owner[1]);
      }
      const shown: { field: Field<HTMLElement>; message: string }[] = [];
      for (const field of owners) {
        field.setError(RANGE_MESSAGE);
        shown.push({ field, message: RANGE_MESSAGE });
      }
      summary.show(shown);
      if (shown.length === 0) onError(`Check these sections: ${checked.keys.join(", ")}.`);
      shown[0]?.field.control.focus();
      return;
    }
    summary.show([]);
    onSave(checked.settings);
  });
  return form;
}
