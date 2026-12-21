export interface LogEntry {
  /** Local time of day, `HH:MM:SS`. */
  time: string;
  text: string;
  /** The call and reply behind an error, shown in a collapsed panel. */
  detail?: string;
}

/** The most entries kept; the oldest are dropped first. */
export const MAX_LOG_ENTRIES = 500;

function clock(now: Date): string {
  const two = (value: number): string => String(value).padStart(2, "0");
  return `${two(now.getHours())}:${two(now.getMinutes())}:${two(now.getSeconds())}`;
}

/**
 * The status lines of one dialog, oldest first. The dialog shows only the
 * latest line in its bar; this keeps the rest so they can be read afterwards.
 * It holds status text and error messages only, never code or keys.
 */
export class ActivityLog {
  private items: LogEntry[] = [];

  /** Adds a line. Empty text and an exact repeat of the previous line are ignored. */
  add(text: string, now: Date = new Date(), detail?: string): boolean {
    const line = text.trim();
    if (line === "") return false;
    // A line with details is never a repeat: each failed request has its own call.
    if (detail === undefined && this.items[this.items.length - 1]?.text === line) return false;
    this.items.push({ time: clock(now), text: line, ...(detail === undefined ? {} : { detail }) });
    if (this.items.length > MAX_LOG_ENTRIES) this.items.shift();
    return true;
  }

  entries(): readonly LogEntry[] {
    return this.items;
  }

  get size(): number {
    return this.items.length;
  }
}
