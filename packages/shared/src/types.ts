// Response shapes returned by the API. Dates are ISO strings on the wire.
import type {
  AiStatus,
  AnalysisStatus,
  BusinessStatus,
  DiscoverySource,
  IssueCategory,
  JobStatus,
  LeadPriority,
  OutreachStatus,
  Priority,
  ScreenshotKind,
  ServiceType,
  Severity,
} from "./enums.js";
import type { DiscoveredBusiness, ScoringWeights, SocialProfiles } from "./schemas.js";

export interface Paginated<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  pageCount: number;
}

export interface ApiErrorBody {
  statusCode: number;
  error: string;
  message: string;
  details?: unknown;
}

export interface BusinessSummary {
  id: string;
  name: string;
  domain: string | null;
  websiteUrl: string | null;
  industry: string | null;
  category: string | null;
  country: string | null;
  city: string | null;
  location: string | null;
  email: string | null;
  phone: string | null;
  /** Where the record came from, e.g. its Google Maps page. */
  sourceUrl: string | null;
  socialProfiles: SocialProfiles | null;
  googleRating: number | null;
  googleReviewCount: number | null;
  status: BusinessStatus;
  leadScore: number | null;
  leadPriority: LeadPriority | null;
  latestAnalysisId: string | null;
  lastAnalysedAt: string | null;
  discoveredAt: string;
  createdAt: string;
  updatedAt: string;
  sources: DiscoverySource[];
}

export interface BusinessDetail extends BusinessSummary {
  description: string | null;
  websites: WebsiteRecord[];
  notes: NoteRecord[];
  analyses: AnalysisSummary[];
  activeJob: JobRecord | null;
}

export interface WebsiteRecord {
  id: string;
  url: string;
  domain: string;
  reachable: boolean | null;
  httpsEnabled: boolean | null;
  finalUrl: string | null;
  lastCheckedAt: string | null;
}

export interface NoteRecord {
  id: string;
  body: string;
  createdAt: string;
}

export interface AnalysisSummary {
  id: string;
  status: AnalysisStatus;
  aiStatus: AiStatus;
  aiModel: string | null;
  pagesCrawled: number;
  issueCount: number;
  opportunityCount: number;
  score: number | null;
  priority: LeadPriority | null;
  error: string | null;
  aiError: string | null;
  startedAt: string | null;
  completedAt: string | null;
  createdAt: string;
}

export interface CrawlSummary {
  startUrl: string;
  finalUrl: string | null;
  reachable: boolean;
  httpStatus: number | null;
  https: boolean;
  /** Why HTTPS failed when the site only worked over plain HTTP. */
  sslError: string | null;
  httpRedirectsToHttps: boolean | null;
  redirectChain: string[];
  robotsAllowed: boolean;
  /**
   * True when the homepage answered plain HTTP normally but would not load in the inspection browser:
   * the site is up but blocking or rate-limiting automated visits, so nothing about it can be judged.
   * Optional because older analyses were stored without it.
   */
  inspectionBlocked?: boolean;
  timing: {
    ttfbMs: number | null;
    domContentLoadedMs: number | null;
    loadMs: number | null;
    requestCount: number;
    transferBytes: number;
  } | null;
  mobile: {
    hasViewportMeta: boolean;
    /** Layout width the phone used (390 with a viewport tag; usually 980 without one). */
    viewportWidthPx: number;
    horizontalOverflowPx: number;
    smallTextRatio: number | null;
  } | null;
  failedRequests: { url: string; status: number | null; resourceType: string }[];
  consoleErrors: string[];
  brokenLinks: { url: string; status: number | null; foundOn: string }[];
  checkedLinks: number;
  /** Names (with versions where known) of the detected technologies, e.g. "WordPress 6.4.2". */
  technologies: string[];
  /** Each detected technology with its category and the evidence it was detected from. Optional: older analyses lack it. */
  techStack?: DetectedTechnology[];
  copyrightYear: number | null;
  error: string | null;
}

export const TECH_CATEGORIES = [
  "CMS",
  "SITE_BUILDER",
  "ECOMMERCE",
  "FRONTEND_FRAMEWORK",
  "BACKEND",
  "SERVER",
  "HOSTING",
  "PAGE_BUILDER",
  "UI_LIBRARY",
  "ANALYTICS",
  "OTHER",
] as const;
export type TechCategory = (typeof TECH_CATEGORIES)[number];

export const TECH_CATEGORY_LABELS: Record<TechCategory, string> = {
  CMS: "CMS",
  SITE_BUILDER: "Site builder",
  ECOMMERCE: "E-commerce",
  FRONTEND_FRAMEWORK: "Frontend",
  BACKEND: "Backend",
  SERVER: "Web server",
  HOSTING: "Hosting / CDN",
  PAGE_BUILDER: "Page builder",
  UI_LIBRARY: "Libraries",
  ANALYTICS: "Analytics & tags",
  OTHER: "Other",
};

/** A technology seen on the site. Every entry is backed by something observed: a header, markup, a script or a runtime marker. */
export interface DetectedTechnology {
  name: string;
  category: TechCategory;
  version: string | null;
  /** What it was detected from, e.g. 'Header x-powered-by: PHP/7.4.33'. */
  evidence: string;
}

export interface AiAssessmentRecord {
  summary: string;
  design: string;
  technical: string;
  mobile: string;
  functionality: string;
}

