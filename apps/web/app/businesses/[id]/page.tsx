"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  type AnalysisDetail,
  type BusinessDetail,
  type IntegrationStatus,
  DISCOVERY_SOURCE_LABELS,
} from "@leadlens/shared";
import { ArrowLeft, ExternalLink, FileText, Globe, Mail, MapPin, Pencil, Phone, RefreshCw, ScanSearch, Star, Trash2 } from "lucide-react";
import { GoogleRating } from "@/components/contact-links";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { Pill, PriorityBadge, ServiceBadge, SeverityBadge, StatusBadge } from "@/components/badges";
import { BusinessFormDialog } from "@/components/business-form";
import { Confirm } from "@/components/confirm";
import { JobProgress } from "@/components/job-progress";
import { BusinessOutreach } from "@/components/outreach-composer";
import { ScoreBreakdown } from "@/components/score-breakdown";
import { TechStack } from "@/components/tech-stack";
import { EmptyState, ErrorState, LoadingRows, Spinner } from "@/components/states";
import { StatusSelect } from "@/components/status-select";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { useStartAnalysis } from "@/hooks/use-analyse";
import { useDocumentTitle } from "@/hooks/use-document-title";
import { api, errorMessage } from "@/lib/api";
import { formatDate, formatDateTime, formatLocation, humanize, timeAgo } from "@/lib/format";

