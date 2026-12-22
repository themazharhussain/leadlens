import {
  type IssueCategory,
  type LeadPriority,
  type Priority,
  type ScoreCriterion,
  type ScoringWeights,
  SERVICE_LABELS,
  type ServiceType,
  type Severity,
} from "@leadlens/shared";

/**
 * Backend lead scoring. Deterministic and explainable: every point comes with a reason.
 * Claude never sets the score; it only contributes findings that are scored like any other.
 */
export interface ScoringInput {
  hasWebsite: boolean;
  websiteReachable: boolean;
  issues: { title: string; category: IssueCategory; severity: Severity; confidence: number }[];
  opportunities: { service: ServiceType; priority: Priority; confidence: number }[];
  offeredServices: ServiceType[];
  contacts: { email: boolean; phone: boolean; formOrSocial: boolean };
  evidence: { pagesCrawled: number; screenshots: number; aiCompleted: boolean };
  weights: ScoringWeights;
}

export interface ScoreResult {
  total: number;
  priority: LeadPriority;
  breakdown: ScoreCriterion[];
}

const CONDITION_POINTS: Record<Severity, number> = { LOW: 1, MEDIUM: 2, HIGH: 4, CRITICAL: 6 };
const CONDITION_CATEGORIES: IssueCategory[] = ["DESIGN", "TECHNICAL", "MOBILE", "PERFORMANCE", "SECURITY", "SEO", "CONTENT"];
const OPPORTUNITY_POINTS: Record<Priority, number> = { HIGH: 3, MEDIUM: 2, LOW: 1 };

export function classify(total: number): LeadPriority {
  if (total >= 80) return "HIGH";
  if (total >= 60) return "MEDIUM";
  if (total >= 40) return "LOW";
  return "NOT_QUALIFIED";
}

const clamp01 = (n: number) => Math.max(0, Math.min(1, n));

export function scoreLead(input: ScoringInput): ScoreResult {
  const w = input.weights;
  const breakdown: ScoreCriterion[] = [];

  // 1. Website condition: the worse the site, the stronger the case for our services.
  {
    const reasons: string[] = [];
    let ratio: number;
    if (!input.hasWebsite) {
      ratio = 1;
      reasons.push("No website: everything needs building");
    } else if (!input.websiteReachable) {
      ratio = 1;
      reasons.push("Website does not load");
    } else {
      const relevant = input.issues.filter((i) => CONDITION_CATEGORIES.includes(i.category));
      const raw = relevant.reduce((sum, i) => sum + CONDITION_POINTS[i.severity] * Math.max(0.5, i.confidence), 0);
      ratio = clamp01(raw / 16);
      const worst = [...relevant].sort((a, b) => CONDITION_POINTS[b.severity] - CONDITION_POINTS[a.severity]).slice(0, 3);
      if (worst.length) reasons.push(...worst.map((i) => `${i.severity.toLowerCase()}: ${i.title}`));
      else reasons.push("No design, technical or mobile problems found");
      if (relevant.length > 3) reasons.push(`${relevant.length - 3} more website problems`);
    }
    breakdown.push({ key: "websiteCondition", label: "Website condition", points: Math.round(ratio * w.websiteCondition), max: w.websiteCondition, reasons });
  }

  // 2. Business opportunity: how many evidence-backed opportunities, and how important.
  {
    const raw = input.opportunities.reduce((sum, o) => sum + OPPORTUNITY_POINTS[o.priority], 0);
    const ratio = clamp01(raw / 8);
    const reasons = input.opportunities.length
      ? input.opportunities.slice(0, 4).map((o) => `${o.priority.toLowerCase()} priority: ${SERVICE_LABELS[o.service]}`)
      : ["No evidence-backed opportunities"];
    breakdown.push({ key: "businessOpportunity", label: "Business opportunity", points: Math.round(ratio * w.businessOpportunity), max: w.businessOpportunity, reasons });
  }

  // 3. Service suitability: do the opportunities match services we actually offer?
  {
    const offered = new Set(input.offeredServices);
    const matched = input.opportunities.filter((o) => offered.has(o.service));
    const unmatched = input.opportunities.filter((o) => !offered.has(o.service));
    const matchedWeight = matched.reduce((sum, o) => sum + OPPORTUNITY_POINTS[o.priority], 0);
    const ratio = clamp01(matchedWeight / 3);
    const reasons: string[] = [];
    if (matched.length) reasons.push(`Matches services you offer: ${matched.map((o) => SERVICE_LABELS[o.service]).join(", ")}`);
    if (unmatched.length) reasons.push(`Not offered: ${unmatched.map((o) => SERVICE_LABELS[o.service]).join(", ")}`);
    if (!input.opportunities.length) reasons.push("Nothing to match yet");
    breakdown.push({ key: "serviceSuitability", label: "Service suitability", points: Math.round(ratio * w.serviceSuitability), max: w.serviceSuitability, reasons });
  }

  // 4. Contact availability: can we actually reach them?
  {
    const { email, phone, formOrSocial } = input.contacts;
    const ratio = (email ? 0.5 : 0) + (phone ? 0.3 : 0) + (formOrSocial ? 0.2 : 0);
    const reasons = [
      email ? "Public email found" : "No public email",
      phone ? "Phone number found" : "No phone number",
      formOrSocial ? "Contact form or social profile found" : "No contact form or social profile",
    ];
    breakdown.push({ key: "contactAvailability", label: "Contact availability", points: Math.round(ratio * w.contactAvailability), max: w.contactAvailability, reasons });
  }

  // 5. Evidence quality: how much of this is measured, not assumed.
  {
    const reasons: string[] = [];
    let ratio = 0;
    if (!input.hasWebsite) {
      ratio = 0.6;
      reasons.push("Based on the absence of a website in the business record");
    } else if (!input.websiteReachable) {
      ratio = 0.6;
      reasons.push("Based on a failed load of the website");
    } else {
      const { pagesCrawled, screenshots, aiCompleted } = input.evidence;
      if (pagesCrawled >= 1) {
        ratio += 0.3;
        reasons.push(`${pagesCrawled} page${pagesCrawled > 1 ? "s" : ""} inspected`);
      }
      if (pagesCrawled >= 3) ratio += 0.15;
      if (screenshots > 0) {
        ratio += 0.15;
        reasons.push(`${screenshots} screenshot${screenshots > 1 ? "s" : ""} captured`);
      }
      if (aiCompleted) {
        ratio += 0.2;
        reasons.push("Claude reviewed the evidence");
      } else reasons.push("No AI review (rule checks only)");
      const conf = input.issues.length ? input.issues.reduce((s, i) => s + i.confidence, 0) / input.issues.length : 0;
      ratio += 0.2 * conf;
      if (input.issues.length) reasons.push(`Average finding confidence ${Math.round(conf * 100)}%`);
    }
    breakdown.push({ key: "evidenceQuality", label: "Evidence quality", points: Math.round(clamp01(ratio) * w.evidenceQuality), max: w.evidenceQuality, reasons });
  }

  const total = Math.min(100, breakdown.reduce((sum, c) => sum + c.points, 0));
  return { total, priority: classify(total), breakdown };
}
