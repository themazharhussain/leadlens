import type {
  AnalysisSummary,
  BusinessSummary,
  IssueRecord,
  LeadScoreRecord,
  OpportunityRecord,
  OutreachDraftRecord,
  PageRecord,
  ScreenshotRecord,
  WebsiteRecord,
} from "@leadlens/shared";
import type {
  Business,
  BusinessSource,
  LeadScore,
  Opportunity,
  OutreachDraft,
  Screenshot,
  Website,
  WebsiteAnalysis,
  WebsiteIssue,
  WebsitePage,
} from "../generated/prisma/client.js";

const iso = (d: Date | null | undefined) => (d ? d.toISOString() : null);

export function toBusinessSummary(b: Business & { sources?: Pick<BusinessSource, "source">[] }): BusinessSummary {
  return {
    id: b.id,
    name: b.name,
    domain: b.domain,
    websiteUrl: b.websiteUrl,
    industry: b.industry,
    category: b.category,
    country: b.country,
    city: b.city,
    location: b.location,
    email: b.email,
    phone: b.phone,
    sourceUrl: b.sourceUrl,
    socialProfiles: (b.socialProfiles as BusinessSummary["socialProfiles"]) ?? null,
    googleRating: b.googleRating,
    googleReviewCount: b.googleReviewCount,
    status: b.status,
    leadScore: b.leadScore,
    leadPriority: b.leadPriority,
    latestAnalysisId: b.latestAnalysisId,
    lastAnalysedAt: iso(b.lastAnalysedAt),
    discoveredAt: b.discoveredAt.toISOString(),
    createdAt: b.createdAt.toISOString(),
    updatedAt: b.updatedAt.toISOString(),
    sources: [...new Set((b.sources ?? []).map((s) => s.source))],
  };
}

export function toWebsite(w: Website): WebsiteRecord {
  return { id: w.id, url: w.url, domain: w.domain, reachable: w.reachable, httpsEnabled: w.httpsEnabled, finalUrl: w.finalUrl, lastCheckedAt: iso(w.lastCheckedAt) };
}

export function toAnalysisSummary(
  a: WebsiteAnalysis & { leadScore?: LeadScore | null; _count?: { issues?: number; opportunities?: number } },
): AnalysisSummary {
  return {
    id: a.id,
    status: a.status,
    aiStatus: a.aiStatus,
    aiModel: a.aiModel,
    pagesCrawled: a.pagesCrawled,
    issueCount: a._count?.issues ?? 0,
    opportunityCount: a._count?.opportunities ?? 0,
    score: a.leadScore?.total ?? null,
    priority: a.leadScore?.priority ?? null,
    error: a.error,
    aiError: a.aiError,
    startedAt: iso(a.startedAt),
    completedAt: iso(a.completedAt),
    createdAt: a.createdAt.toISOString(),
  };
}

export function toPage(p: WebsitePage): PageRecord {
  const images = p.images as { total: number; missingAlt: number; samples: { src: string; alt: string | null }[] } | null;
  const signals = (p.signals ?? null) as Record<string, boolean | string[]> | null;
  return {
    id: p.id,
    url: p.url,
    depth: p.depth,
    httpStatus: p.httpStatus,
    title: p.title,
    metaDescription: p.metaDescription,
    headings: p.headings as PageRecord["headings"],
    wordCount: p.wordCount,
    textExcerpt: p.textExcerpt ? p.textExcerpt.slice(0, 1500) : null,
    links: p.links as PageRecord["links"],
    images: images ? { total: images.total, missingAlt: images.missingAlt, samples: images.samples } : null,
    contacts: p.contacts as PageRecord["contacts"],
    navigation: p.navigation as PageRecord["navigation"],
    signals,
    loadMs: p.loadMs,
  };
}

export function toScreenshot(s: Screenshot): ScreenshotRecord {
  return { id: s.id, kind: s.kind, url: s.url, width: s.width, height: s.height, bytes: s.bytes, pageId: s.pageId, createdAt: s.createdAt.toISOString() };
}

export function toIssue(i: WebsiteIssue): IssueRecord {
  return {
    id: i.id,
    source: i.source,
    code: i.code,
    title: i.title,
    description: i.description,
    category: i.category,
    severity: i.severity,
    evidence: i.evidence,
    evidenceUrl: i.evidenceUrl,
    recommendation: i.recommendation,
    suggestedService: i.suggestedService,
    confidence: i.confidence,
    screenshotId: i.screenshotId,
    pageId: i.pageId,
  };
}

export function toOpportunity(o: Opportunity & { business?: Pick<Business, "id" | "name" | "domain" | "leadScore" | "leadPriority"> }): OpportunityRecord {
  return {
    id: o.id,
    businessId: o.businessId,
    analysisId: o.analysisId,
    service: o.service,
    problem: o.problem,
    evidence: o.evidence as OpportunityRecord["evidence"],
    benefit: o.benefit,
    priority: o.priority,
    confidence: o.confidence,
    issueIds: o.issueIds,
    createdAt: o.createdAt.toISOString(),
    business: o.business
      ? { id: o.business.id, name: o.business.name, domain: o.business.domain, leadScore: o.business.leadScore, leadPriority: o.business.leadPriority }
      : undefined,
  };
}

export function toLeadScore(s: LeadScore): LeadScoreRecord {
  return {
    id: s.id,
    total: s.total,
    priority: s.priority,
    breakdown: s.breakdown as unknown as LeadScoreRecord["breakdown"],
    weights: s.weights as unknown as LeadScoreRecord["weights"],
    createdAt: s.createdAt.toISOString(),
  };
}

export function toDraft(d: OutreachDraft & { business?: Pick<Business, "id" | "name" | "email" | "domain"> }): OutreachDraftRecord {
  return {
    id: d.id,
    businessId: d.businessId,
    analysisId: d.analysisId,
    subject: d.subject,
    body: d.body,
    status: d.status,
    model: d.model,
    issueIds: d.issueIds,
    contactedAt: iso(d.contactedAt),
    createdAt: d.createdAt.toISOString(),
    updatedAt: d.updatedAt.toISOString(),
    business: d.business ? { id: d.business.id, name: d.business.name, email: d.business.email, domain: d.business.domain } : undefined,
  };
}
