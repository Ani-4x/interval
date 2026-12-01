import { describe, expect, it } from "vitest";
import { bucketSizeMs, InvalidRangeError, MAX_CUSTOM_RANGE_DAYS, resolveRange, toQueryString } from "./time-range";

const now = new Date("2026-12-01T12:00:00Z");
const DAY = 86_400_000;

describe("resolveRange", () => {
  it.each([
    ["24h", 1],
    ["7d", 7],
    ["14d", 14],
    ["30d", 30],
    ["90d", 90],
  ] as const)("resolves preset %s to a window ending now", (range, days) => {
    const r = resolveRange({ range }, now);
    expect(r.key).toBe(range);
    expect(r.end).toEqual(now);
    expect(now.getTime() - r.start.getTime()).toBe(days * DAY);
  });

  it("interprets plain custom dates as whole UTC days", () => {
    const r = resolveRange({ range: "custom", from: "2026-11-01", to: "2026-11-07" }, now);
    expect(r.start.toISOString()).toBe("2026-11-01T00:00:00.000Z");
    expect(r.end.toISOString()).toBe("2026-11-07T23:59:59.999Z");
  });

  it("clamps a custom end in the future to now", () => {
    const r = resolveRange({ range: "custom", from: "2026-11-20", to: "2027-01-01" }, now);
    expect(r.end).toEqual(now);
  });

  it.each([
    [{ from: "2026-11-01" }, /requires both/],
    [{ from: "not-a-date", to: "2026-11-02" }, /valid ISO dates/],
    [{ from: "2026-11-05", to: "2026-11-01" }, /before/],
    [{ from: "2024-01-01", to: "2026-11-01" }, new RegExp(`exceed ${MAX_CUSTOM_RANGE_DAYS}`)],
  ])("rejects invalid custom range %j", (q, message) => {
    expect(() => resolveRange({ range: "custom", ...q }, now)).toThrow(InvalidRangeError);
    expect(() => resolveRange({ range: "custom", ...q }, now)).toThrow(message);
  });
});

describe("bucketSizeMs / toQueryString", () => {
  it("picks hourly, 6-hourly and daily buckets by span", () => {
    expect(bucketSizeMs({ start: new Date(now.getTime() - DAY), end: now })).toBe(3_600_000);
    expect(bucketSizeMs({ start: new Date(now.getTime() - 7 * DAY), end: now })).toBe(6 * 3_600_000);
    expect(bucketSizeMs({ start: new Date(now.getTime() - 90 * DAY), end: now })).toBe(DAY);
  });

  it("only includes dates for custom ranges", () => {
    expect(toQueryString({ range: "7d", from: "2026-01-01" })).toBe("range=7d");
    expect(toQueryString({ range: "custom", from: "2026-01-01", to: "2026-01-02" })).toBe("range=custom&from=2026-01-01&to=2026-01-02");
  });
});
