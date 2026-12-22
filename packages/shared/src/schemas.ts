import { z } from "zod";
import {
  BUSINESS_STATUSES,
  ISSUE_CATEGORIES,
  JOB_STATUSES,
  LEAD_PRIORITIES,
  OUTREACH_STATUSES,
  PRIORITIES,
  SERVICE_TYPES,
  SEVERITIES,
} from "./enums.js";

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => (v === "" ? null : v))
    .nullish();

// ---------------------------------------------------------------- businesses

export const socialProfilesSchema = z
  .object({
    linkedin: z.string().url().optional(),
    facebook: z.string().url().optional(),
    instagram: z.string().url().optional(),
    twitter: z.string().url().optional(),
    youtube: z.string().url().optional(),
    tiktok: z.string().url().optional(),
  })
  .partial();
export type SocialProfiles = z.infer<typeof socialProfilesSchema>;

export const businessCreateSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(200),
  websiteUrl: optionalText(500),
  domain: optionalText(253),
  industry: optionalText(120),
  category: optionalText(120),
  country: optionalText(80),
  city: optionalText(120),
  location: optionalText(300),
  description: optionalText(4000),
  email: z
    .string()
    .trim()
    .max(254)
    .transform((v) => (v === "" ? null : v))
    .pipe(z.string().email("Enter a valid email").nullable())
    .nullish(),
  phone: optionalText(60),
  socialProfiles: socialProfilesSchema.nullish(),
  sourceUrl: optionalText(1000),
  /** Google Maps rating (1-5) and review count, set by Google Places discovery. */
  googleRating: z.number().min(0).max(5).nullish(),
  googleReviewCount: z.number().int().min(0).nullish(),
});
export type BusinessCreateInput = z.input<typeof businessCreateSchema>;
export type BusinessCreate = z.output<typeof businessCreateSchema>;

export const businessUpdateSchema = businessCreateSchema.partial().extend({
  status: z.enum(BUSINESS_STATUSES).optional(),
});
export type BusinessUpdateInput = z.input<typeof businessUpdateSchema>;

export const BUSINESS_SORT_FIELDS = ["createdAt", "name", "leadScore", "status", "lastAnalysedAt"] as const;

const csvList = <T extends readonly [string, ...string[]]>(values: T) =>
  z
    .union([z.array(z.enum(values)), z.string()])
    .transform((v) => (typeof v === "string" ? v.split(",").filter(Boolean) : v))
    .pipe(z.array(z.enum(values)))
    .optional();

export const businessListQuerySchema = z.object({
  q: z.string().trim().max(200).optional(),
  status: csvList(BUSINESS_STATUSES),
  priority: csvList(LEAD_PRIORITIES),
  industry: z.string().trim().max(120).optional(),
  country: z.string().trim().max(80).optional(),
  city: z.string().trim().max(120).optional(),
  hasWebsite: z.enum(["yes", "no"]).optional(),
  /** email: has an email · phone: has a phone · none: neither. */
  contact: z.enum(["email", "phone", "none"]).optional(),
  minScore: z.coerce.number().int().min(0).max(100).optional(),
  qualifiedOnly: z.enum(["true", "false"]).transform((v) => v === "true").optional(),
  sort: z.enum(BUSINESS_SORT_FIELDS).default("createdAt"),
  order: z.enum(["asc", "desc"]).default("desc"),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(25),
});
export type BusinessListQuery = z.output<typeof businessListQuerySchema>;

export const bulkIdsSchema = z.object({
  ids: z.array(z.string().min(1)).min(1).max(500),
});

export const bulkStatusSchema = bulkIdsSchema.extend({
  status: z.enum(BUSINESS_STATUSES),
});

export const noteCreateSchema = z.object({
  body: z.string().trim().min(1, "Write a note first").max(5000),
});

// ---------------------------------------------------------------- discovery

