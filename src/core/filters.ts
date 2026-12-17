/** Which immaterial classes are hidden (REQ-FILT; the settings page arrives in M3). */
export interface Filters {
  formatting: boolean;
  comment: boolean;
  importReorder: boolean;
  moves: boolean;
  renames: boolean;
}

export const DEFAULT_FILTERS: Readonly<Filters> = {
  formatting: true,
  comment: true,
  importReorder: true,
  moves: true,
  renames: true,
};
