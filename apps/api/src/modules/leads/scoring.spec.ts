import { DEFAULT_SCORING_WEIGHTS, SERVICE_TYPES } from "@leadlens/shared";
import { type ScoringInput, classify, scoreLead } from "./scoring.js";

const base: ScoringInput = {
  hasWebsite: true,
  websiteReachable: true,
  issues: [],
  opportunities: [],
  offeredServices: [...SERVICE_TYPES],
  contacts: { email: false, phone: false, formOrSocial: false },
  evidence: { pagesCrawled: 0, screenshots: 0, aiCompleted: false },
  weights: DEFAULT_SCORING_WEIGHTS,
};

describe("classify", () => {
  it.each([
    [100, "HIGH"],
    [80, "HIGH"],
    [79, "MEDIUM"],
    [60, "MEDIUM"],
    [59, "LOW"],
    [40, "LOW"],
    [39, "NOT_QUALIFIED"],
    [0, "NOT_QUALIFIED"],
  ])("%i -> %s", (score, priority) => {
    expect(classify(score)).toBe(priority);
  });
});

describe("scoreLead", () => {
  it("never exceeds the criterion maximums and explains every criterion", () => {
    const r = scoreLead({
      ...base,
      issues: Array.from({ length: 12 }, (_, i) => ({ title: `p${i}`, category: "TECHNICAL" as const, severity: "CRITICAL" as const, confidence: 1 })),
      opportunities: Array.from({ length: 6 }, () => ({ service: "WEBSITE_REDESIGN" as const, priority: "HIGH" as const, confidence: 1 })),
      contacts: { email: true, phone: true, formOrSocial: true },
      evidence: { pagesCrawled: 5, screenshots: 2, aiCompleted: true },
    });
    expect(r.total).toBeLessThanOrEqual(100);
    for (const c of r.breakdown) {
      expect(c.points).toBeLessThanOrEqual(c.max);
      expect(c.reasons.length).toBeGreaterThan(0);
    }
    expect(r.breakdown.map((c) => c.max).reduce((a, b) => a + b)).toBe(100);
    expect(r.priority).toBe("HIGH");
  });

  it("scores a healthy, unreachable-by-contact site as not qualified", () => {
    const r = scoreLead({ ...base, evidence: { pagesCrawled: 3, screenshots: 2, aiCompleted: true } });
    expect(r.priority).toBe("NOT_QUALIFIED");
    expect(r.breakdown.find((c) => c.key === "websiteCondition")!.points).toBe(0);
  });

  it("gives a business without a website full website-condition points", () => {
    const r = scoreLead({
      ...base,
      hasWebsite: false,
      websiteReachable: false,
      issues: [{ title: "No website", category: "FUNCTIONALITY", severity: "CRITICAL", confidence: 0.75 }],
      opportunities: [{ service: "WEBSITE_DEVELOPMENT", priority: "HIGH", confidence: 0.75 }],
      contacts: { email: false, phone: true, formOrSocial: false },
    });
    expect(r.breakdown.find((c) => c.key === "websiteCondition")!.points).toBe(25);
    expect(r.breakdown.find((c) => c.key === "serviceSuitability")!.points).toBe(20);
    expect(r.total).toBeGreaterThanOrEqual(60);
  });

  it("only credits services you offer", () => {
    const opp = { service: "CRM" as const, priority: "HIGH" as const, confidence: 0.9 };
    const offered = scoreLead({ ...base, opportunities: [opp] });
    const notOffered = scoreLead({ ...base, opportunities: [opp], offeredServices: ["WEBSITE_REDESIGN"] });
    expect(offered.breakdown.find((c) => c.key === "serviceSuitability")!.points).toBe(20);
    expect(notOffered.breakdown.find((c) => c.key === "serviceSuitability")!.points).toBe(0);
    expect(notOffered.breakdown.find((c) => c.key === "serviceSuitability")!.reasons.join()).toMatch(/Not offered: CRM/);
  });

  it("respects custom weights", () => {
    const weights = { websiteCondition: 50, businessOpportunity: 10, serviceSuitability: 10, contactAvailability: 20, evidenceQuality: 10 };
    const r = scoreLead({ ...base, hasWebsite: false, websiteReachable: false, weights });
    expect(r.breakdown.find((c) => c.key === "websiteCondition")).toMatchObject({ points: 50, max: 50 });
  });
});
