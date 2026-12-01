export const RANGE_KEYS = ["24h", "7d", "14d", "30d", "90d", "custom"] as const;
export type RangeKey = (typeof RANGE_KEYS)[number];
export type PresetRangeKey = Exclude<RangeKey, "custom">;

export interface RangeOption {
  key: RangeKey;
  label: string;
  short: string;
}

export const RANGE_OPTIONS: RangeOption[] = [
  { key: "24h", label: "Past 24 hours", short: "24H" },
  { key: "7d", label: "Past 7 days", short: "7D" },
  { key: "14d", label: "Past 14 days", short: "14D" },
  { key: "30d", label: "Past 30 days", short: "30D" },
  { key: "90d", label: "Past 90 days", short: "90D" },
  { key: "custom", label: "Custom range", short: "Custom" },
];

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

export const PRESET_DURATION_MS: Record<PresetRangeKey, number> = {
  "24h": DAY,
  "7d": 7 * DAY,
  "14d": 14 * DAY,
  "30d": 30 * DAY,
  "90d": 90 * DAY,
};

/** Maximum span allowed for a custom range (keeps queries bounded). */
export const MAX_CUSTOM_RANGE_DAYS = 366;

export interface RangeQuery {
  range: RangeKey;
  /** ISO date (YYYY-MM-DD) or full ISO timestamp; only used when range === "custom" */
  from?: string;
  to?: string;
}

export interface ResolvedRange {
  key: RangeKey;
  start: Date;
  end: Date;
}

export function isRangeKey(value: unknown): value is RangeKey {
  return typeof value === "string" && (RANGE_KEYS as readonly string[]).includes(value);
}

function parseDateInput(value: string, endOfDay: boolean): Date | null {
  // Plain dates are interpreted in UTC so server and client agree.
  const plain = /^\d{4}-\d{2}-\d{2}$/.test(value);
  const d = new Date(plain ? `${value}T${endOfDay ? "23:59:59.999" : "00:00:00.000"}Z` : value);
  return Number.isNaN(d.getTime()) ? null : d;
}

export class InvalidRangeError extends Error {
  override name = "InvalidRangeError";
}

/**
 * Turns a range query into concrete start/end instants.
 * Throws InvalidRangeError for malformed custom ranges.
 */
export function resolveRange(query: RangeQuery, now: Date = new Date()): ResolvedRange {
  if (query.range !== "custom") {
    const duration = PRESET_DURATION_MS[query.range];
    return { key: query.range, start: new Date(now.getTime() - duration), end: now };
  }
  if (!query.from || !query.to) throw new InvalidRangeError("Custom range requires both 'from' and 'to'.");
  const start = parseDateInput(query.from, false);
  let end = parseDateInput(query.to, true);
  if (!start || !end) throw new InvalidRangeError("Custom range dates must be valid ISO dates (YYYY-MM-DD).");
  if (end.getTime() > now.getTime()) end = now;
  if (start.getTime() >= end.getTime()) throw new InvalidRangeError("'from' must be before 'to'.");
  if (end.getTime() - start.getTime() > MAX_CUSTOM_RANGE_DAYS * DAY)
    throw new InvalidRangeError(`Custom range cannot exceed ${MAX_CUSTOM_RANGE_DAYS} days.`);
  return { key: "custom", start, end };
}

export function rangeDurationHours(r: { start: Date; end: Date }): number {
  return Math.max(1, (r.end.getTime() - r.start.getTime()) / HOUR);
}

/** Histogram bucket size appropriate for a range length. */
export function bucketSizeMs(r: { start: Date; end: Date }): number {
  const hours = rangeDurationHours(r);
  if (hours <= 48) return HOUR;
  if (hours <= 24 * 16) return 6 * HOUR;
  return DAY;
}

export function toQueryString(q: RangeQuery): string {
  const params = new URLSearchParams({ range: q.range });
  if (q.range === "custom") {
    if (q.from) params.set("from", q.from);
    if (q.to) params.set("to", q.to);
  }
  return params.toString();
}