export const discoverySearchSchema = z
  .object({
    provider: z.string().default("hunter"),
    country: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z]{2}$/, "Use a two-letter country code, e.g. GB")
      .optional()
      .or(z.literal("").transform(() => undefined)),
    city: optionalText(120),
    industry: optionalText(120),
    category: optionalText(120),
    keywords: z.array(z.string().trim().min(1).max(60)).max(10).default([]),
    maxResults: z.coerce.number().int().min(1).max(100).default(25),
    /** Only return businesses with no website of their own (providers that know about websites). */
    noWebsiteOnly: z.boolean().default(false),
  })
  .refine((v) => v.country || v.industry || v.category || v.keywords.length > 0 || v.city, {
    message: "Add at least one filter (country, city, industry, category or keyword)",
  });
export type DiscoverySearch = z.output<typeof discoverySearchSchema>;
export type DiscoverySearchInput = z.input<typeof discoverySearchSchema>;

export const discoveredBusinessSchema = z.object({
  externalId: z.string().nullish(),
  name: z.string().min(1),
  domain: z.string().nullish(),
  websiteUrl: z.string().nullish(),
  industry: z.string().nullish(),
  category: z.string().nullish(),
  country: z.string().nullish(),
  city: z.string().nullish(),
  location: z.string().nullish(),
  description: z.string().nullish(),
  email: z.string().nullish(),
  phone: z.string().nullish(),
  socialProfiles: socialProfilesSchema.nullish(),
  sourceUrl: z.string().nullish(),
  /** Shown in search results only; not stored as business fields. */
  rating: z.number().nullish(),
  reviewCount: z.number().int().nullish(),
  raw: z.unknown().optional(),
});
export type DiscoveredBusiness = z.infer<typeof discoveredBusinessSchema>;

export const discoveryImportSchema = z.object({
  provider: z.string(),
  query: z.record(z.string(), z.unknown()).optional(),
  enrich: z.boolean().default(false),
  businesses: z.array(discoveredBusinessSchema).min(1).max(100),
});

// ---------------------------------------------------------------- analysis & jobs

export const analysisStartSchema = z.object({
  businessIds: z.array(z.string().min(1)).min(1).max(200),
});

export const jobListQuerySchema = z.object({
  status: csvList(JOB_STATUSES),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(50),
});

// ---------------------------------------------------------------- outreach

export const outreachGenerateSchema = z.object({
  businessId: z.string().min(1),
  analysisId: z.string().min(1).optional(),
  tone: z.enum(["friendly", "direct", "formal"]).default("friendly"),
  instructions: z.string().trim().max(500).optional(),
});

export const outreachUpdateSchema = z.object({
  subject: z.string().trim().min(1).max(200).optional(),
  body: z.string().trim().min(1).max(10000).optional(),
  status: z.enum(OUTREACH_STATUSES).optional(),
});

// ---------------------------------------------------------------- settings

export const scoringWeightsSchema = z.object({
  websiteCondition: z.number().int().min(0).max(100),
  businessOpportunity: z.number().int().min(0).max(100),
  serviceSuitability: z.number().int().min(0).max(100),
  contactAvailability: z.number().int().min(0).max(100),
  evidenceQuality: z.number().int().min(0).max(100),
});
export type ScoringWeights = z.infer<typeof scoringWeightsSchema>;

export const DEFAULT_SCORING_WEIGHTS: ScoringWeights = {
  websiteCondition: 25,
  businessOpportunity: 25,
  serviceSuitability: 20,
  contactAvailability: 15,
  evidenceQuality: 15,
};

export const CLAUDE_MODELS = [
  { id: "claude-haiku-5-5", label: "Claude Haiku 5.5 (default, fewest tokens)" },
  { id: "claude-sonnet-5-5", label: "Claude Sonnet 5.5 (balanced)" },
  { id: "claude-opus-5-5", label: "Claude Opus 5.5 (most thorough)" },
] as const;

