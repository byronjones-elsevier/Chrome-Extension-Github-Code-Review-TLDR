import { DEFAULT_FILTERS, type Filters } from "../core/filters";
import { DEFAULT_CONTEXT_LINES } from "./constants";
import { DEFAULT_EXCLUDE_GLOBS } from "./exclude-globs";
import type { Settings } from "./settings";

/**
 * The subset of settings the content script needs; contains no provider details.
 * This module stays free of zod so the content script does not load the schemas.
 */
export interface PageSettings {
  filters: Filters;
  contextLines: number;
  explain: {
    language: string;
    detail: "brief" | "standard";
    rankByPriority: boolean;
    overview: boolean;
  };
  limits: {
    concurrency: number;
    maxInputTokensPerRequest: number;
    maxSectionsPerRun: number;
    builtinSectionsPerRequest: number;
    requestTimeoutMs: number;
  };
  privacy: {
    redactSecrets: boolean;
    includePrTitle: boolean;
    includePrDescription: boolean;
    confirmAboveTokens: number;
    excludeGlobs: string[];
  };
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
    explain: {
      language: settings.explain.language,
      detail: settings.explain.detail,
      rankByPriority: settings.explain.rankByPriority,
      overview: settings.explain.overview,
    },
    limits: {
      concurrency: settings.limits.concurrency,
      maxInputTokensPerRequest: settings.limits.maxInputTokensPerRequest,
      maxSectionsPerRun: settings.limits.maxSectionsPerRun,
      builtinSectionsPerRequest: settings.limits.builtinSectionsPerRequest,
      requestTimeoutMs: settings.limits.requestTimeoutMs,
    },
    privacy: {
      redactSecrets: settings.privacy.redactSecrets,
      includePrTitle: settings.privacy.includePrTitle,
      includePrDescription: settings.privacy.includePrDescription,
      confirmAboveTokens: settings.privacy.confirmAboveTokens,
      excludeGlobs: [...settings.privacy.excludeGlobs],
    },
  };
}

export const DEFAULT_PAGE_SETTINGS: PageSettings = {
  filters: { ...DEFAULT_FILTERS },
  contextLines: DEFAULT_CONTEXT_LINES,
  explain: { language: "auto", detail: "standard", rankByPriority: false, overview: true },
  limits: {
    concurrency: 3,
    maxInputTokensPerRequest: 24_000,
    maxSectionsPerRun: 200,
    builtinSectionsPerRequest: 2,
    requestTimeoutMs: 90_000,
  },
  privacy: {
    redactSecrets: true,
    includePrTitle: true,
    includePrDescription: false,
    confirmAboveTokens: 50_000,
    excludeGlobs: [...DEFAULT_EXCLUDE_GLOBS],
  },
};
