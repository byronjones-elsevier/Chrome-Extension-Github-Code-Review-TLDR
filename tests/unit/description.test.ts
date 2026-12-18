import { describe, expect, it, vi } from "vitest";
import { descriptionFrom } from "../../src/content/description";
import { MAX_DESCRIPTION_CHARS } from "../../src/shared/constants";

/** A stand-in document that answers `querySelector` from a selector-to-text map. */
function doc(map: Record<string, string>): Document {
  return {
    querySelector: (selector: string) =>
      selector in map ? ({ textContent: map[selector] } as Element) : null,
  } as unknown as Document;
}

describe("descriptionFrom", () => {
  it("reads the first matching description body and tidies blank lines", () => {
    const text = descriptionFrom(
      doc({ ".js-discussion .js-comment-body": "  Adds X.  \n\n\n\nFixes Y.\n" }),
    );
    expect(text).toBe("Adds X.\n\nFixes Y.");
  });

  it("falls back to later selectors and returns undefined when nothing matches", () => {
    expect(descriptionFrom(doc({ '[data-testid="markdown-body"]': "Body" }))).toBe("Body");
    expect(descriptionFrom(doc({}))).toBeUndefined();
    expect(descriptionFrom(doc({ ".js-discussion .js-comment-body": "   \n " }))).toBeUndefined();
  });

  it("bounds what it returns", () => {
    const text = descriptionFrom(doc({ ".js-discussion .js-comment-body": "x".repeat(50_000) }));
    expect(text?.length).toBe(MAX_DESCRIPTION_CHARS + 1);
    vi.restoreAllMocks();
  });
});
