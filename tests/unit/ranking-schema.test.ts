import { describe, expect, it } from "vitest";
import {
  buildSynthesisSystemPrompt,
  buildSynthesisUserPrompt,
  buildSystemPrompt,
} from "../../src/ai/prompt";
import {
  OVERVIEW_JSON_SCHEMA,
  parseExplanations,
  parseSynthesis,
  SYNTHESIS_JSON_SCHEMA,
  synthesisSchemaFor,
} from "../../src/ai/schema";
import { portMessageSchema } from "../../src/shared/messages";
import { defaultSettings } from "../../src/shared/settings";

const reply = (priority: unknown): unknown => ({
  explanations: [{ sectionId: "a", summary: "S", category: "logic", priority }],
});

describe("priority in the model reply", () => {
  it("keeps a valid priority", () => {
    expect(parseExplanations(reply(4), ["a"]).found.get("a")?.priority).toBe(4);
  });

  it("drops an invalid priority but keeps the explanation", () => {
    for (const bad of [0, 6, 2.5, "high", null]) {
      const found = parseExplanations(reply(bad), ["a"]).found.get("a");
      expect(found?.summary).toBe("S");
      expect(found?.priority).toBeUndefined();
    }
  });

  it("accepts a reply with no priority", () => {
    expect(parseExplanations(reply(undefined), ["a"]).found.get("a")?.priority).toBeUndefined();
  });
});

describe("ranking switches", () => {
  it("defaults to off in the settings", () => {
    expect(defaultSettings().explain.rankByPriority).toBe(false);
  });

  it("adds the rating instruction to the prompt only when on", () => {
    const base = { language: "English", detail: "standard" as const };
    expect(buildSystemPrompt(base)).not.toContain("priority");
    expect(buildSystemPrompt({ ...base, rankByPriority: true })).toContain("priority from 1 to 5");
  });

  it("lets the page mark a request as ranked, and nothing else extra", () => {
    const message = {
      type: "explain",
      requestId: "r1",
      providerId: "p",
      endpoint: "a".repeat(64),
      dialogId: "aaaaaaaa-1111",
      repo: "o/r",
      system: "s",
      user: "u",
      schemaName: "report_explanations",
    };
    expect(portMessageSchema.safeParse(message).success).toBe(true);
    expect(portMessageSchema.safeParse({ ...message, ranked: true }).success).toBe(true);
  });
});

describe("second pass schema and prompt (REQ-AI-10)", () => {
  it("picks the schema by mode and parses a reply", () => {
    expect(synthesisSchemaFor("overview")).toBe(OVERVIEW_JSON_SCHEMA);
    expect(synthesisSchemaFor("ranked")).toBe(SYNTHESIS_JSON_SCHEMA);
    const reply = {
      overview: " Does a thing. ",
      sections: [
        { sectionId: "s1", priority: 4, reason: "Core logic." },
        { sectionId: "s1", priority: 1, reason: "A repeat is ignored." },
        { sectionId: "s2", priority: 0, reason: "Out of range." },
        { sectionId: "zz", priority: 3, reason: "Unknown id." },
      ],
    };
    const parsed = parseSynthesis(reply, ["s1", "s2"], "ranked");
    expect(parsed?.overview).toBe("Does a thing.");
    expect([...(parsed?.ratings ?? [])]).toEqual([["s1", { priority: 4, reason: "Core logic." }]]);
    expect(parseSynthesis(reply, ["s1", "s2"], "overview")?.ratings.size).toBe(0);
  });

  it("needs a usable overview", () => {
    expect(parseSynthesis({ overview: "  " }, [], "overview")).toBeNull();
    expect(parseSynthesis("text", [], "overview")).toBeNull();
    expect(parseSynthesis({ sections: [] }, [], "ranked")).toBeNull();
  });

  it("keeps the code out of the prompt and asks for the language", () => {
    const system = buildSynthesisSystemPrompt({ language: "French", mode: "ranked" });
    expect(system).toContain("not the code");
    expect(system).toContain("French");
    expect(system).toContain("1 to 5");
    expect(buildSynthesisSystemPrompt({ language: "French", mode: "overview" })).not.toContain(
      "1 to 5",
    );
    const user = buildSynthesisUserPrompt(
      [{ id: "s1", path: "a.ts", category: "logic", priority: 3, summary: "Adds a check." }],
      { title: "T", language: "French" },
    );
    expect(user).toContain("Id: s1");
    expect(user).toContain("First-pass priority: 3");
    expect(user).toContain("Reminder: write in French.");
  });

  it("is on by default", () => {
    expect(defaultSettings().explain.overview).toBe(true);
  });
});
