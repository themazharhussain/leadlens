import { describe, expect, it } from "vitest";
import { apiTarget } from "./api-target";

const ORIGIN = "https://api.example.com";

describe("apiTarget", () => {
  it("maps /api paths to the API", () => {
    expect(apiTarget("/api/settings", "?a=1", ORIGIN)?.href).toBe("https://api.example.com/settings?a=1");
  });
  it("refuses paths that would reach another host", () => {
    expect(apiTarget("/api//evil.com/x", "", ORIGIN)).toBeNull();
    expect(apiTarget("/api/\\evil.com", "", ORIGIN)).toBeNull();
    expect(apiTarget("/apix", "", ORIGIN)).toBeNull();
  });
});
