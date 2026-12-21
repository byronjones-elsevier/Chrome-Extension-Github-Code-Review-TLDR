import { describe, expect, it } from "vitest";
import {
  AUTO_LANGUAGE,
  builtinCode,
  LANGUAGE_CHOICES,
  nameForTag,
  resolveLanguage,
} from "../../src/shared/languages";

describe("explanation language", () => {
  it("names the browser language from its tag", () => {
    expect(nameForTag("fr-CA")).toBe("French");
    expect(nameForTag("en-US")).toBe("English");
    expect(nameForTag("pt_BR")).toBe("Portuguese");
    expect(nameForTag("sv-SE")).toBe("Swedish");
  });

  it("falls back to English for a tag it cannot name", () => {
    expect(nameForTag("")).toBe("English");
    expect(nameForTag("xx")).toBe("English");
  });

  it("resolves auto to the browser language and keeps a chosen language", () => {
    expect(resolveLanguage(AUTO_LANGUAGE, "de-DE")).toBe("German");
    expect(resolveLanguage("Japanese", "de-DE")).toBe("Japanese");
    expect(resolveLanguage("Klingon", "de-DE")).toBe("Klingon");
  });

  it("asks the built-in model only for languages Chrome lists", () => {
    expect(builtinCode("French")).toBe("fr");
    expect(builtinCode("Japanese")).toBe("ja");
    expect(builtinCode("Polish")).toBe("en");
    expect(builtinCode("Klingon")).toBe("en");
  });

  it("lists each choice once", () => {
    const names = LANGUAGE_CHOICES.map((choice) => choice.name);
    expect(new Set(names).size).toBe(names.length);
  });
});
