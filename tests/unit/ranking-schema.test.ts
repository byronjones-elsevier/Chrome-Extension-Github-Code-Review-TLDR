import { describe, expect, it } from "vitest";
import { buildSystemPrompt } from "../../src/ai/prompt";
import { parseExplanations } from "../../src/ai/schema";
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
