import { github } from "./github";
import { gitlab } from "./gitlab";
import type { Forge } from "./types";

export type { Forge, ForgeId, PullRoute, RouteParts } from "./types";

/** The sites the extension works on, one `Forge` each. */
export const FORGES: readonly Forge[] = [github, gitlab];

export function forgeById(id: unknown): Forge | undefined {
  return FORGES.find((forge) => forge.id === id);
}

export function forgeByHost(host: string): Forge | undefined {
  return FORGES.find((forge) => forge.host === host);
}

/** The forge whose pages the address belongs to, or undefined. */
export function forgeOfPageUrl(url: string | undefined): Forge | undefined {
  return FORGES.find((forge) => (url ?? "").startsWith(`https://${forge.host}/`));
}

/** True for the address of a page of a supported site; the worker serves only these senders. */
export function isSupportedPageUrl(url: string | undefined): boolean {
  return FORGES.some((forge) => (url ?? "").startsWith(`https://${forge.host}/`));
}
