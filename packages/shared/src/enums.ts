// Mirrors of the Prisma enums, usable in the browser without the Prisma client.

export const BUSINESS_STATUSES = [
  "NEW",
  "DISCOVERED",
  "PENDING_ANALYSIS",
  "ANALYSING",
  "ANALYSED",
  "QUALIFIED",
  "NOT_QUALIFIED",
  "CONTACTED",
  "CONVERTED",
  "ARCHIVED",
] as const;
export type BusinessStatus = (typeof BUSINESS_STATUSES)[number];

export const BUSINESS_STATUS_LABELS: Record<BusinessStatus, string> = {
  NEW: "New",
  DISCOVERED: "Discovered",
  PENDING_ANALYSIS: "Pending analysis",
  ANALYSING: "Analysing",
  ANALYSED: "Analysed",
  QUALIFIED: "Qualified",
  NOT_QUALIFIED: "Not qualified",
  CONTACTED: "Contacted",
  CONVERTED: "Converted",
  ARCHIVED: "Archived",
};

/** Statuses a person can set by hand. The others are set by the pipeline. */
export const MANUAL_BUSINESS_STATUSES: BusinessStatus[] = [
  "NEW",
  "QUALIFIED",
  "NOT_QUALIFIED",
  "CONTACTED",
  "CONVERTED",
  "ARCHIVED",
];

export const DISCOVERY_SOURCES = ["HUNTER", "GOOGLE_PLACES", "MANUAL", "CSV"] as const;
export type DiscoverySource = (typeof DISCOVERY_SOURCES)[number];
export const DISCOVERY_SOURCE_LABELS: Record<DiscoverySource, string> = {
  HUNTER: "Hunter",
  GOOGLE_PLACES: "Google Maps",
  MANUAL: "Added manually",
  CSV: "CSV import",
};

export const ANALYSIS_STATUSES = ["PENDING", "CRAWLING", "ANALYSING", "COMPLETED", "FAILED", "CANCELLED"] as const;
export type AnalysisStatus = (typeof ANALYSIS_STATUSES)[number];

export const AI_STATUSES = ["NOT_RUN", "SKIPPED", "COMPLETED", "FAILED"] as const;
export type AiStatus = (typeof AI_STATUSES)[number];

export const JOB_STATUSES = ["PENDING", "RUNNING", "PAUSED", "COMPLETED", "FAILED", "CANCELLED"] as const;
export type JobStatus = (typeof JOB_STATUSES)[number];

export const ISSUE_CATEGORIES = [
  "DESIGN",
  "TECHNICAL",
  "MOBILE",
  "PERFORMANCE",
  "SEO",
  "CONTENT",
  "FUNCTIONALITY",
  "SECURITY",
] as const;
export type IssueCategory = (typeof ISSUE_CATEGORIES)[number];

export const ISSUE_CATEGORY_LABELS: Record<IssueCategory, string> = {
  DESIGN: "Design",
  TECHNICAL: "Technical",
  MOBILE: "Mobile",
  PERFORMANCE: "Performance",
  SEO: "SEO",
  CONTENT: "Content",
  FUNCTIONALITY: "Functionality",
  SECURITY: "Security",
};

export const SEVERITIES = ["LOW", "MEDIUM", "HIGH", "CRITICAL"] as const;
export type Severity = (typeof SEVERITIES)[number];

export const SEVERITY_WEIGHT: Record<Severity, number> = { LOW: 1, MEDIUM: 2, HIGH: 3, CRITICAL: 4 };

export const PRIORITIES = ["HIGH", "MEDIUM", "LOW"] as const;
export type Priority = (typeof PRIORITIES)[number];

export const LEAD_PRIORITIES = ["HIGH", "MEDIUM", "LOW", "NOT_QUALIFIED"] as const;
export type LeadPriority = (typeof LEAD_PRIORITIES)[number];

export const LEAD_PRIORITY_LABELS: Record<LeadPriority, string> = {
  HIGH: "High",
  MEDIUM: "Medium",
  LOW: "Low",
  NOT_QUALIFIED: "Not qualified",
};

export const OUTREACH_STATUSES = ["DRAFT", "SAVED", "CONTACTED"] as const;
export type OutreachStatus = (typeof OUTREACH_STATUSES)[number];

export const SCREENSHOT_KINDS = ["DESKTOP", "MOBILE", "PAGE"] as const;
export type ScreenshotKind = (typeof SCREENSHOT_KINDS)[number];

export const SERVICE_TYPES = [
  "WEBSITE_DEVELOPMENT",
  "WEBSITE_REDESIGN",
  "ECOMMERCE",
  "CUSTOM_WEB_APP",
  "CRM",
  "AI_CHATBOT",
  "CUSTOMER_PORTAL",
  "COMMUNITY_PLATFORM",
  "LEAD_GENERATION",
  "BUSINESS_AUTOMATION",
  "BOOKING_SYSTEM",
  "WEBSITE_MAINTENANCE",
] as const;
export type ServiceType = (typeof SERVICE_TYPES)[number];

export const SERVICE_LABELS: Record<ServiceType, string> = {
  WEBSITE_DEVELOPMENT: "Website development",
  WEBSITE_REDESIGN: "Website redesign",
  ECOMMERCE: "E-commerce development",
  CUSTOM_WEB_APP: "Custom web application",
  CRM: "CRM development",
  AI_CHATBOT: "AI chatbot integration",
  CUSTOMER_PORTAL: "Customer portal",
  COMMUNITY_PLATFORM: "Community platform",
  LEAD_GENERATION: "Lead generation system",
  BUSINESS_AUTOMATION: "Business automation",
  BOOKING_SYSTEM: "Booking system",
  WEBSITE_MAINTENANCE: "Website maintenance",
};

/** What the business gains. Used when an opportunity has no AI-written benefit. */
export const SERVICE_BENEFITS: Record<ServiceType, string> = {
  WEBSITE_DEVELOPMENT: "Gives customers a place to find, trust and contact the business online.",
  WEBSITE_REDESIGN: "A modern, clear site builds trust and turns more visitors into enquiries.",
  ECOMMERCE: "Lets customers buy online at any hour, opening a new sales channel.",
  CUSTOM_WEB_APP: "Replaces manual or paper processes with software built around how the business works.",
  CRM: "Keeps every customer and enquiry in one place so fewer leads are lost.",
  AI_CHATBOT: "Answers common questions instantly and captures enquiries outside opening hours.",
  CUSTOMER_PORTAL: "Lets customers self-serve orders, documents or account details, reducing support load.",
  COMMUNITY_PLATFORM: "Builds loyalty by giving customers a place to engage with the brand and each other.",
  LEAD_GENERATION: "Turns more site visitors into qualified enquiries with clear calls to action and forms.",
  BUSINESS_AUTOMATION: "Saves staff time by automating repetitive tasks like follow-ups and data entry.",
  BOOKING_SYSTEM: "Lets customers book online without phone calls, filling the calendar automatically.",
  WEBSITE_MAINTENANCE: "Keeps the site fast, secure and working, protecting reputation and search ranking.",
};