export interface PageRecord {
  id: string;
  url: string;
  depth: number;
  httpStatus: number | null;
  title: string | null;
  metaDescription: string | null;
  headings: { h1: string[]; h2: string[]; h3: string[] } | null;
  wordCount: number;
  textExcerpt: string | null;
  links: { internal: string[]; external: string[]; internalCount: number; externalCount: number } | null;
  images: { total: number; missingAlt: number; samples: { src: string; alt: string | null }[] } | null;
  contacts: { emails: string[]; phones: string[]; forms: number; socials: Record<string, string> } | null;
  navigation: { label: string; href: string }[] | null;
  signals: Record<string, boolean | string[]> | null;
  loadMs: number | null;
}

export interface ScreenshotRecord {
  id: string;
  kind: ScreenshotKind;
  url: string;
  width: number;
  height: number;
  bytes: number;
  pageId: string | null;
  createdAt: string;
}

export interface IssueRecord {
  id: string;
  source: "RULE" | "AI";
  code: string | null;
  title: string;
  description: string;
  category: IssueCategory;
  severity: Severity;
  evidence: string;
  evidenceUrl: string | null;
  recommendation: string;
  suggestedService: ServiceType | null;
  confidence: number;
  screenshotId: string | null;
  pageId: string | null;
}

export interface OpportunityRecord {
  id: string;
  businessId: string;
  analysisId: string;
  service: ServiceType;
  problem: string;
  evidence: { issueId: string | null; title: string; evidence: string; evidenceUrl: string | null }[];
  benefit: string;
  priority: Priority;
  confidence: number;
  issueIds: string[];
  createdAt: string;
  business?: { id: string; name: string; domain: string | null; leadScore: number | null; leadPriority: LeadPriority | null };
}

export interface ScoreCriterion {
  key: keyof ScoringWeights;
  label: string;
  points: number;
  max: number;
  reasons: string[];
}

export interface LeadScoreRecord {
  id: string;
  total: number;
  priority: LeadPriority;
  breakdown: ScoreCriterion[];
  weights: ScoringWeights;
  createdAt: string;
}

export interface AnalysisDetail extends AnalysisSummary {
  businessId: string;
  website: WebsiteRecord | null;
  crawlSummary: CrawlSummary | null;
  aiAssessment: AiAssessmentRecord | null;
  pages: PageRecord[];
  screenshots: ScreenshotRecord[];
  issues: IssueRecord[];
  opportunities: OpportunityRecord[];
  leadScore: LeadScoreRecord | null;
}

export interface JobRecord {
  id: string;
  type: "WEBSITE_ANALYSIS";
  status: JobStatus;
  businessId: string | null;
  businessName: string | null;
  analysisId: string | null;
  step: string | null;
  progress: number;
  progressMessage: string | null;
  attempts: number;
  maxAttempts: number;
  error: string | null;
  startedAt: string | null;
  finishedAt: string | null;
  createdAt: string;
}

export interface QueueState {
  paused: boolean;
  workerId: string;
  running: JobRecord | null;
  counts: Record<JobStatus, number>;
}

export interface LeadRow extends BusinessSummary {
  mainProblem: string | null;
  recommendedService: ServiceType | null;
  analysisDate: string | null;
  /** Main platform/framework names from the latest analysis (CMS, site builder, e-commerce, frontend, backend). */
  builtWith: string[];
}

export interface OutreachDraftRecord {
  id: string;
  businessId: string;
  analysisId: string | null;
  subject: string;
  body: string;
  status: OutreachStatus;
  model: string | null;
  issueIds: string[];
  contactedAt: string | null;
  createdAt: string;
  updatedAt: string;
  business?: { id: string; name: string; email: string | null; domain: string | null };
}

export interface DiscoveryCandidate extends DiscoveredBusiness {
  duplicateOf: { id: string; name: string } | null;
}

export interface DiscoveryResult {
  provider: string;
  candidates: DiscoveryCandidate[];
  total: number;
  notes: string[];
}

export interface DiscoveryProviderInfo {
  id: string;
  name: string;
  configured: boolean;
  description: string;
  supports: { country: boolean; city: boolean; industry: boolean; category: boolean; keywords: boolean; noWebsiteOnly: boolean; enrich: boolean };
  limitations: string[];
  /** Paid providers with a monthly allowance report how much of it LeadLens has used. */
  usage?: { used: number; limit: number; period: string } | null;
}

export interface ImportResult {
  created: number;
  duplicates: { name: string; existingId: string; reason: string }[];
  errors: { row: number; message: string }[];
  createdIds: string[];
}

export interface DashboardStats {
  totals: {
    businesses: number;
    withWebsite: number;
    withoutWebsite: number;
    analysed: number;
    pendingAnalyses: number;
    failedAnalyses: number;
    opportunities: number;
  };
  leads: Record<LeadPriority, number>;
  statusBreakdown: { status: BusinessStatus; count: number }[];
  opportunitiesByService: { service: ServiceType; count: number }[];
  issuesByCategory: { category: IssueCategory; count: number }[];
  analysesPerDay: { date: string; completed: number; failed: number }[];
  recentActivity: { id: string; type: string; message: string; businessId: string | null; createdAt: string }[];
  apiUsage: { provider: "ANTHROPIC" | "HUNTER" | "GOOGLE_PLACES"; calls: number; inputTokens: number; outputTokens: number }[];
}

export interface IntegrationStatus {
  database: { connected: boolean; error: string | null };
  anthropic: { configured: boolean };
  hunter: { configured: boolean };
  googlePlaces: { configured: boolean; usedThisMonth: number; monthlyLimit: number };
  storage: { path: string; writable: boolean };
  /** S3-compatible bucket (Neon Object Storage) that mirrors screenshots and reports. Never includes keys. */
  bucket: { configured: boolean; name: string | null; reachable: boolean; error: string | null };
  browser: { available: boolean; executable: string | null; error: string | null };
}

export interface HealthResponse {
  ok: boolean;
  version: string;
  database: boolean;
}
