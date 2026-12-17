import { isValidRouteParts } from "./route";
import type { DiffError } from "./errors";

export interface DiffRequest {
  type: "diff";
  owner: string;
  repo: string;
  number: number;
}

export type DiffResponse =
  { ok: true; text: string; truncated: boolean } | { ok: false; error: DiffError };

export function isDiffRequest(value: unknown): value is DiffRequest {
  if (typeof value !== "object" || value === null) return false;
  const record = value as Record<string, unknown>;
  return (
    record["type"] === "diff" &&
    isValidRouteParts(record["owner"], record["repo"], record["number"])
  );
}