export default function BusinessPage() {
  const { id } = useParams<{ id: string }>();
  const qc = useQueryClient();
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const analyse = useStartAnalysis();

  const query = useQuery({
    queryKey: ["business", id],
    queryFn: () => api.get<BusinessDetail>(`/businesses/${id}`),
    refetchInterval: (q) => (q.state.data?.activeJob ? 2500 : false),
  });
  const b = query.data;
  useDocumentTitle(b?.name);
  const latestId = b?.latestAnalysisId ?? null;
  const analysis = useQuery({
    queryKey: ["analysis", latestId],
    queryFn: () => api.get<AnalysisDetail>(`/analyses/${latestId}`),
    enabled: Boolean(latestId),
  });
  const integrations = useQuery({ queryKey: ["integrations"], queryFn: () => api.get<IntegrationStatus>("/integrations/status") });

  const update = useMutation({
    // Status changes run one after another, so a quick second pick can't be overtaken by the first.
    // The select shows the latest pick meanwhile (see StatusSelect).
    scope: { id: `business-status-${id}` },
    mutationKey: ["business-status", id],
    mutationFn: (status: string) => api.patch<BusinessDetail>(`/businesses/${id}`, { status }),
    onSuccess: () => toast.success("Status updated"),
    onError: (e) => toast.error(errorMessage(e)),
    onSettled: () => {
      // Refetch once the last queued change is saved, not after each one.
      if (qc.isMutating({ mutationKey: ["business-status", id] }) <= 1) {
        for (const k of ["business", "businesses", "leads", "dashboard"]) qc.invalidateQueries({ queryKey: [k] });
      }
    },
  });
  const remove = useMutation({
    mutationFn: () => api.delete(`/businesses/${id}`),
    onSuccess: () => {
      toast.success("Business deleted");
      for (const k of ["businesses", "dashboard", "leads"]) qc.invalidateQueries({ queryKey: [k] });
      router.push("/businesses");
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const removeAnalysis = useMutation({
    mutationFn: (analysisId: string) => api.delete(`/analyses/${analysisId}`),
    onSuccess: () => {
      toast.success("Analysis deleted");
      for (const k of ["business", "businesses", "analyses", "analysis", "leads", "opportunities", "dashboard"]) qc.invalidateQueries({ queryKey: [k] });
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const refreshGoogle = useMutation({
    mutationFn: () => api.post<{ rating: number | null; reviewCount: number | null; closedPermanently: boolean }>(`/discovery/google-places/refresh/${id}`),
    onSuccess: (r) => {
      toast.success(r.closedPermanently ? "Updated. Google now lists this business as permanently closed." : r.rating != null ? `Updated: rated ${r.rating.toFixed(1)} on Google` : "Updated. Google has no rating for it yet.");
      for (const k of ["business", "businesses", "discovery"]) qc.invalidateQueries({ queryKey: [k] });
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  if (query.isPending) return <LoadingRows rows={10} />;
  if (query.isError || !b) return <ErrorState error={query.error} onRetry={() => query.refetch()} />;

  const a = analysis.data;
  const outreachBlock = !integrations.data?.anthropic.configured
    ? "Add ANTHROPIC_API_KEY to .env (or sign in with: ant auth login) to write drafts with Claude."
    : !latestId
      ? "Analyse the website first: drafts are written from real findings."
      : a && a.issues.length === 0
        ? "The latest analysis found no problems to write about."
        : null;
  // When the business is in a pipeline-only status, show it as an option so the select isn't blank.

  return (
    <>
      <Link href="/businesses" className="mb-4 inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> All businesses
      </Link>

      <div className="hero-panel mb-7 flex flex-col gap-5 px-5 py-6 sm:px-8 sm:py-8 lg:flex-row lg:items-end lg:justify-between">
        <div className="min-w-0">
          <div className="mb-2 flex flex-wrap items-center gap-2">
            <StatusBadge status={b.status} />
            {b.sources.map((s) => (
              <Pill key={s}>{DISCOVERY_SOURCE_LABELS[s]}</Pill>
            ))}
          </div>
          <h1 className="text-3xl font-light sm:text-[42px] sm:leading-tight">{b.name}</h1>
          <p className="mt-1.5 text-sm text-white/85">
            {[b.industry, b.category].filter(Boolean).join(" · ") || "No industry set"} · added {formatDate(b.createdAt)}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <StatusSelect value={b.status} onChange={(s) => update.mutateAsync(s)} />
          <Button variant="outline" onClick={() => setEditing(true)}>
            <Pencil /> Edit
          </Button>
          <Confirm
            trigger={
              <Button variant="outline" size="icon" aria-label="Delete business" className="hover:border-bad hover:text-bad">
                <Trash2 />
              </Button>
            }
            title={`Delete ${b.name}?`}
            description="This removes the business with its analyses, screenshots, notes and drafts. It can't be undone."
            confirmLabel="Delete"
            destructive
            onConfirm={() => remove.mutate()}
          />
          <Button onClick={() => analyse.mutate([b.id])} disabled={analyse.isPending || Boolean(b.activeJob)}>
            {analyse.isPending ? <Spinner /> : <ScanSearch />} {b.lastAnalysedAt ? "Re-analyse website" : "Analyse website"}
          </Button>
        </div>
      </div>

      {b.activeJob && <div className="mb-6"><JobProgress job={b.activeJob} /></div>}

      <div className="grid gap-6 xl:grid-cols-[1fr_340px]">
        <div className="min-w-0 space-y-6">
          <Tabs defaultValue="analysis">
            <TabsList>
              <TabsTrigger value="analysis">Latest analysis</TabsTrigger>
              <TabsTrigger value="outreach">Outreach</TabsTrigger>
              <TabsTrigger value="history">History ({b.analyses.length})</TabsTrigger>
              <TabsTrigger value="notes">Notes ({b.notes.length})</TabsTrigger>
            </TabsList>

            <TabsContent value="analysis" className="mt-4">
              {!latestId ? (
                <EmptyState
                  icon={ScanSearch}
                  title="Not analysed yet"
                  description={b.websiteUrl ? "Run an analysis to crawl the website, check it for problems, and score the lead." : "This business has no website. An analysis still records that as an opportunity and scores the lead."}
                  action={<Button onClick={() => analyse.mutate([b.id])} disabled={Boolean(b.activeJob)}><ScanSearch /> Analyse now</Button>}
                />
              ) : analysis.isPending ? (
                <LoadingRows />
              ) : analysis.isError || !a ? (
                <ErrorState error={analysis.error} onRetry={() => analysis.refetch()} />
              ) : (
                <LatestAnalysis a={a} />
              )}
            </TabsContent>

            <TabsContent value="outreach" className="mt-4">
              <BusinessOutreach businessId={b.id} analysisId={latestId} canGenerate={outreachBlock} />
            </TabsContent>

            <TabsContent value="history" className="mt-4">
              {b.analyses.length === 0 ? (
                <EmptyState title="No analyses yet" />
              ) : (
                <ul className="divide-y divide-border overflow-hidden rounded-[22px] bg-card">
                  {b.analyses.map((x) => (
                    <li key={x.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm">
                      <div>
                        <div className="font-medium">{formatDateTime(x.completedAt ?? x.createdAt)}</div>
                        <div className="text-xs text-muted-foreground">
                          {humanize(x.status)} · {x.pagesCrawled} pages · {x.issueCount} problems · {x.opportunityCount} opportunities · AI {humanize(x.aiStatus).toLowerCase()}
                          {x.error && <span className="text-bad"> · {x.error}</span>}
                        </div>
                      </div>
                      <div className="flex items-center gap-3">
                        {x.score !== null && <span className="font-mono tabular-nums">{x.score}/100</span>}
                        {x.status === "COMPLETED" && (
                          <Button size="sm" variant="outline" asChild>
                            <Link href={`/reports/${x.id}`}><FileText /> Report</Link>
                          </Button>
                        )}
                        {!["PENDING", "CRAWLING", "ANALYSING"].includes(x.status) && (
                          <Confirm
                            trigger={
                              <Button size="icon-sm" variant="outline" aria-label={`Delete analysis from ${formatDateTime(x.completedAt ?? x.createdAt)}`} className="hover:border-bad hover:text-bad">
                                <Trash2 />
                              </Button>
                            }
                            title="Delete this analysis?"
                            description="Its findings, screenshots, report files and score are removed. The business keeps its other analyses, and its score falls back to the newest one left."
                            confirmLabel="Delete"
                            destructive
                            onConfirm={() => removeAnalysis.mutate(x.id)}
                          />
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </TabsContent>

            <TabsContent value="notes" className="mt-4">
              <Notes business={b} />
            </TabsContent>
          </Tabs>
        </div>

        <aside className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center justify-between gap-2 text-[15px] font-bold">
                Contact & details
                {b.sources.includes("GOOGLE_PLACES") && (
                  <Button
                    size="xs"
                    variant="outline"
                    onClick={() => refreshGoogle.mutate()}
                    disabled={refreshGoogle.isPending}
                    title="Fetches the current rating, and a phone number if missing, from Google Maps. Uses 1 of this month's Google searches."
                  >
                    {refreshGoogle.isPending ? <Spinner /> : <RefreshCw />} Refresh from Google
                  </Button>
                )}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              <Detail icon={<Globe />} label="Website">
                {b.websiteUrl ? (
                  <a href={b.websiteUrl} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1 break-all hover:text-primary">
                    {b.domain ?? b.websiteUrl} <ExternalLink className="size-3" />
                  </a>
                ) : (
                  <span className="text-warn">No website</span>
                )}
              </Detail>
              <Detail icon={<Mail />} label="Email">{b.email ? <a href={`mailto:${b.email}`} className="break-all hover:text-primary">{b.email}</a> : "—"}</Detail>
              <Detail icon={<Phone />} label="Phone">{b.phone ? <a href={`tel:${b.phone}`} className="hover:text-primary">{b.phone}</a> : "—"}</Detail>
              <Detail icon={<MapPin />} label="Location">{formatLocation(b) || "—"}</Detail>
              {b.googleRating != null && (
                <Detail icon={<Star />} label="Google rating">
                  <GoogleRating rating={b.googleRating} reviewCount={b.googleReviewCount} mapsUrl={b.sourceUrl} />
                </Detail>
              )}
              {b.socialProfiles && Object.keys(b.socialProfiles).length > 0 && (
                <div className="flex flex-wrap gap-2 pt-1">
                  {Object.entries(b.socialProfiles).map(([k, url]) => (
                    <a key={k} href={url} target="_blank" rel="noreferrer noopener" className="rounded-[5px] border border-border px-2.5 py-0.5 text-xs capitalize hover:border-primary hover:text-primary">{k}</a>
                  ))}
                </div>
              )}
              {b.description && <p className="border-t border-border pt-3 text-brand-text-2">{b.description}</p>}
              {b.sourceUrl && (
                <a href={b.sourceUrl} target="_blank" rel="noreferrer noopener" className="block text-xs text-muted-foreground hover:text-primary">{/(^|\.)google\.[a-z.]+$/.test(safeHost(b.sourceUrl)) ? "View on Google Maps ↗" : "Source ↗"}</a>
              )}
            </CardContent>
          </Card>
          {a?.leadScore && (
            <Card>
              <CardHeader><CardTitle className="text-[15px] font-bold">Lead score</CardTitle></CardHeader>
              <CardContent><ScoreBreakdown score={a.leadScore} /></CardContent>
            </Card>
          )}
          {a?.crawlSummary?.reachable && (a.crawlSummary.techStack?.length || a.crawlSummary.technologies.length) ? (
            <Card>
              <CardHeader>
                <CardTitle className="text-[15px] font-bold">Built with</CardTitle>
                <CardDescription className="text-xs">Detected from the site&apos;s headers, code and running page. Hover for the evidence.</CardDescription>
              </CardHeader>
              <CardContent><TechStack summary={a.crawlSummary} className="sm:grid-cols-[6.5rem_1fr]" /></CardContent>
            </Card>
          ) : null}
        </aside>
      </div>

      <BusinessFormDialog open={editing} onOpenChange={setEditing} business={b} />
    </>
  );
}

function Detail({ icon, label, children }: { icon: React.ReactNode; label: string; children: React.ReactNode }) {
  return (
    <div className="flex gap-3">
      <span className="mt-0.5 text-muted-foreground [&_svg]:size-4">{icon}</span>
      <div className="min-w-0">
        <div className="text-xs text-muted-foreground">{label}</div>
        <div>{children}</div>
      </div>
    </div>
  );
}

function LatestAnalysis({ a }: { a: AnalysisDetail }) {
  const issues = [...a.issues].sort((x, y) => ["CRITICAL", "HIGH", "MEDIUM", "LOW"].indexOf(x.severity) - ["CRITICAL", "HIGH", "MEDIUM", "LOW"].indexOf(y.severity));
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-[22px] bg-card p-4 text-sm">
        <div className="text-brand-text-2">
          Analysed {timeAgo(a.completedAt)} · {a.pagesCrawled} pages · {a.issues.length} problems · {a.opportunities.length} opportunities
          {a.aiStatus === "SKIPPED" && <span className="text-muted-foreground"> · rule-based checks only (AI skipped)</span>}
          {a.aiStatus === "FAILED" && <span className="text-warn"> · AI step failed: {a.aiError}</span>}
          {a.status === "FAILED" && <span className="text-bad"> · {a.error}</span>}
        </div>
        <Button size="sm" asChild>
          <Link href={`/reports/${a.id}`}><FileText /> Full report</Link>
        </Button>
      </div>
      <CrawlNotice a={a} />
      {a.aiAssessment?.summary && <p className="text-[15px] leading-relaxed text-brand-text-2">{a.aiAssessment.summary}</p>}

      <section>
        <h2 className="mb-3 text-base font-bold">Opportunities</h2>
        {a.opportunities.length === 0 ? (
          <p className="text-sm text-muted-foreground">No service opportunities were backed by evidence.</p>
        ) : (
          <div className="grid gap-3 md:grid-cols-2">
            {a.opportunities.map((o) => (
              <div key={o.id} className="rounded-[22px] bg-card p-4">
                <div className="mb-2 flex flex-wrap items-center gap-2">
                  <ServiceBadge service={o.service} />
                  <PriorityBadge priority={o.priority} />
                </div>
                <p className="text-sm font-medium">{o.problem}</p>
                <p className="mt-1 text-xs text-muted-foreground">{o.benefit}</p>
              </div>
            ))}
          </div>
        )}
      </section>

      <section>
        <h2 className="mb-3 text-base font-bold">Problems found</h2>
        {issues.length === 0 ? (
          <p className="text-sm text-muted-foreground">No problems found.</p>
        ) : (
          <ul className="space-y-2">
            {issues.slice(0, 8).map((i) => (
              <li key={i.id} className="rounded-[22px] bg-card p-4">
                <div className="mb-1 flex flex-wrap items-center gap-2">
                  <SeverityBadge severity={i.severity} />
                  <span className="text-sm font-semibold">{i.title}</span>
                  <span className="ml-auto text-xs text-muted-foreground">{i.source === "AI" ? "Claude" : "Automated check"}</span>
                </div>
                <p className="text-sm text-brand-text-2">{i.description}</p>
                <p className="mt-2 border-l-2 border-primary/50 pl-3 text-xs text-muted-foreground">
                  <span className="text-foreground">Evidence:</span> {i.evidence}
                </p>
              </li>
            ))}
          </ul>
        )}
        {issues.length > 8 && (
          <Link href={`/reports/${a.id}`} className="mt-3 inline-block text-sm text-primary hover:underline">
            See all {issues.length} problems in the report →
          </Link>
        )}
      </section>
    </div>
  );
}

function Notes({ business }: { business: BusinessDetail }) {
  const [text, setText] = useState("");
  const qc = useQueryClient();
  const add = useMutation({
    mutationFn: () => api.post(`/businesses/${business.id}/notes`, { body: text }),
    onSuccess: () => {
      setText("");
      qc.invalidateQueries({ queryKey: ["business", business.id] });
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const del = useMutation({
    mutationFn: (noteId: string) => api.delete(`/businesses/${business.id}/notes/${noteId}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["business", business.id] }),
    onError: (e) => toast.error(errorMessage(e)),
  });
  return (
    <div className="space-y-4">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (text.trim()) add.mutate();
        }}
        className="space-y-2"
      >
        <Textarea value={text} onChange={(e) => setText(e.target.value)} placeholder="Add a note — a call, a reply, something to remember…" rows={3} aria-label="New note" />
        <Button type="submit" size="sm" disabled={!text.trim() || add.isPending}>{add.isPending && <Spinner />} Add note</Button>
      </form>
      {business.notes.length === 0 ? (
        <p className="text-sm text-muted-foreground">No notes yet.</p>
      ) : (
        <ul className="space-y-2">
          {business.notes.map((n) => (
            <li key={n.id} className="group rounded-[22px] bg-card p-4">
              <p className="text-sm whitespace-pre-wrap">{n.body}</p>
              <div className="mt-2 flex items-center justify-between text-xs text-muted-foreground">
                <span>{formatDateTime(n.createdAt)}</span>
                <button type="button" onClick={() => del.mutate(n.id)} className="hover:text-bad" aria-label="Delete note">Delete</button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Explains an analysis that couldn't look at the site, so an empty result isn't mistaken for a clean one. */
function CrawlNotice({ a }: { a: AnalysisDetail }) {
  const s = a.crawlSummary;
  if (!s) return null;
  if (s.inspectionBlocked) {
    return (
      <p className="rounded-xl border border-warn/30 bg-warn/5 px-4 py-3 text-sm text-warn">
        The site is online but didn&apos;t load in the inspection browser. It is probably blocking or rate-limiting automated visits, so nothing was judged and no score was given. Try re-analysing later.
      </p>
    );
  }
  if (!s.robotsAllowed) {
    return <p className="rounded-[22px] bg-card px-4 py-3 text-sm text-muted-foreground">The site&apos;s robots.txt asks not to be crawled, so it wasn&apos;t inspected.</p>;
  }
  if (!s.reachable && s.error) {
    return <p className="rounded-xl border border-bad/30 bg-bad/5 px-4 py-3 text-sm text-bad">The website could not be loaded: {s.error}</p>;
  }
  return null;
}

function safeHost(url: string) {
  try {
    return new URL(url).hostname;
  } catch {
    return "";
  }
}
