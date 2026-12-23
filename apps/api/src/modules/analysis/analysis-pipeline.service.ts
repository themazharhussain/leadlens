import { Injectable, Logger } from "@nestjs/common";
import { type CrawlSummary, normalizeWebsiteUrl } from "@leadlens/shared";
import { ActivityService } from "../../common/activity.service.js";
import { env } from "../../config/env.js";
import { PrismaService } from "../../common/prisma.service.js";
import { StorageService } from "../../common/storage.service.js";
import type { AnalysisJob, Business, Prisma, WebsitePage } from "../../generated/prisma/client.js";
import type { CrawledPage } from "../crawler/crawler.service.js";
import { CrawlerService } from "../crawler/crawler.service.js";
import type { PageSignals } from "../crawler/extractor.js";
import { AiError } from "../integrations/anthropic.service.js";
import { scoreLead } from "../leads/scoring.js";
import { type AiOpportunityInput, buildOpportunities } from "../opportunities/opportunity-engine.js";
import { SettingsService } from "../settings/settings.service.js";
import { AiAnalysisService } from "./ai-analysis.service.js";
import { runRuleChecks } from "./rule-checks.js";

export class JobPaused extends Error {}
export class JobCancelled extends Error {}
export class JobLost extends Error {}

/** Steps in order. A job records the last one it finished and resumes after it. */
export const STEPS = ["prepared", "crawled", "rules", "ai", "opportunities", "scored"] as const;
type Step = (typeof STEPS)[number];
const done = (job: AnalysisJob, step: Step) => job.step !== null && STEPS.indexOf(job.step as Step) >= STEPS.indexOf(step);

const LATE_STATUSES = ["CONTACTED", "CONVERTED", "ARCHIVED"];
const TEXT_LIMIT = 8000;

interface StoredAiAssessment {
  summary: string;
  design: string;
  technical: string;
  mobile: string;
  functionality: string;
  opportunities: AiOpportunityInput[];
}

/** Rebuilds the crawler's page shape from what was saved, so later steps work after a restart. */
export function pageFromRecord(p: WebsitePage, summary: CrawlSummary | null): CrawledPage {
  const signals = (p.signals ?? {}) as Partial<PageSignals> & { hasViewportMeta?: boolean; outdatedMarkup?: string[]; technologies?: string[] };
  const links = (p.links ?? { internal: [], external: [] }) as { internal: string[]; external: string[] };
  const images = (p.images ?? { samples: [] }) as { samples?: { src: string; alt: string | null }[]; all?: { src: string; alt: string | null }[] };
  return {
    url: p.url,
    depth: p.depth,
    httpStatus: p.httpStatus,
    loadMs: p.loadMs,
    title: p.title,
    metaDescription: p.metaDescription,
    hasViewportMeta: signals.hasViewportMeta ?? true,
    lang: null,
    canonical: null,
    headings: (p.headings ?? { h1: [], h2: [], h3: [] }) as CrawledPage["headings"],
    text: p.textExcerpt ?? "",
    wordCount: p.wordCount,
    links: { internal: links.internal ?? [], external: links.external ?? [] },
    images: images.all ?? images.samples ?? [],
    contacts: (p.contacts ?? { emails: [], phones: [], forms: 0, socials: {} }) as CrawledPage["contacts"],
    navigation: (p.navigation ?? []) as CrawledPage["navigation"],
    signals: {
      ecommerce: !!signals.ecommerce,
      booking: !!signals.booking,
      liveChat: !!signals.liveChat,
      login: !!signals.login,
      newsletter: !!signals.newsletter,
      contactForm: !!signals.contactForm,
      search: !!signals.search,
      blog: !!signals.blog,
      testimonials: !!signals.testimonials,
      map: !!signals.map,
      whatsapp: !!signals.whatsapp,
      matched: signals.matched ?? [],
    },
    technologies: signals.technologies ?? [],
    // Per-page detail isn't stored; the site-wide stack lives in the crawl summary.
    techStack: [],
    copyrightYear: summary?.copyrightYear ?? null,
    outdatedMarkup: signals.outdatedMarkup ?? [],
  };
}

export interface PipelineControl {
  checkpoint: () => Promise<void>;
  progress: (pct: number, message: string, step?: Step) => Promise<void>;
}

