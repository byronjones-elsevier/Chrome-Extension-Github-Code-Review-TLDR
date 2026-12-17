import { DEFAULT_FILTERS, type Filters } from "../core/filters";
import { DEFAULT_CONTEXT_LINES } from "./constants";
import type { Settings } from "./settings";

/**
 * The subset of settings the content script needs; contains no provider details.
 * This module stays free of zod so the content script does not load the schemas.
 */
export interface PageSettings {
  filters: Filters;
  contextLines: number;
}

export function pageSettings(settings: Settings): PageSettings {
  return {
    filters: {
      formatting: settings.filters.formatting,
      comment: settings.filters.comment,
      importReorder: settings.filters.importReorder,
      moves: settings.filters.movesAndRenames,
      renames: settings.filters.movesAndRenames,
    },
    contextLines: settings.diff.contextLines,
  };
}

export const DEFAULT_PAGE_SETTINGS: PageSettings = {
  filters: { ...DEFAULT_FILTERS },
  contextLines: DEFAULT_CONTEXT_LINES,
};
