import { describe, expect, it } from "vitest";
import { waitText } from "../../src/ui/wait-text";

const base = {
  inFlight: 1,
  sent: 1,
  planned: 3,
  explained: 0,
  sections: 7,
  elapsedMs: 42_900,
  timeoutMs: 90_000,
};

describe("waitText", () => {
  it("names the model, the wait so far, the timeout, and the sections done", () => {
    expect(waitText("Local (gemma)", base)).toBe(
      "Waiting for Local (gemma): 1 request open (1 of 3 sent), 42 s so far; 0 of 7 sections explained. Each request times out after 90 s.",
    );
  });

  it("pluralizes and does not report more sent than planned when repairs add requests", () => {
    const text = waitText("M", { ...base, inFlight: 2, sent: 4, planned: 3, explained: 3 });
    expect(text).toContain("2 requests open (4 of 4 sent)");
    expect(text).toContain("3 of 7 sections explained");
  });
});
