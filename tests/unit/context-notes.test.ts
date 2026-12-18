import { describe, expect, it } from "vitest";
import type { PullContext } from "../../src/ai/orchestrator";
import { contextNotes } from "../../src/ui/context-notes";

const base: PullContext = {
  titleRequested: true,
  title: "Fix pricing",
  descriptionRequested: true,
  description: "Rounds prices to cents.",
  descriptionCut: false,
};

describe("contextNotes", () => {
  it("names the title and description with their values", () => {
    expect(contextNotes(base)).toEqual([
      'Pull request title: included, "Fix pricing".',
      'Pull request description: included (23 characters), "Rounds prices to cents.".',
    ]);
  });

  it("says when a setting is off or the text was not found, and when it was cut", () => {
    const notes = contextNotes({
      ...base,
      titleRequested: false,
      title: undefined,
      description: undefined,
    });
    expect(notes[0]).toContain("turned off in settings");
    expect(notes[1]).toContain("not found on this page");
    expect(contextNotes({ ...base, titleRequested: true, title: undefined })[0]).toContain(
      "not found on this page",
    );
    expect(contextNotes({ ...base, descriptionCut: true })[1]).toContain("cut to the limit");
  });

  it("keeps a long value to one short line", () => {
    const line = contextNotes({ ...base, description: `${"a ".repeat(500)}end` })[1] ?? "";
    expect(line.length).toBeLessThan(260);
    expect(line).toContain("...");
  });
});
