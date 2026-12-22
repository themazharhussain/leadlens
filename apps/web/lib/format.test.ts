import { describe, expect, it } from "vitest";
import { formatBytes, formatLocation, formatMs, humanize, pct } from "./format";

describe("format helpers", () => {
  it("formats sizes, durations and percentages", () => {
    expect(formatBytes(0)).toBe("—");
    expect(formatBytes(512)).toBe("512 B");
    expect(formatBytes(2048)).toBe("2 KB");
    expect(formatBytes(1.5 * 1024 * 1024)).toBe("1.5 MB");
    expect(formatMs(null)).toBe("—");
    expect(formatMs(850)).toBe("850 ms");
    expect(formatMs(4500)).toBe("4.5 s");
    expect(pct(0.79)).toBe("79%");
  });
  it("humanizes enum values", () => {
    expect(humanize("PENDING_ANALYSIS")).toBe("Pending analysis");
  });
});

describe("formatLocation", () => {
  it("drops repeated parts and keeps the order", () => {
    expect(formatLocation({ location: "Leeds, GB", city: "Leeds", country: "GB" })).toBe("Leeds, GB");
    expect(formatLocation({ location: "12 High Street, Leeds", city: "Leeds", country: "GB" })).toBe("12 High Street, Leeds, GB");
    expect(formatLocation({ location: null, city: null, country: null })).toBe("");
  });
});
