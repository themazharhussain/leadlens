import { type EngineIssue, buildOpportunities } from "./opportunity-engine.js";

const issue = (id: string, over: Partial<EngineIssue> = {}): EngineIssue => ({
  id,
  title: `Issue ${id}`,
  evidence: `Evidence for ${id}`,
  evidenceUrl: "https://x.example/",
  severity: "MEDIUM",
  confidence: 0.8,
  suggestedService: "WEBSITE_MAINTENANCE",
  ...over,
});

describe("buildOpportunities", () => {
  it("groups findings by service with the highest severity setting priority", () => {
    const opps = buildOpportunities([
      issue("a", { severity: "LOW" }),
      issue("b", { severity: "HIGH", title: "No HTTPS" }),
      issue("c", { suggestedService: "WEBSITE_REDESIGN", severity: "MEDIUM" }),
      issue("d", { suggestedService: null }),
    ]);
    expect(opps.map((o) => o.service)).toEqual(["WEBSITE_MAINTENANCE", "WEBSITE_REDESIGN"]);
    const maint = opps[0];
    expect(maint.priority).toBe("HIGH");
    expect(maint.problem).toBe("No HTTPS (and 1 related finding)");
    expect(maint.issueIds.sort()).toEqual(["a", "b"]);
    expect(maint.evidence[0].issueId).toBe("b");
    expect(maint.benefit.length).toBeGreaterThan(10);
  });

  it("keeps Claude's wording when it cites real findings, and merges rule evidence into it", () => {
    const opps = buildOpportunities(
      [issue("a", { suggestedService: "BOOKING_SYSTEM" }), issue("b", { suggestedService: "BOOKING_SYSTEM", severity: "HIGH" })],
      [{ service: "BOOKING_SYSTEM", problem: "Customers must phone to book", businessBenefit: "Fills the diary overnight", issueIds: ["a"], priority: "MEDIUM", confidence: "high" }],
    );
    expect(opps).toHaveLength(1);
    expect(opps[0]).toMatchObject({ problem: "Customers must phone to book", benefit: "Fills the diary overnight", priority: "HIGH", confidence: 0.9 });
    expect(opps[0].issueIds.sort()).toEqual(["a", "b"]);
  });

  it("drops AI opportunities that cite no saved finding", () => {
    const opps = buildOpportunities([], [{ service: "CRM", problem: "Needs a CRM", businessBenefit: "x", issueIds: ["ghost"], priority: "HIGH", confidence: "high" }]);
    expect(opps).toEqual([]);
  });
});
