"use client";

import { useQuery } from "@tanstack/react-query";
import { type AnalysisDetail, type BusinessDetail, ISSUE_CATEGORY_LABELS, type IssueRecord, SERVICE_LABELS, SEVERITY_WEIGHT } from "@leadlens/shared";
import { ArrowLeft, Download, ExternalLink, Printer } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { type ReactNode, useState } from "react";
import { Pill, PriorityBadge, ServiceBadge, SeverityBadge } from "@/components/badges";
import { ScoreBreakdown } from "@/components/score-breakdown";
import { TechStack } from "@/components/tech-stack";
import { ErrorState, LoadingRows } from "@/components/states";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { useDocumentTitle } from "@/hooks/use-document-title";
import { api, downloadUrl, screenshotUrl } from "@/lib/api";
import { formatBytes, formatDateTime, formatLocation, formatMs, pct } from "@/lib/format";

type Report = { generatedAt: string; business: BusinessDetail; analysis: AnalysisDetail };

const SECTIONS = [
  "Business overview",
  "Website overview",
  "Screenshots",
  "Design assessment",
  "Technical assessment",
  "Mobile assessment",
  "Functionality assessment",
  "Identified problems",
  "Opportunities",
  "Recommended services",
  "Lead score",
  "Contact information",
  "Evidence and source URLs",
];

