import { z } from "zod";

export const CATEGORIES = [
  "logic",
  "api",
  "config",
  "dependency",
  "test",
  "docs",
  "build",
  "other",
] as const;
export type ExplanationCategory = (typeof CATEGORIES)[number];

/** The name of the single structured-output function every request forces (section 3.6). */
export const SCHEMA_NAME = "report_explanations";

export const explanationSchema = z.object({
  sectionId: z.string(),
  summary: z.string().min(1).max(600),
  category: z.enum(CATEGORIES),
});
export type Explanation = z.infer<typeof explanationSchema>;

/**
 * JSON Schema sent to providers (section 4.3). Length limits are left out
 * because strict structured output on some providers rejects them; the zod
 * schema enforces them on the reply.
 */
export const OUTPUT_JSON_SCHEMA: Record<string, unknown> = {
  type: "object",
  properties: {
    explanations: {
      type: "array",
      items: {
        type: "object",
        properties: {
          sectionId: { type: "string" },
          summary: { type: "string" },
          category: { type: "string", enum: [...CATEGORIES] },
        },
        required: ["sectionId", "summary", "category"],
        additionalProperties: false,
      },
    },
  },
  required: ["explanations"],
  additionalProperties: false,
};

export interface ParsedExplanations {
  found: Map<string, Explanation>;
  /** Requested ids with no valid explanation. */
  missing: string[];
}

/**
 * Validates a model reply against the schema. Each explanation is checked on
 * its own; unknown ids are discarded and the first valid copy of an id wins.
 */
export function parseExplanations(
  value: unknown,
  requested: readonly string[],
): ParsedExplanations {
  const found = new Map<string, Explanation>();
  const list =
    typeof value === "object" && value !== null
      ? (value as { explanations?: unknown }).explanations
      : undefined;
  if (Array.isArray(list)) {
    for (const item of list) {
      const parsed = explanationSchema.safeParse(item);
      if (parsed.success && requested.includes(parsed.data.sectionId)) {
        if (!found.has(parsed.data.sectionId)) found.set(parsed.data.sectionId, parsed.data);
      }
    }
  }
  return { found, missing: requested.filter((id) => !found.has(id)) };
}
