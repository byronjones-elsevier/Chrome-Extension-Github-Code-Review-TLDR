import { describe, expect, it, vi } from "vitest";
import { descriptionFrom, titleFrom } from "../../src/content/description";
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

describe("titleFrom", () => {
  const withTab = (map: Record<string, string>, tab?: string): Document =>
    ({ ...doc(map), title: tab }) as unknown as Document;

  it("reads the classic header, then the new experience's page header", () => {
    expect(titleFrom(withTab({ ".js-issue-title": "  Fix\n pricing " }))).toBe("Fix pricing");
    expect(titleFrom(withTab({ '[data-component="PH_Title"]': "New header title" }))).toBe(
      "New header title",
    );
  });

  it("falls back to the tab title, without the author, number, or repository", () => {
    expect(
      titleFrom(withTab({}, "Fix pricing by alice · Pull Request #20 · octo/repo · GitHub")),
    ).toBe("Fix pricing");
    expect(titleFrom(withTab({}, "Fix: a · b · Pull Request #3 · octo/repo"))).toBe("Fix: a · b");
    // A "by" inside the title is not mistaken for the author.
    expect(
      titleFrom(withTab({}, "Sort by name by alice · Pull Request #20 · octo/repo · GitHub")),
    ).toBe("Sort by name");
    expect(titleFrom(withTab({}, "Bump x by dependabot[bot] · Pull Request #4 · octo/repo"))).toBe(
      "Bump x",
    );
  });

  it("returns undefined when nothing identifies a title", () => {
    expect(titleFrom(withTab({}, "octo/repo: code"))).toBeUndefined();
    expect(titleFrom(withTab({}))).toBeUndefined();
  });
});
