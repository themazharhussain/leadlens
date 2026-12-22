import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS, businessCreateSchema, discoverySearchSchema, settingsSchema } from "./schemas.js";

describe("businessCreateSchema", () => {
  it("turns empty strings into null and validates email", () => {
    const out = businessCreateSchema.parse({ name: " Acme ", email: "", city: "" });
    expect(out.name).toBe("Acme");
    expect(out.email).toBeNull();
    expect(out.city).toBeNull();
    expect(businessCreateSchema.safeParse({ name: "x", email: "nope" }).success).toBe(false);
  });
  it("requires a name", () => {
    expect(businessCreateSchema.safeParse({ name: "  " }).success).toBe(false);
  });
});

describe("discoverySearchSchema", () => {
  it("needs at least one filter", () => {
    expect(discoverySearchSchema.safeParse({}).success).toBe(false);
    expect(discoverySearchSchema.safeParse({ industry: "Restaurants" }).success).toBe(true);
  });
  it("upper-cases country codes and rejects names", () => {
    expect(discoverySearchSchema.parse({ country: "gb" }).country).toBe("GB");
    expect(discoverySearchSchema.safeParse({ country: "United Kingdom" }).success).toBe(false);
  });
});

describe("settingsSchema", () => {
  it("accepts defaults", () => {
    expect(settingsSchema.safeParse(DEFAULT_SETTINGS).success).toBe(true);
  });
  it("rejects weights that do not add up to 100", () => {
    const bad = { ...DEFAULT_SETTINGS, scoringWeights: { ...DEFAULT_SETTINGS.scoringWeights, evidenceQuality: 50 } };
    expect(settingsSchema.safeParse(bad).success).toBe(false);
  });
});
