import { describe, expect, it } from "vitest";
import { businessNameKey, normalizeDomain, normalizeWebsiteUrl } from "./url.js";

describe("normalizeDomain", () => {
  it.each([
    ["https://www.Example.com/about?x=1", "example.com"],
    ["example.com", "example.com"],
    ["http://shop.example.co.uk:8080/", "shop.example.co.uk"],
    ["info@example.org", "example.org"],
    ["mailto:info@example.org", "example.org"],
    ["www.example.com.", "example.com"],
  ])("%s -> %s", (input, expected) => {
    expect(normalizeDomain(input)).toBe(expected);
  });

  it.each(["", "   ", "localhost", "http://127.0.0.1", "not a domain", "ftp//x", null, undefined])(
    "rejects %s",
    (input) => {
      expect(normalizeDomain(input as string)).toBeNull();
    },
  );
});

describe("normalizeWebsiteUrl", () => {
  it("adds https to bare domains", () => {
    expect(normalizeWebsiteUrl("example.com")).toBe("https://example.com/");
  });
  it("keeps http and paths, drops hash and credentials", () => {
    expect(normalizeWebsiteUrl("http://user:pw@example.com/a#b")).toBe("http://example.com/a");
  });
  it("rejects non-http schemes and IPs", () => {
    expect(normalizeWebsiteUrl("javascript:alert(1)")).toBeNull();
    expect(normalizeWebsiteUrl("http://10.0.0.1")).toBeNull();
  });
});

describe("businessNameKey", () => {
  it("treats legal suffixes, case and punctuation as equal", () => {
    expect(businessNameKey("The Corner Café Ltd.", "London")).toBe(businessNameKey("corner cafe", "LONDON"));
  });
  it("differs by city", () => {
    expect(businessNameKey("Acme", "Leeds")).not.toBe(businessNameKey("Acme", "York"));
  });
});