@Injectable()
export class AnalysisPipeline {
  private readonly logger = new Logger(AnalysisPipeline.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly crawler: CrawlerService,
    private readonly storage: StorageService,
    private readonly settings: SettingsService,
    private readonly aiAnalysis: AiAnalysisService,
    private readonly activity: ActivityService,
  ) {}

  async run(initial: AnalysisJob, ctl: PipelineControl) {
    let job = initial;
    const reload = async () => {
      job = (await this.prisma.analysisJob.findUnique({ where: { id: job.id } }))!;
      return job;
    };
    if (!job.businessId) throw new Error("Job has no business");
    const business = await this.prisma.business.findUnique({ where: { id: job.businessId } });
    if (!business) throw new Error("The business was deleted");
    const settings = await this.settings.get();
    // In tests (only), fixture sites on 127.0.0.1 are allowed; real runs need a public domain.
    const websiteUrl = normalizeWebsiteUrl(business.websiteUrl ?? business.domain) ?? (env.allowPrivateTargets ? business.websiteUrl : null);

    // 1. prepare: one analysis row per job, kept across resumes.
    if (!job.analysisId) {
      let websiteId: string | null = null;
      if (websiteUrl) {
        const website = await this.prisma.website.upsert({
          where: { businessId_url: { businessId: business.id, url: websiteUrl } },
          create: { businessId: business.id, url: websiteUrl, domain: new URL(websiteUrl).hostname.replace(/^www\./, "") },
          update: {},
        });
        websiteId = website.id;
      }
      const analysis = await this.prisma.websiteAnalysis.create({
        data: { businessId: business.id, websiteId, status: websiteUrl ? "CRAWLING" : "ANALYSING", startedAt: new Date() },
      });
      await this.prisma.analysisJob.update({ where: { id: job.id }, data: { analysisId: analysis.id } });
      await reload();
    }
    const analysisId = job.analysisId!;
    if (!LATE_STATUSES.includes(business.status)) {
      await this.prisma.business.update({ where: { id: business.id }, data: { status: "ANALYSING" } });
    }
    if (!done(job, "prepared")) await ctl.progress(5, "Prepared", "prepared");
    await reload();

    // 2. crawl
    if (!done(job, "crawled")) {
      await ctl.checkpoint();
      if (websiteUrl) await this.crawl(business, analysisId, websiteUrl, settings, ctl);
      await ctl.progress(65, "Website inspected", "crawled");
      await reload();
    }

    const analysis = await this.prisma.websiteAnalysis.findUniqueOrThrow({ where: { id: analysisId }, include: { pages: { orderBy: { createdAt: "asc" } }, screenshots: true } });
    const summary = (analysis.crawlSummary as CrawlSummary | null) ?? null;
    const pages = analysis.pages.map((p) => pageFromRecord(p, summary));

    // 3. deterministic rule checks
    if (!done(job, "rules")) {
      await ctl.checkpoint();
      const ruleIssues = runRuleChecks({ business, websiteUrl, summary, pages });
      await this.prisma.websiteIssue.deleteMany({ where: { analysisId, source: "RULE" } });
      for (const issue of ruleIssues) {
        await this.prisma.websiteIssue.create({
          data: {
            analysisId,
            businessId: business.id,
            source: "RULE",
            code: issue.code,
            title: issue.title,
            description: issue.description,
            category: issue.category,
            severity: issue.severity,
            evidence: issue.evidence,
            evidenceUrl: issue.evidenceUrl,
            recommendation: issue.recommendation,
            suggestedService: issue.suggestedService,
            confidence: issue.confidence,
            pageId: analysis.pages.find((p) => p.url === issue.evidenceUrl)?.id ?? null,
            screenshotId: issue.screenshotKind ? (analysis.screenshots.find((s) => s.kind === issue.screenshotKind)?.id ?? null) : null,
          },
        });
      }
      await ctl.progress(72, `${ruleIssues.length} rule-based findings`, "rules");
      await reload();
    }

    // 4. Claude review
    if (!done(job, "ai")) {
      await ctl.checkpoint();
      await this.runAi(business, analysisId, summary, pages, analysis.screenshots, settings, ctl);
      await ctl.progress(88, "AI review finished", "ai");
      await reload();
    }

    // 5. opportunities
    if (!done(job, "opportunities")) {
      await ctl.checkpoint();
      const issues = await this.prisma.websiteIssue.findMany({ where: { analysisId } });
      const stored = (await this.prisma.websiteAnalysis.findUnique({ where: { id: analysisId }, select: { aiAssessment: true } }))?.aiAssessment as StoredAiAssessment | null;
      const drafts = buildOpportunities(issues, stored?.opportunities ?? []);
      await this.prisma.$transaction([
        this.prisma.opportunity.deleteMany({ where: { analysisId } }),
        this.prisma.opportunity.createMany({
          data: drafts.map((d) => ({
            businessId: business.id,
            analysisId,
            service: d.service,
            problem: d.problem,
            benefit: d.benefit,
            priority: d.priority,
            confidence: d.confidence,
            issueIds: d.issueIds,
            evidence: d.evidence as unknown as Prisma.InputJsonValue,
          })),
        }),
      ]);
      await ctl.progress(94, `${drafts.length} opportunities`, "opportunities");
      await reload();
    }

    // 6. score
    if (!done(job, "scored")) {
      await ctl.checkpoint();
      await this.score(business, analysisId, websiteUrl, summary, pages, settings);
      await ctl.progress(100, "Scored", "scored");
    }
  }

