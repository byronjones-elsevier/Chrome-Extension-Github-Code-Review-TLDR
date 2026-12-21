import { forgeById } from "../shared/forges";
import { analyze } from "../core/analyze";
import type { Section } from "../core/blocks";
import { parseDiff } from "../core/diff-parse";
import { sha256Hex } from "../core/hash";
import { redactHunks } from "../core/redact";
import { diffError } from "../shared/errors";
import { MAX_FILES } from "../shared/constants";
import type { PullRoute } from "../shared/route";
import type { LoadResult } from "../ui/dialog";
import { requestDiff } from "./diff-client";
import { requestPageSettings } from "./settings-client";

/** Fetches, parses, and analyzes the pull request diff for the dialog. */
export async function loadFocusedDiff(route: PullRoute, signal: AbortSignal): Promise<LoadResult> {
  const response = await requestDiff(route);
  if (signal.aborted || !response.ok) {
    return response.ok ? { ok: false, error: diffError("github_network") } : response;
  }
  try {
    const parsed = parseDiff(response.text, { truncated: response.truncated, maxFiles: MAX_FILES });
    if (response.text.trim() !== "" && parsed.files.length === 0 && parsed.skipped.length === 0) {
      return { ok: false, error: diffError("parse") };
    }
    const settings = await requestPageSettings();
    const analysis = await analyze(parsed, settings.contextLines, settings.filters);
    const base = forgeById(route.forge)?.filesUrl(route) ?? "";
    const hashes = new Map<string, string>();
    for (const section of analysis.allSections) {
      if (!hashes.has(section.filePath)) {
        hashes.set(section.filePath, await sha256Hex(section.filePath));
      }
    }
    const hrefFor = (section: Section): string => {
      const side = section.range.side === "new" ? "R" : "L";
      return `${base}#diff-${hashes.get(section.filePath) ?? ""}${side}${section.range.start}`;
    };
    const result: LoadResult = { ok: true, analysis, hrefFor, redacted: redactHunks(parsed.files) };
    if (response.truncated) {
      result.notice = `Diff too large; showing the first ${parsed.files.length} files.`;
    } else if (parsed.skipped.length > 0) {
      result.notice = `${parsed.skipped.length} files were skipped (see the list below).`;
    }
    return result;
  } catch {
    return { ok: false, error: diffError("parse") };
  }
}
