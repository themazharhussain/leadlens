import { CONFIDENCE_VALUE, type Priority, SERVICE_BENEFITS, SERVICE_LABELS, type ServiceType, type Severity } from "@leadlens/shared";

/** A saved finding, as the engine needs it. */
export interface EngineIssue {
  id: string;
  title: string;
  evidence: string;
  evidenceUrl: string | null;
  severity: Severity;
  confidence: number;
  suggestedService: ServiceType | null;
}

/** A Claude-proposed opportunity whose findings were already mapped to saved issue ids. */
export interface AiOpportunityInput {
  service: ServiceType;
  problem: string;
  businessBenefit: string;
  issueIds: string[];
  priority: Priority;
  confidence: "low" | "medium" | "high";
}

export interface OpportunityDraft {
  service: ServiceType;
  problem: string;
  benefit: string;
  priority: Priority;
  confidence: number;
  issueIds: string[];
  evidence: { issueId: string; title: string; evidence: string; evidenceUrl: string | null }[];
}

const SEVERITY_TO_PRIORITY: Record<Severity, Priority> = { CRITICAL: "HIGH", HIGH: "HIGH", MEDIUM: "MEDIUM", LOW: "LOW" };
const PRIORITY_RANK: Record<Priority, number> = { HIGH: 3, MEDIUM: 2, LOW: 1 };
const SEVERITY_RANK: Record<Severity, number> = { CRITICAL: 4, HIGH: 3, MEDIUM: 2, LOW: 1 };

/**
 * Turns findings into service opportunities. An opportunity exists only when at least one
 * saved finding backs it: Claude's suggestions without evidence are dropped.
 */
export function buildOpportunities(issues: EngineIssue[], aiOpportunities: AiOpportunityInput[] = []): OpportunityDraft[] {
  const byId = new Map(issues.map((i) => [i.id, i]));
  const result = new Map<ServiceType, OpportunityDraft>();

  const evidenceFor = (ids: string[]) =>
    ids
      .map((id) => byId.get(id))
      .filter((i): i is EngineIssue => !!i)
      .sort((a, b) => SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity])
      .map((i) => ({ issueId: i.id, title: i.title, evidence: i.evidence, evidenceUrl: i.evidenceUrl }));

  // 1. Claude's opportunities, kept only when they cite real findings.
  for (const ai of aiOpportunities) {
    const ids = [...new Set(ai.issueIds.filter((id) => byId.has(id)))];
    if (ids.length === 0) continue;
    const existing = result.get(ai.service);
    if (existing) {
      existing.issueIds = [...new Set([...existing.issueIds, ...ids])];
      existing.evidence = evidenceFor(existing.issueIds);
      if (PRIORITY_RANK[ai.priority] > PRIORITY_RANK[existing.priority]) existing.priority = ai.priority;
      continue;
    }
    result.set(ai.service, {
      service: ai.service,
      problem: ai.problem,
      benefit: ai.businessBenefit,
      priority: ai.priority,
      confidence: CONFIDENCE_VALUE[ai.confidence],
      issueIds: ids,
      evidence: evidenceFor(ids),
    });
  }

  // 2. Every finding with a suggested service backs (or creates) that service's opportunity.
  const grouped = new Map<ServiceType, EngineIssue[]>();
  for (const issue of issues) {
    if (!issue.suggestedService) continue;
    grouped.set(issue.suggestedService, [...(grouped.get(issue.suggestedService) ?? []), issue]);
  }
  for (const [service, group] of grouped) {
    group.sort((a, b) => SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity] || b.confidence - a.confidence);
    const top = group[0];
    const priority = SEVERITY_TO_PRIORITY[top.severity];
    const existing = result.get(service);
    if (existing) {
      existing.issueIds = [...new Set([...existing.issueIds, ...group.map((g) => g.id)])];
      existing.evidence = evidenceFor(existing.issueIds);
      if (PRIORITY_RANK[priority] > PRIORITY_RANK[existing.priority]) existing.priority = priority;
      continue;
    }
    const others = group.length - 1;
    result.set(service, {
      service,
      problem: others > 0 ? `${top.title} (and ${others} related finding${others > 1 ? "s" : ""})` : top.title,
      benefit: SERVICE_BENEFITS[service],
      priority,
      confidence: Math.round(Math.max(...group.map((g) => g.confidence)) * 100) / 100,
      issueIds: group.map((g) => g.id),
      evidence: evidenceFor(group.map((g) => g.id)),
    });
  }

  return [...result.values()].sort(
    (a, b) => PRIORITY_RANK[b.priority] - PRIORITY_RANK[a.priority] || b.confidence - a.confidence || SERVICE_LABELS[a.service].localeCompare(SERVICE_LABELS[b.service]),
  );
}
