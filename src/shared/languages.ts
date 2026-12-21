/** The setting value that means "use the browser's language". */
export const AUTO_LANGUAGE = "auto";

export interface LanguageChoice {
  /** The name written into the prompt, in English. */
  name: string;
  /** Primary BCP 47 subtag. */
  code: string;
}

export const LANGUAGE_CHOICES: readonly LanguageChoice[] = [
  { name: "English", code: "en" },
  { name: "Spanish", code: "es" },
  { name: "French", code: "fr" },
  { name: "German", code: "de" },
  { name: "Japanese", code: "ja" },
  { name: "Portuguese", code: "pt" },
  { name: "Italian", code: "it" },
  { name: "Dutch", code: "nl" },
  { name: "Polish", code: "pl" },
  { name: "Russian", code: "ru" },
  { name: "Turkish", code: "tr" },
  { name: "Chinese", code: "zh" },
  { name: "Korean", code: "ko" },
  { name: "Hindi", code: "hi" },
  { name: "Arabic", code: "ar" },
];

/** What Chrome's built-in model lists as supported for output. */
const BUILTIN_CODES = new Set(["en", "es", "fr", "de", "ja"]);

function primary(tag: string): string {
  return (tag.split(/[-_]/)[0] ?? "").toLowerCase();
}

/** The language name for a browser tag such as "fr-CA", or English when it cannot be named. */
export function nameForTag(tag: string): string {
  const code = primary(tag);
  const known = LANGUAGE_CHOICES.find((choice) => choice.code === code);
  if (known !== undefined) return known.name;
  try {
    const named = new Intl.DisplayNames(["en"], { type: "language" }).of(code);
    if (named !== undefined && named !== code && /^[\p{L} ()-]{2,40}$/u.test(named)) return named;
  } catch {
    // An unknown code; fall through to English.
  }
  return "English";
}

/** The name to put in the prompt: the saved choice, or the browser's language for "auto". */
export function resolveLanguage(setting: string, browserTag: string = navigator.language): string {
  return setting === AUTO_LANGUAGE ? nameForTag(browserTag) : setting;
}

/** The language code Chrome's built-in model is asked for; English when it does not list the language. */
export function builtinCode(languageName: string): string {
  const code = LANGUAGE_CHOICES.find((choice) => choice.name === languageName)?.code ?? "en";
  return BUILTIN_CODES.has(code) ? code : "en";
}
