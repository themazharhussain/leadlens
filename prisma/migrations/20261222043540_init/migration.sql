-- CreateEnum
CREATE TYPE "BusinessStatus" AS ENUM ('NEW', 'DISCOVERED', 'PENDING_ANALYSIS', 'ANALYSING', 'ANALYSED', 'QUALIFIED', 'NOT_QUALIFIED', 'CONTACTED', 'CONVERTED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "DiscoverySource" AS ENUM ('HUNTER', 'MANUAL', 'CSV');

-- CreateEnum
CREATE TYPE "AnalysisStatus" AS ENUM ('PENDING', 'CRAWLING', 'ANALYSING', 'COMPLETED', 'FAILED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "AiStatus" AS ENUM ('NOT_RUN', 'SKIPPED', 'COMPLETED', 'FAILED');

-- CreateEnum
CREATE TYPE "JobStatus" AS ENUM ('PENDING', 'RUNNING', 'PAUSED', 'COMPLETED', 'FAILED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "JobType" AS ENUM ('WEBSITE_ANALYSIS');

-- CreateEnum
CREATE TYPE "IssueCategory" AS ENUM ('DESIGN', 'TECHNICAL', 'MOBILE', 'PERFORMANCE', 'SEO', 'CONTENT', 'FUNCTIONALITY', 'SECURITY');

-- CreateEnum
CREATE TYPE "Severity" AS ENUM ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL');

-- CreateEnum
CREATE TYPE "IssueSource" AS ENUM ('RULE', 'AI');

-- CreateEnum
CREATE TYPE "ServiceType" AS ENUM ('WEBSITE_DEVELOPMENT', 'WEBSITE_REDESIGN', 'ECOMMERCE', 'CUSTOM_WEB_APP', 'CRM', 'AI_CHATBOT', 'CUSTOMER_PORTAL', 'COMMUNITY_PLATFORM', 'LEAD_GENERATION', 'BUSINESS_AUTOMATION', 'BOOKING_SYSTEM', 'WEBSITE_MAINTENANCE');

-- CreateEnum
CREATE TYPE "Priority" AS ENUM ('HIGH', 'MEDIUM', 'LOW');

-- CreateEnum
CREATE TYPE "LeadPriority" AS ENUM ('HIGH', 'MEDIUM', 'LOW', 'NOT_QUALIFIED');

-- CreateEnum
CREATE TYPE "ScreenshotKind" AS ENUM ('DESKTOP', 'MOBILE', 'PAGE');

-- CreateEnum
CREATE TYPE "OutreachStatus" AS ENUM ('DRAFT', 'SAVED', 'CONTACTED');

-- CreateEnum
CREATE TYPE "ApiProvider" AS ENUM ('ANTHROPIC', 'HUNTER');

-- CreateTable
CREATE TABLE "Business" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "domain" TEXT,
    "nameKey" TEXT NOT NULL,
    "websiteUrl" TEXT,
    "industry" TEXT,
    "category" TEXT,
    "country" TEXT,
    "city" TEXT,
    "location" TEXT,
    "description" TEXT,
    "email" TEXT,
    "phone" TEXT,
    "socialProfiles" JSONB,
    "sourceUrl" TEXT,
    "status" "BusinessStatus" NOT NULL DEFAULT 'NEW',
    "discoveredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastAnalysedAt" TIMESTAMP(3),
    "leadScore" INTEGER,
    "leadPriority" "LeadPriority",
    "latestAnalysisId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Business_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BusinessSource" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "source" "DiscoverySource" NOT NULL,
    "externalId" TEXT,
    "sourceUrl" TEXT,
    "query" JSONB,
    "raw" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BusinessSource_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BusinessNote" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BusinessNote_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Website" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "domain" TEXT NOT NULL,
    "reachable" BOOLEAN,
    "httpsEnabled" BOOLEAN,
    "finalUrl" TEXT,
    "lastCheckedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Website_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WebsiteAnalysis" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "websiteId" TEXT,
    "status" "AnalysisStatus" NOT NULL DEFAULT 'PENDING',
    "crawlSummary" JSONB,
    "pagesCrawled" INTEGER NOT NULL DEFAULT 0,
    "aiStatus" "AiStatus" NOT NULL DEFAULT 'NOT_RUN',
    "aiModel" TEXT,
    "aiError" TEXT,
    "aiAssessment" JSONB,
    "error" TEXT,
    "startedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WebsiteAnalysis_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WebsitePage" (
    "id" TEXT NOT NULL,
    "analysisId" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "depth" INTEGER NOT NULL,
    "httpStatus" INTEGER,
    "title" TEXT,
    "metaDescription" TEXT,
    "headings" JSONB,
    "wordCount" INTEGER NOT NULL DEFAULT 0,
    "textExcerpt" TEXT,
    "links" JSONB,
    "images" JSONB,
    "contacts" JSONB,
    "navigation" JSONB,
    "signals" JSONB,
    "loadMs" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WebsitePage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Screenshot" (
    "id" TEXT NOT NULL,
    "analysisId" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "pageId" TEXT,
    "kind" "ScreenshotKind" NOT NULL,
    "url" TEXT NOT NULL,
    "filePath" TEXT NOT NULL,
    "width" INTEGER NOT NULL,
    "height" INTEGER NOT NULL,
    "bytes" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Screenshot_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WebsiteIssue" (
    "id" TEXT NOT NULL,
    "analysisId" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "pageId" TEXT,
    "screenshotId" TEXT,
    "source" "IssueSource" NOT NULL,
    "code" TEXT,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "category" "IssueCategory" NOT NULL,
    "severity" "Severity" NOT NULL,
    "evidence" TEXT NOT NULL,
    "evidenceUrl" TEXT,
    "recommendation" TEXT NOT NULL,
    "suggestedService" "ServiceType",
    "confidence" DOUBLE PRECISION NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WebsiteIssue_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Opportunity" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "analysisId" TEXT NOT NULL,
    "service" "ServiceType" NOT NULL,
    "problem" TEXT NOT NULL,
    "evidence" JSONB NOT NULL,
    "benefit" TEXT NOT NULL,
    "priority" "Priority" NOT NULL,
    "confidence" DOUBLE PRECISION NOT NULL,
    "issueIds" TEXT[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Opportunity_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LeadScore" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "analysisId" TEXT NOT NULL,
    "total" INTEGER NOT NULL,
    "priority" "LeadPriority" NOT NULL,
    "breakdown" JSONB NOT NULL,
    "weights" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LeadScore_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AnalysisJob" (
    "id" TEXT NOT NULL,
    "type" "JobType" NOT NULL,
    "status" "JobStatus" NOT NULL DEFAULT 'PENDING',
    "businessId" TEXT,
    "analysisId" TEXT,
    "payload" JSONB,
    "step" TEXT,
    "progress" INTEGER NOT NULL DEFAULT 0,
    "progressMessage" TEXT,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "maxAttempts" INTEGER NOT NULL DEFAULT 3,
    "error" TEXT,
    "lockedBy" TEXT,
    "heartbeatAt" TIMESTAMP(3),
    "startedAt" TIMESTAMP(3),
    "finishedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AnalysisJob_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OutreachDraft" (
    "id" TEXT NOT NULL,
    "businessId" TEXT NOT NULL,
    "analysisId" TEXT,
    "subject" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "status" "OutreachStatus" NOT NULL DEFAULT 'DRAFT',
    "model" TEXT,
    "issueIds" TEXT[],
    "contactedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OutreachDraft_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ApiUsage" (
    "id" TEXT NOT NULL,
    "provider" "ApiProvider" NOT NULL,
    "operation" TEXT NOT NULL,
    "model" TEXT,
    "inputTokens" INTEGER,
    "outputTokens" INTEGER,
    "cacheReadTokens" INTEGER,
    "cacheCreationTokens" INTEGER,
    "success" BOOLEAN NOT NULL,
    "error" TEXT,
    "businessId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ApiUsage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AppSetting" (
    "key" TEXT NOT NULL,
    "value" JSONB NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AppSetting_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "ActivityLog" (
    "id" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "businessId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ActivityLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Business_domain_key" ON "Business"("domain");

-- CreateIndex
CREATE INDEX "Business_status_idx" ON "Business"("status");

-- CreateIndex
CREATE INDEX "Business_nameKey_idx" ON "Business"("nameKey");

-- CreateIndex
CREATE INDEX "Business_industry_idx" ON "Business"("industry");

-- CreateIndex
CREATE INDEX "Business_country_city_idx" ON "Business"("country", "city");

-- CreateIndex
CREATE INDEX "Business_leadScore_idx" ON "Business"("leadScore");

-- CreateIndex
CREATE INDEX "Business_createdAt_idx" ON "Business"("createdAt");

-- CreateIndex
CREATE INDEX "BusinessSource_businessId_idx" ON "BusinessSource"("businessId");

-- CreateIndex
CREATE INDEX "BusinessSource_source_idx" ON "BusinessSource"("source");

-- CreateIndex
CREATE INDEX "BusinessNote_businessId_createdAt_idx" ON "BusinessNote"("businessId", "createdAt");

-- CreateIndex
CREATE INDEX "Website_domain_idx" ON "Website"("domain");

-- CreateIndex
CREATE UNIQUE INDEX "Website_businessId_url_key" ON "Website"("businessId", "url");

-- CreateIndex
CREATE INDEX "WebsiteAnalysis_businessId_createdAt_idx" ON "WebsiteAnalysis"("businessId", "createdAt");

-- CreateIndex
CREATE INDEX "WebsiteAnalysis_status_idx" ON "WebsiteAnalysis"("status");

-- CreateIndex
CREATE INDEX "WebsitePage_analysisId_idx" ON "WebsitePage"("analysisId");

-- CreateIndex
CREATE INDEX "Screenshot_analysisId_idx" ON "Screenshot"("analysisId");

-- CreateIndex
CREATE INDEX "Screenshot_businessId_idx" ON "Screenshot"("businessId");

-- CreateIndex
CREATE INDEX "WebsiteIssue_analysisId_idx" ON "WebsiteIssue"("analysisId");

-- CreateIndex
CREATE INDEX "WebsiteIssue_businessId_idx" ON "WebsiteIssue"("businessId");

-- CreateIndex
CREATE INDEX "WebsiteIssue_category_severity_idx" ON "WebsiteIssue"("category", "severity");

-- CreateIndex
CREATE INDEX "Opportunity_businessId_idx" ON "Opportunity"("businessId");

-- CreateIndex
CREATE INDEX "Opportunity_service_idx" ON "Opportunity"("service");

-- CreateIndex
CREATE INDEX "Opportunity_priority_idx" ON "Opportunity"("priority");

-- CreateIndex
CREATE UNIQUE INDEX "Opportunity_analysisId_service_key" ON "Opportunity"("analysisId", "service");

-- CreateIndex
CREATE UNIQUE INDEX "LeadScore_analysisId_key" ON "LeadScore"("analysisId");

-- CreateIndex
CREATE INDEX "LeadScore_businessId_createdAt_idx" ON "LeadScore"("businessId", "createdAt");

-- CreateIndex
CREATE INDEX "LeadScore_priority_idx" ON "LeadScore"("priority");

-- CreateIndex
CREATE INDEX "AnalysisJob_status_createdAt_idx" ON "AnalysisJob"("status", "createdAt");

-- CreateIndex
CREATE INDEX "AnalysisJob_businessId_idx" ON "AnalysisJob"("businessId");

-- CreateIndex
CREATE INDEX "OutreachDraft_businessId_createdAt_idx" ON "OutreachDraft"("businessId", "createdAt");

-- CreateIndex
CREATE INDEX "OutreachDraft_status_idx" ON "OutreachDraft"("status");

-- CreateIndex
CREATE INDEX "ApiUsage_provider_createdAt_idx" ON "ApiUsage"("provider", "createdAt");

-- CreateIndex
CREATE INDEX "ActivityLog_createdAt_idx" ON "ActivityLog"("createdAt");

-- AddForeignKey
ALTER TABLE "BusinessSource" ADD CONSTRAINT "BusinessSource_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BusinessNote" ADD CONSTRAINT "BusinessNote_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Website" ADD CONSTRAINT "Website_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WebsiteAnalysis" ADD CONSTRAINT "WebsiteAnalysis_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WebsiteAnalysis" ADD CONSTRAINT "WebsiteAnalysis_websiteId_fkey" FOREIGN KEY ("websiteId") REFERENCES "Website"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WebsitePage" ADD CONSTRAINT "WebsitePage_analysisId_fkey" FOREIGN KEY ("analysisId") REFERENCES "WebsiteAnalysis"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Screenshot" ADD CONSTRAINT "Screenshot_analysisId_fkey" FOREIGN KEY ("analysisId") REFERENCES "WebsiteAnalysis"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Screenshot" ADD CONSTRAINT "Screenshot_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Screenshot" ADD CONSTRAINT "Screenshot_pageId_fkey" FOREIGN KEY ("pageId") REFERENCES "WebsitePage"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WebsiteIssue" ADD CONSTRAINT "WebsiteIssue_analysisId_fkey" FOREIGN KEY ("analysisId") REFERENCES "WebsiteAnalysis"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WebsiteIssue" ADD CONSTRAINT "WebsiteIssue_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WebsiteIssue" ADD CONSTRAINT "WebsiteIssue_pageId_fkey" FOREIGN KEY ("pageId") REFERENCES "WebsitePage"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WebsiteIssue" ADD CONSTRAINT "WebsiteIssue_screenshotId_fkey" FOREIGN KEY ("screenshotId") REFERENCES "Screenshot"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Opportunity" ADD CONSTRAINT "Opportunity_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Opportunity" ADD CONSTRAINT "Opportunity_analysisId_fkey" FOREIGN KEY ("analysisId") REFERENCES "WebsiteAnalysis"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LeadScore" ADD CONSTRAINT "LeadScore_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LeadScore" ADD CONSTRAINT "LeadScore_analysisId_fkey" FOREIGN KEY ("analysisId") REFERENCES "WebsiteAnalysis"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AnalysisJob" ADD CONSTRAINT "AnalysisJob_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AnalysisJob" ADD CONSTRAINT "AnalysisJob_analysisId_fkey" FOREIGN KEY ("analysisId") REFERENCES "WebsiteAnalysis"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OutreachDraft" ADD CONSTRAINT "OutreachDraft_businessId_fkey" FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OutreachDraft" ADD CONSTRAINT "OutreachDraft_analysisId_fkey" FOREIGN KEY ("analysisId") REFERENCES "WebsiteAnalysis"("id") ON DELETE SET NULL ON UPDATE CASCADE;