  private async crawl(business: Business, analysisId: string, websiteUrl: string, settings: Awaited<ReturnType<SettingsService["get"]>>, ctl: PipelineControl) {
    // A resumed crawl starts clean: drop anything a previous, interrupted attempt saved.
    await this.prisma.$transaction([
      this.prisma.screenshot.deleteMany({ where: { analysisId } }),
      this.prisma.websitePage.deleteMany({ where: { analysisId } }),
    ]);
    await this.storage.removeAnalysisFiles(business.id, analysisId);
    const output = await this.storage.screenshotDir(business.id, analysisId);

    const result = await this.crawler.crawl(websiteUrl, {
      maxPages: settings.crawlerMaxPages,
      depth: settings.crawlerDepth,
      timeoutMs: settings.crawlerTimeoutMs,
      respectRobots: settings.crawlerRespectRobots,
      linkCheckLimit: settings.crawlerLinkCheckLimit,
      screenshots: {
        enabled: settings.screenshotsEnabled,
        mobile: settings.screenshotMobile,
        quality: settings.screenshotQuality,
        maxHeight: settings.screenshotMaxHeight,
      },
      output,
      checkpoint: ctl.checkpoint,
      onProgress: (message, fraction) => ctl.progress(5 + fraction * 60, message),
    });

    const pageIds = new Map<string, string>();
    for (const p of result.pages) {
      const row = await this.prisma.websitePage.create({
        data: {
          analysisId,
          url: p.url,
          depth: p.depth,
          httpStatus: p.httpStatus,
          title: p.title,
          metaDescription: p.metaDescription,
          headings: p.headings,
          wordCount: p.wordCount,
          textExcerpt: p.text.slice(0, TEXT_LIMIT),
          links: { internal: p.links.internal.slice(0, 100), external: p.links.external.slice(0, 50), internalCount: p.links.internal.length, externalCount: p.links.external.length },
          images: { total: p.images.length, missingAlt: p.images.filter((i) => !i.alt).length, samples: p.images.slice(0, 12), all: p.images.slice(0, 300) },
          contacts: p.contacts,
          navigation: p.navigation,
          signals: { ...p.signals, hasViewportMeta: p.hasViewportMeta, outdatedMarkup: p.outdatedMarkup, technologies: p.technologies },
          loadMs: p.loadMs,
        },
      });
      pageIds.set(p.url, row.id);
    }
    await this.storage.persist(...result.screenshots.map((s) => s.filePath));
    for (const s of result.screenshots) {
      await this.prisma.screenshot.create({
        data: { analysisId, businessId: business.id, pageId: pageIds.get(s.url) ?? null, kind: s.kind, url: s.url, filePath: s.filePath, width: s.width, height: s.height, bytes: s.bytes },
      });
    }
    const analysis = await this.prisma.websiteAnalysis.update({
      where: { id: analysisId },
      data: { crawlSummary: result.summary as unknown as Prisma.InputJsonValue, pagesCrawled: result.pages.length, status: "ANALYSING" },
    });
    if (analysis.websiteId) {
      await this.prisma.website.update({
        where: { id: analysis.websiteId },
        data: { reachable: result.summary.reachable, httpsEnabled: result.summary.reachable ? result.summary.https : null, finalUrl: result.summary.finalUrl, lastCheckedAt: new Date() },
      });
    }
  }