export default function ReportPage() {
  const { analysisId } = useParams<{ analysisId: string }>();
  const query = useQuery({ queryKey: ["report", analysisId], queryFn: () => api.get<Report>(`/reports/${analysisId}`) });
  useDocumentTitle(query.data ? `Report: ${query.data.business.name}` : null);

  if (query.isPending) return <LoadingRows rows={12} />;
  if (query.isError || !query.data) return <ErrorState error={query.error} onRetry={() => query.refetch()} />;
  const { business: b, analysis: a, generatedAt } = query.data;

  return (
    <div className="mx-auto max-w-5xl">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3 print:hidden">
        <Link href={`/businesses/${b.id}`} className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft className="size-4" /> {b.name}
        </Link>
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => window.print()}>
            <Printer /> Print / PDF
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button>
                <Download /> Export
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {[
                ["html", "HTML (with screenshots)"],
                ["md", "Markdown"],
                ["json", "JSON (raw data)"],
              ].map(([f, label]) => (
                <DropdownMenuItem key={f} asChild>
                  <a href={downloadUrl(`/reports/${a.id}/export`, { format: f })} download>{label}</a>
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      <header className="mb-8 rounded-[22px] bg-card p-6 sm:p-8">
        <p className="eyebrow mb-3">Website & opportunity report</p>
        <h1 className="text-3xl font-light tracking-tight sm:text-4xl">{b.name}</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Analysed {formatDateTime(a.completedAt)} · report generated {formatDateTime(generatedAt)}
          {a.aiModel && a.aiStatus === "COMPLETED" ? ` · AI review by ${a.aiModel}` : " · automated checks only"}
        </p>
        {a.crawlSummary?.inspectionBlocked && (
          <p className="mt-5 max-w-3xl rounded-xl border border-warn/30 bg-warn/5 px-4 py-3 text-sm text-warn">
            The site is online but didn&apos;t load in the inspection browser (it is probably blocking automated visits), so nothing below was judged and no score was given.
          </p>
        )}
        {a.aiAssessment?.summary && <p className="mt-5 max-w-3xl text-[15px] leading-relaxed text-brand-text-2">{a.aiAssessment.summary}</p>}
        <nav className="mt-6 flex flex-wrap gap-1.5 print:hidden" aria-label="Report sections">
          {SECTIONS.map((s, i) => (
            <a key={s} href={`#s${i + 1}`} className="rounded-[5px] border border-border px-2.5 py-0.5 text-xs text-muted-foreground hover:border-primary hover:text-primary">
              {i + 1}. {s}
            </a>
          ))}
        </nav>
      </header>

      <div className="space-y-6">
        <Section n={1}>
          <Grid
            rows={[
              ["Name", b.name],
              ["Industry", b.industry],
              ["Category", b.category],
              ["Location", formatLocation(b)],
              ["Website", b.websiteUrl ? <Ext href={b.websiteUrl}>{b.domain ?? b.websiteUrl}</Ext> : "No website"],
              ["Description", b.description],
            ]}
          />
        </Section>

        <Section n={2}>
          <WebsiteOverview a={a} />
        </Section>

        <Section n={3}>
          {a.screenshots.length === 0 ? (
            <Muted>No screenshots were captured{a.crawlSummary?.reachable === false ? " because the website could not be reached" : ""}.</Muted>
          ) : (
            <div className="grid gap-4 md:grid-cols-[1fr_220px]">
              {a.screenshots
                .filter((s) => s.kind !== "PAGE")
                .map((s) => (
                  <figure key={s.id} className={s.kind === "MOBILE" ? "md:order-2" : ""}>
                    <a href={screenshotUrl(s.id)} target="_blank" rel="noreferrer" className="block max-h-[560px] overflow-hidden rounded-xl border border-border">
                      <Shot id={s.id} alt={`${s.kind === "MOBILE" ? "Mobile" : "Desktop"} screenshot of ${s.url}`} className="w-full" />
                    </a>
                    <figcaption className="mt-1.5 text-xs text-muted-foreground">
                      {s.kind === "MOBILE" ? "Mobile (390px)" : "Desktop (1366px)"} · {s.url}
                    </figcaption>
                  </figure>
                ))}
              {a.screenshots.some((s) => s.kind === "PAGE") && (
                <div className="flex flex-wrap gap-3 md:col-span-2 md:order-3">
                  {a.screenshots
                    .filter((s) => s.kind === "PAGE")
                    .map((s) => (
                      <a key={s.id} href={screenshotUrl(s.id)} target="_blank" rel="noreferrer" className="w-40 overflow-hidden rounded-lg border border-border hover:border-primary" title={s.url}>
                        <Shot id={s.id} alt={`Screenshot of ${s.url}`} className="h-28 w-full object-cover object-top" />
                        <span className="block truncate px-2 py-1 text-[11px] text-muted-foreground">{new URL(s.url).pathname}</span>
                      </a>
                    ))}
                </div>
              )}
            </div>
          )}
        </Section>

        {(["design", "technical", "mobile", "functionality"] as const).map((k, i) => (
          <Section key={k} n={4 + i}>
            <Assessment text={a.aiAssessment?.[k]} issues={a.issues.filter((x) => assessmentFor(x) === k)} aiStatus={a.aiStatus} />
          </Section>
        ))}

        <Section n={8}>
          <Problems issues={a.issues} screenshots={a.screenshots} />
        </Section>

        <Section n={9}>
          {a.opportunities.length === 0 ? (
            <Muted>No opportunities were backed by evidence.</Muted>
          ) : (
            <div className="space-y-3">
              {a.opportunities.map((o) => (
                <div key={o.id} className="rounded-xl border border-border p-4">
                  <div className="mb-2 flex flex-wrap items-center gap-2">
                    <ServiceBadge service={o.service} />
                    <PriorityBadge priority={o.priority} />
                    <span className="ml-auto text-xs text-muted-foreground">Confidence {pct(o.confidence)}</span>
                  </div>
                  <p className="font-medium">{o.problem}</p>
                  <p className="mt-1 text-sm text-brand-text-2">{o.benefit}</p>
                  <ul className="mt-3 space-y-1 border-l-2 border-primary/40 pl-3 text-xs text-muted-foreground">
                    {o.evidence.map((e, i) => (
                      <li key={i}>
                        <span className="text-foreground">{e.title}:</span> {e.evidence} {e.evidenceUrl && <Ext href={e.evidenceUrl} small>source</Ext>}
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          )}
        </Section>

        <Section n={10}>
          {a.opportunities.length === 0 ? (
            <Muted>None.</Muted>
          ) : (
            <div className="flex flex-wrap gap-2">
              {[...new Set(a.opportunities.map((o) => o.service))].map((s) => (
                <ServiceBadge key={s} service={s} />
              ))}
            </div>
          )}
        </Section>

        <Section n={11}>
          {a.leadScore ? (
            <div className="max-w-xl">
              <ScoreBreakdown score={a.leadScore} />
              <p className="mt-4 text-xs text-muted-foreground">Calculated by LeadLens from the evidence above, not by the AI. Weights can be changed in Settings.</p>
            </div>
          ) : (
            <Muted>No score was calculated.</Muted>
          )}
        </Section>

        <Section n={12}>
          <Grid
            rows={[
              ["Email", b.email ? <a href={`mailto:${b.email}`} className="hover:text-primary">{b.email}</a> : null],
              ["Phone", b.phone],
              ...Object.entries(b.socialProfiles ?? {}).map(([k, v]) => [k.charAt(0).toUpperCase() + k.slice(1), <Ext key={k} href={v}>{v}</Ext>] as [string, ReactNode]),
              ["Contact forms found", a.pages.some((p) => (p.contacts?.forms ?? 0) > 0) ? "Yes" : a.pages.length ? "No" : null],
            ]}
          />
        </Section>

        <Section n={13}>
          <Evidence a={a} />
        </Section>
      </div>
    </div>
  );
}

/** Which assessment section an issue supports (for sections 4–7). */
function assessmentFor(i: IssueRecord): "design" | "technical" | "mobile" | "functionality" {
  if (i.category === "DESIGN" || i.category === "CONTENT") return "design";
  if (i.category === "MOBILE") return "mobile";
  if (i.category === "FUNCTIONALITY") return "functionality";
  return "technical"; // TECHNICAL, PERFORMANCE, SEO, SECURITY
}

function Section({ n, children }: { n: number; children: ReactNode }) {
  return (
    <section id={`s${n}`} className="scroll-mt-20 rounded-[22px] bg-card p-6 break-inside-avoid">
      <h2 className="mb-4 flex items-center gap-3 text-lg font-bold">
        <span className="grid size-7 place-items-center rounded-full bg-primary font-mono text-xs font-bold text-primary-foreground">{n}</span>
        {SECTIONS[n - 1]}
      </h2>
      {children}
    </section>
  );
}

const Muted = ({ children }: { children: ReactNode }) => <p className="text-sm text-muted-foreground">{children}</p>;

function Ext({ href, children, small }: { href: string; children: ReactNode; small?: boolean }) {
  return (
    <a href={href} target="_blank" rel="noreferrer noopener" className={`inline-flex items-center gap-1 break-all hover:text-primary ${small ? "text-xs underline" : ""}`}>
      {children}
      {!small && <ExternalLink className="size-3 shrink-0" />}
    </a>
  );
}

function Grid({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-[180px_1fr]">
      {rows.map(([k, v]) => (
        <div key={k} className="contents">
          <dt className="text-muted-foreground">{k}</dt>
          <dd className="text-brand-text-2">{v === null || v === undefined || v === "" ? "—" : v}</dd>
        </div>
      ))}
    </dl>
  );
}

function WebsiteOverview({ a }: { a: AnalysisDetail }) {
  const c = a.crawlSummary;
  if (!c) return <Muted>No website was crawled{a.website ? "" : " — this business has no website"}.</Muted>;
  const home = a.pages[0];
  return (
    <Grid
      rows={[
        ["Address", c.finalUrl ? <Ext href={c.finalUrl}>{c.finalUrl}</Ext> : c.startUrl],
        ["Reachable", c.reachable ? `Yes (HTTP ${c.httpStatus ?? "—"})` : <span className="text-bad">No — {c.error ?? "unknown error"}</span>],
        ["HTTPS", c.https ? "Yes" : <span className="text-warn">No{c.sslError ? ` (${c.sslError})` : ""}</span>],
        ["HTTP → HTTPS redirect", c.httpRedirectsToHttps === null ? "—" : c.httpRedirectsToHttps ? "Yes" : "No"],
        ["Redirects", c.redirectChain.length > 1 ? c.redirectChain.join(" → ") : "None"],
        ["Page title", home?.title],
        ["Meta description", home?.metaDescription],
        ["Load time", c.timing ? `${formatMs(c.timing.loadMs)} (first byte ${formatMs(c.timing.ttfbMs)}) · ${c.timing.requestCount} requests · ${formatBytes(c.timing.transferBytes)}` : null],
        ["Mobile", c.mobile ? `${c.mobile.hasViewportMeta ? "Has" : "No"} viewport tag · layout ${c.mobile.viewportWidthPx}px wide${c.mobile.horizontalOverflowPx > 0 ? ` · scrolls sideways by ${c.mobile.horizontalOverflowPx}px` : ""}` : null],
        ["Built with", c.techStack?.length || c.technologies.length ? <TechStack summary={c} /> : null],
        ["Copyright year", c.copyrightYear],
        ["Pages crawled", `${a.pagesCrawled}${c.robotsAllowed ? "" : " (robots.txt limited the crawl)"}`],
      ]}
    />
  );
}

function Assessment({ text, issues, aiStatus }: { text?: string; issues: IssueRecord[]; aiStatus: AnalysisDetail["aiStatus"] }) {
  return (
    <div className="space-y-3">
      {text ? (
        <p className="text-[15px] leading-relaxed text-brand-text-2">{text}</p>
      ) : (
        <Muted>{aiStatus === "COMPLETED" ? "No comments in this area." : "No AI assessment for this analysis — automated checks only."}</Muted>
      )}
      {issues.length > 0 && (
        <ul className="flex flex-wrap gap-2">
          {issues.map((i) => (
            <li key={i.id}>
              <a href={`#issue-${i.id}`} className="inline-flex items-center gap-1.5 rounded-[5px] border border-border px-2.5 py-0.5 text-xs text-brand-text-2 hover:border-primary">
                <span className={i.severity === "HIGH" || i.severity === "CRITICAL" ? "text-bad" : i.severity === "MEDIUM" ? "text-warn" : "text-muted-foreground"}>●</span> {i.title}
              </a>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Problems({ issues, screenshots }: { issues: IssueRecord[]; screenshots: AnalysisDetail["screenshots"] }) {
  if (!issues.length) return <Muted>No problems found.</Muted>;
  const sorted = [...issues].sort((x, y) => SEVERITY_WEIGHT[y.severity] - SEVERITY_WEIGHT[x.severity]);
  return (
    <ul className="space-y-3">
      {sorted.map((i) => {
        const shot = screenshots.find((s) => s.id === i.screenshotId);
        return (
          <li key={i.id} id={`issue-${i.id}`} className="scroll-mt-20 rounded-xl border border-border p-4">
            <div className="mb-2 flex flex-wrap items-center gap-2">
              <SeverityBadge severity={i.severity} />
              <Pill>{ISSUE_CATEGORY_LABELS[i.category]}</Pill>
              <span className="font-semibold">{i.title}</span>
              <span className="ml-auto text-xs text-muted-foreground">
                {i.source === "AI" ? "Claude" : "Automated check"} · confidence {pct(i.confidence)}
              </span>
            </div>
            <p className="text-sm text-brand-text-2">{i.description}</p>
            <div className="mt-3 space-y-1 border-l-2 border-primary/40 pl-3 text-xs text-muted-foreground">
              <p>
                <span className="text-foreground">Evidence:</span> {i.evidence}
              </p>
              {(i.evidenceUrl || shot) && (
                <p className="flex flex-wrap gap-3">
                  {i.evidenceUrl && <Ext href={i.evidenceUrl} small>{i.evidenceUrl}</Ext>}
                  {shot && (
                    <a href={screenshotUrl(shot.id)} target="_blank" rel="noreferrer" className="underline hover:text-primary">
                      {shot.kind.toLowerCase()} screenshot
                    </a>
                  )}
                </p>
              )}
            </div>
            <p className="mt-3 text-sm">
              <span className="text-muted-foreground">Recommendation:</span> {i.recommendation}
              {i.suggestedService && <span className="text-muted-foreground"> · {SERVICE_LABELS[i.suggestedService]}</span>}
            </p>
          </li>
        );
      })}
    </ul>
  );
}

function Evidence({ a }: { a: AnalysisDetail }) {
  const c = a.crawlSummary;
  return (
    <div className="space-y-5 text-sm">
      <div>
        <h3 className="mb-2 font-semibold">Pages crawled</h3>
        {a.pages.length === 0 ? (
          <Muted>None.</Muted>
        ) : (
          <ul className="space-y-1">
            {a.pages.map((p) => (
              <li key={p.id} className="flex flex-wrap gap-x-3 text-brand-text-2">
                <span className={`font-mono text-xs ${p.httpStatus && p.httpStatus < 400 ? "text-good" : "text-bad"}`}>{p.httpStatus ?? "—"}</span>
                <Ext href={p.url} small>{p.url}</Ext>
                {p.title && <span className="text-muted-foreground">— {p.title}</span>}
              </li>
            ))}
          </ul>
        )}
      </div>
      {c && c.brokenLinks.length > 0 && (
        <div>
          <h3 className="mb-2 font-semibold">Broken links ({c.brokenLinks.length} of {c.checkedLinks} checked)</h3>
          <ul className="space-y-1 text-xs text-brand-text-2">
            {c.brokenLinks.map((l, i) => (
              <li key={i}>
                <span className="font-mono text-bad">{l.status ?? "error"}</span> {l.url} <span className="text-muted-foreground">on {l.foundOn}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {c && c.failedRequests.length > 0 && (
        <div>
          <h3 className="mb-2 font-semibold">Failed resources</h3>
          <ul className="space-y-1 text-xs text-brand-text-2">
            {c.failedRequests.slice(0, 20).map((r, i) => (
              <li key={i}>
                <span className="font-mono text-bad">{r.status ?? "failed"}</span> {r.resourceType} · {r.url}
              </li>
            ))}
          </ul>
        </div>
      )}
      {c && c.consoleErrors.length > 0 && (
        <div>
          <h3 className="mb-2 font-semibold">Browser console errors</h3>
          <ul className="space-y-1 font-mono text-xs text-brand-text-2">
            {c.consoleErrors.slice(0, 10).map((e, i) => (
              <li key={i} className="break-all">{e}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

/** A stored screenshot, with a placeholder when its file can't be loaded (e.g. missing from storage). */
function Shot({ id, alt, className }: { id: string; alt: string; className?: string }) {
  const [failed, setFailed] = useState(false);
  if (failed) {
    return <span className="flex min-h-28 w-full items-center justify-center bg-muted/40 p-4 text-center text-xs text-muted-foreground">Screenshot file unavailable</span>;
  }
  // Screenshots are served by the API from storage; next/image optimisation isn't useful here.
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={screenshotUrl(id)} alt={alt} className={className} loading="lazy" onError={() => setFailed(true)} />;
}