export const settingsSchema = z.object({
  claudeModel: z.string().min(1).max(100),
  aiEnabled: z.boolean(),
  aiSendScreenshots: z.boolean(),
  aiMaxContentChars: z.number().int().min(2000).max(60000),
  crawlerTimeoutMs: z.number().int().min(5000).max(90000),
  crawlerMaxPages: z.number().int().min(1).max(20),
  crawlerDepth: z.number().int().min(0).max(3),
  crawlerRespectRobots: z.boolean(),
  crawlerLinkCheckLimit: z.number().int().min(0).max(60),
  screenshotsEnabled: z.boolean(),
  screenshotMobile: z.boolean(),
  screenshotQuality: z.number().int().min(30).max(95),
  screenshotMaxHeight: z.number().int().min(800).max(8000),
  storageDir: z.string().trim().min(1).max(500),
  scoringWeights: scoringWeightsSchema.refine(
    (w) => Object.values(w).reduce((a, b) => a + b, 0) === 100,
    "Weights must add up to 100",
  ),
  offeredServices: z.array(z.enum(SERVICE_TYPES)).min(1),
  agencyName: z.string().trim().max(120),
  senderName: z.string().trim().max(120),
  agencyIntro: z.string().trim().max(1000),
  agencyWebsite: z.string().trim().max(300),
});
export type Settings = z.infer<typeof settingsSchema>;
export const settingsUpdateSchema = settingsSchema.partial();

export const DEFAULT_SETTINGS: Settings = {
  claudeModel: "claude-haiku-5-5",
  aiEnabled: true,
  aiSendScreenshots: true,
  aiMaxContentChars: 16000,
  crawlerTimeoutMs: 25000,
  crawlerMaxPages: 5,
  crawlerDepth: 1,
  crawlerRespectRobots: true,
  crawlerLinkCheckLimit: 25,
  screenshotsEnabled: true,
  screenshotMobile: true,
  screenshotQuality: 70,
  screenshotMaxHeight: 3000,
  storageDir: "./storage",
  scoringWeights: DEFAULT_SCORING_WEIGHTS,
  offeredServices: [...SERVICE_TYPES],
  agencyName: "",
  senderName: "",
  agencyIntro: "I build websites and web apps for small and growing businesses.",
  agencyWebsite: "",
};

// ---------------------------------------------------------------- AI output contract

export const aiFindingSchema = z.object({
  title: z.string().min(3).max(160),
  description: z.string().min(10).max(1200),
  category: z.enum(ISSUE_CATEGORIES),
  severity: z.enum(SEVERITIES),
  evidence: z.string().min(5).max(1200),
  evidenceUrl: z.string().nullable(),
  screenshotRef: z.string().nullable(),
  recommendation: z.string().min(5).max(800),
  suggestedService: z.enum(SERVICE_TYPES).nullable(),
  confidence: z.enum(["low", "medium", "high"]),
});
export type AiFinding = z.infer<typeof aiFindingSchema>;

export const aiOpportunitySchema = z.object({
  service: z.enum(SERVICE_TYPES),
  problem: z.string().min(5).max(600),
  businessBenefit: z.string().min(5).max(600),
  findingIndexes: z.array(z.number().int().min(0)),
  priority: z.enum(PRIORITIES),
  confidence: z.enum(["low", "medium", "high"]),
});
export type AiOpportunity = z.infer<typeof aiOpportunitySchema>;

export const aiAssessmentSchema = z.object({
  summary: z.string().max(1500),
  design: z.string().max(1500),
  technical: z.string().max(1500),
  mobile: z.string().max(1500),
  functionality: z.string().max(1500),
  findings: z.array(aiFindingSchema).max(25),
  opportunities: z.array(aiOpportunitySchema).max(12),
});
export type AiAssessment = z.infer<typeof aiAssessmentSchema>;

export const aiOutreachSchema = z.object({
  subject: z.string().min(3).max(150),
  greeting: z.string().min(2).max(120),
  observation: z.string().min(10).max(800),
  improvement: z.string().min(10).max(800),
  service: z.string().min(3).max(300),
  introduction: z.string().min(10).max(600),
  callToAction: z.string().min(5).max(400),
  signOff: z.string().min(2).max(200),
});
export type AiOutreach = z.infer<typeof aiOutreachSchema>;

export const CONFIDENCE_VALUE = { low: 0.4, medium: 0.7, high: 0.9 } as const;