  private async runAi(
    business: Business,
    analysisId: string,
    summary: CrawlSummary | null,
    pages: CrawledPage[],
    screenshots: { id: string; kind: string; filePath: string; url: string }[],
    settings: Awaited<ReturnType<SettingsService["get"]>>,
    ctl: PipelineControl,
  ) {
    const skip = async (reason: string) => {
      await this.prisma.websiteAnalysis.update({ where: { id: analysisId }, data: { aiStatus: "SKIPPED", aiError: reason } });
    };
    if (!settings.aiEnabled) return skip("AI analysis is turned off in Settings.");
    if (!this.aiAnalysis.isConfigured()) return skip("Claude is not configured (ANTHROPIC_API_KEY is empty), so only rule-based checks ran.");
    if (!summary?.reachable || pages.length === 0) return skip("There were no pages to review.");

    await ctl.progress(75, "Claude is reviewing the evidence");
    const ruleFindings = await this.prisma.websiteIssue.findMany({ where: { analysisId, source: "RULE" }, select: { title: true, category: true, severity: true, evidence: true } });
    try {
      const result = await this.aiAnalysis.analyse({
        business,
        summary,
        pages,
        ruleFindings,
        screenshots,
        maxContentChars: settings.aiMaxContentChars,
        sendScreenshots: settings.aiSendScreenshots,
      });
      const pageRows = await this.prisma.websitePage.findMany({ where: { analysisId }, select: { id: true, url: true } });
      await this.prisma.websiteIssue.deleteMany({ where: { analysisId, source: "AI" } });
      const ids: string[] = [];
      for (const f of result.findings) {
        const row = await this.prisma.websiteIssue.create({
          data: {
            analysisId,
            businessId: business.id,
            source: "AI",
            title: f.title,
            description: f.description,
            category: f.category,
            severity: f.severity,
            evidence: f.evidence,
            evidenceUrl: f.evidenceUrl,
            recommendation: f.recommendation,
            suggestedService: f.suggestedService,
            confidence: f.confidence,
            screenshotId: f.screenshotId,
            pageId: pageRows.find((p) => p.url === f.evidenceUrl)?.id ?? null,
          },
        });
        ids.push(row.id);
      }
      const stored: StoredAiAssessment = {
        summary: result.assessment.summary,
        design: result.assessment.design,
        technical: result.assessment.technical,
        mobile: result.assessment.mobile,
        functionality: result.assessment.functionality,
        opportunities: result.opportunities.map((o) => ({
          service: o.service,
          problem: o.problem,
          businessBenefit: o.businessBenefit,
          priority: o.priority,
          confidence: o.confidence,
          issueIds: o.findingIndexes.map((i) => ids[i]).filter(Boolean),
        })),
      };
      await this.prisma.websiteAnalysis.update({
        where: { id: analysisId },
        data: { aiStatus: "COMPLETED", aiModel: result.model, aiError: null, aiAssessment: stored as unknown as Prisma.InputJsonValue },
      });
    } catch (e) {
      if (e instanceof JobPaused || e instanceof JobCancelled || e instanceof JobLost) throw e;
      const message = e instanceof AiError ? e.message : `AI analysis failed: ${(e as Error).message}`;
      this.logger.warn(`AI analysis failed for ${business.name}: ${message}`);
      await this.prisma.websiteAnalysis.update({ where: { id: analysisId }, data: { aiStatus: "FAILED", aiError: message.slice(0, 1000) } });
    }
  }

  private async score(business: Business, analysisId: string, websiteUrl: string | null, summary: CrawlSummary | null, pages: CrawledPage[], settings: Awaited<ReturnType<SettingsService["get"]>>) {
    if (summary?.inspectionBlocked) {
      // The site is up but refused the inspection browser: there is no evidence to score, so no score is
      // given and the business status is left alone. The analysis keeps the explanation for the user.
      await this.prisma.leadScore.deleteMany({ where: { analysisId } });
      await this.prisma.websiteAnalysis.update({ where: { id: analysisId }, data: { status: "COMPLETED", completedAt: new Date() } });
      const fresh = await this.prisma.business.findUniqueOrThrow({ where: { id: business.id }, select: { status: true } });
      await this.prisma.business.update({
        where: { id: business.id },
        data: {
          leadScore: null,
          leadPriority: null,
          latestAnalysisId: analysisId,
          lastAnalysedAt: new Date(),
          // Same as a job that ends without a result: unscored businesses go back to "New".
          status: LATE_STATUSES.includes(fresh.status) ? fresh.status : "NEW",
        },
      });
      await this.activity.log("analysis.blocked", `Could not inspect ${business.name}: the site did not load in the inspection browser`, business.id);
      return;
    }
    const [issues, opportunities, analysis] = await Promise.all([
      this.prisma.websiteIssue.findMany({ where: { analysisId } }),
      this.prisma.opportunity.findMany({ where: { analysisId } }),
      this.prisma.websiteAnalysis.findUniqueOrThrow({ where: { id: analysisId }, include: { _count: { select: { screenshots: true } } } }),
    ]);
    const siteEmails = [...new Set(pages.flatMap((p) => p.contacts.emails))];
    const sitePhones = [...new Set(pages.flatMap((p) => p.contacts.phones))];
    const socials = Object.keys((business.socialProfiles as object | null) ?? {}).length > 0 || pages.some((p) => Object.keys(p.contacts.socials).length > 0);
    const result = scoreLead({
      hasWebsite: !!websiteUrl,
      websiteReachable: !!summary?.reachable,
      issues,
      opportunities,
      offeredServices: settings.offeredServices,
      contacts: {
        email: !!business.email || siteEmails.length > 0,
        phone: !!business.phone || sitePhones.length > 0,
        formOrSocial: socials || pages.some((p) => p.signals.contactForm),
      },
      evidence: { pagesCrawled: analysis.pagesCrawled, screenshots: analysis._count.screenshots, aiCompleted: analysis.aiStatus === "COMPLETED" },
      weights: settings.scoringWeights,
    });

    await this.prisma.leadScore.upsert({
      where: { analysisId },
      create: { analysisId, businessId: business.id, total: result.total, priority: result.priority, breakdown: result.breakdown as unknown as Prisma.InputJsonValue, weights: settings.scoringWeights },
      update: { total: result.total, priority: result.priority, breakdown: result.breakdown as unknown as Prisma.InputJsonValue, weights: settings.scoringWeights },
    });
    await this.prisma.websiteAnalysis.update({ where: { id: analysisId }, data: { status: "COMPLETED", completedAt: new Date() } });

    const fresh = await this.prisma.business.findUniqueOrThrow({ where: { id: business.id } });
    // Social profiles linked from the business's own site fill gaps; links the user or a provider already saved win.
    const savedSocials = (fresh.socialProfiles as Record<string, string> | null) ?? {};
    const foundSocials: Record<string, string> = {};
    for (const p of pages) {
      for (const [network, url] of Object.entries(p.contacts.socials)) {
        if (!savedSocials[network] && !foundSocials[network]) foundSocials[network] = url;
      }
    }
    await this.prisma.business.update({
      where: { id: business.id },
      data: {
        leadScore: result.total,
        leadPriority: result.priority,
        latestAnalysisId: analysisId,
        lastAnalysedAt: new Date(),
        // Fill gaps with contact details published on the business's own site.
        email: fresh.email ?? siteEmails.find((e) => websiteUrl && e.endsWith(`@${new URL(websiteUrl).hostname.replace(/^www\./, "")}`)) ?? siteEmails[0] ?? null,
        phone: fresh.phone ?? sitePhones[0] ?? null,
        ...(Object.keys(foundSocials).length ? { socialProfiles: { ...savedSocials, ...foundSocials } } : {}),
        status: LATE_STATUSES.includes(fresh.status) ? fresh.status : result.priority === "NOT_QUALIFIED" ? "NOT_QUALIFIED" : "QUALIFIED",
      },
    });
    if (Object.keys(foundSocials).length) {
      const names = Object.keys(foundSocials).map((k) => k.charAt(0).toUpperCase() + k.slice(1));
      await this.activity.log("business.socials-found", `Saved ${names.join(", ")} link${names.length === 1 ? "" : "s"} found on ${business.name}'s website`, business.id);
    }
    await this.activity.log(
      "analysis.completed",
      `Analysed ${business.name}: score ${result.total} (${result.priority.toLowerCase().replace("_", " ")}), ${issues.length} findings, ${opportunities.length} opportunities`,
      business.id,
    );
  }
}
