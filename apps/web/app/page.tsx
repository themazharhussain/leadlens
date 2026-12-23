"use client";

import { useQuery } from "@tanstack/react-query";
import {
  BUSINESS_STATUS_LABELS,
  type DashboardStats,
  ISSUE_CATEGORY_LABELS,
  LEAD_PRIORITY_LABELS,
  LEAD_PRIORITIES,
  SERVICE_LABELS,
} from "@leadlens/shared";
import { Activity, AlertTriangle, Building2, Compass, Globe, Lightbulb, Plus, ScanSearch, Target } from "lucide-react";
import Link from "next/link";
import { AnalysesPerDayChart, CHART, ChartCard, HBarChart } from "@/components/charts";
import { PageHeader } from "@/components/page-header";
import { Stat } from "@/components/stat";
import { EmptyState, QueryState } from "@/components/states";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/lib/api";
import { formatNumber, timeAgo } from "@/lib/format";

export default function DashboardPage() {
  const query = useQuery({ queryKey: ["dashboard"], queryFn: () => api.get<DashboardStats>("/dashboard"), refetchInterval: 15000 });

  return (
    <>
      <PageHeader
        eyebrow="Overview"
        title="Dashboard"
        description="Where your pipeline stands, from discovered businesses to qualified leads."
        actions={
          <>
            <Button variant="outline" asChild>
              <Link href="/businesses?new=1"><Plus /> Add business</Link>
            </Button>
            <Button asChild>
              <Link href="/discover"><Compass /> Discover businesses</Link>
            </Button>
          </>
        }
      />
      <QueryState query={query} loading={<DashboardSkeleton />}>
        {(d) => (d.totals.businesses === 0 ? <Welcome /> : <DashboardBody d={d} />)}
      </QueryState>
    </>
  );
}

function DashboardSkeleton() {
  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">{Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-32 rounded-xl" />)}</div>
      <div className="grid gap-4 lg:grid-cols-2"><Skeleton className="h-80 rounded-xl" /><Skeleton className="h-80 rounded-xl" /></div>
    </div>
  );
}

function Welcome() {
  return (
    <EmptyState
      icon={Building2}
      title="No businesses yet"
      description="Start by discovering businesses with Hunter or Google Maps, importing a CSV, or adding one by hand. Then analyse their websites to find qualified leads."
      action={
        <>
          <Button asChild><Link href="/discover"><Compass /> Discover businesses</Link></Button>
          <Button variant="outline" asChild><Link href="/businesses?import=1">Import CSV</Link></Button>
          <Button variant="outline" asChild><Link href="/businesses?new=1"><Plus /> Add manually</Link></Button>
        </>
      }
    />
  );
}

function DashboardBody({ d }: { d: DashboardStats }) {
  const qualified = d.leads.HIGH + d.leads.MEDIUM + d.leads.LOW;
  const pipelineTotal = d.statusBreakdown.reduce((n, s) => n + s.count, 0);
  const services = d.opportunitiesByService.map((s) => ({ label: SERVICE_LABELS[s.service], value: s.count }));
  const categories = d.issuesByCategory.map((c) => ({ label: ISSUE_CATEGORY_LABELS[c.category], value: c.count }));
  const hasAnalyses = d.analysesPerDay.some((x) => x.completed + x.failed > 0);

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Businesses" value={d.totals.businesses} href="/businesses" icon={<Building2 />} hint={`${formatNumber(d.totals.withWebsite)} with a website · ${formatNumber(d.totals.withoutWebsite)} without`} />
        <Stat label="Analysed" value={d.totals.analysed} href="/analyses" icon={<ScanSearch />} hint={`${formatNumber(d.totals.pendingAnalyses)} queued or running · ${formatNumber(d.totals.failedAnalyses)} failed`} />
        <Stat label="Qualified leads" value={qualified} href="/leads" icon={<Target />} accent hint="Score 40 or more" />
        <Stat label="Opportunities" value={d.totals.opportunities} href="/opportunities" icon={<Lightbulb />} hint="Evidence-backed service fits" />
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {LEAD_PRIORITIES.map((p) => (
          <Link key={p} href={`/leads?priority=${p}${p === "NOT_QUALIFIED" ? "&qualifiedOnly=false" : ""}`} className="flex items-center justify-between rounded-2xl bg-card px-5 py-4 hover:bg-secondary">
            <span className="text-sm text-brand-text-2">{LEAD_PRIORITY_LABELS[p]}</span>
            <span className="font-mono text-xl tabular-nums">{formatNumber(d.leads[p])}</span>
          </Link>
        ))}
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <ChartCard
          title="Analyses per day"
          description="Last 14 days"
          empty={!hasAnalyses}
          table={{ columns: ["Date", "Completed", "Failed"], rows: d.analysesPerDay.map((x) => [x.date, x.completed, x.failed]) }}
        >
          <AnalysesPerDayChart data={d.analysesPerDay} />
        </ChartCard>
        <ChartCard
          title="Opportunities by service"
          description="From each business's latest analysis"
          empty={services.length === 0}
          table={{ columns: ["Service", "Opportunities"], rows: services.map((s) => [s.label, s.value]) }}
        >
          <HBarChart data={services} valueLabel="Opportunities" />
        </ChartCard>
        <ChartCard
          title="Problems found by category"
          description="Evidence-backed issues across latest analyses"
          empty={categories.length === 0}
          table={{ columns: ["Category", "Issues"], rows: categories.map((s) => [s.label, s.value]) }}
        >
          <HBarChart data={categories} valueLabel="Issues" />
        </ChartCard>
        <Card>
          <CardHeader>
            <CardTitle className="text-lg font-medium">Pipeline by status</CardTitle>
            <CardDescription className="text-xs">Where each business is. Pick a status to see them.</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-1 flex-col">
            <ul className="space-y-1">
              {d.statusBreakdown.map((s) => {
                const share = pipelineTotal ? s.count / pipelineTotal : 0;
                return (
                  <li key={s.status}>
                    <Link href={`/businesses?status=${s.status}`} className="group block rounded-lg px-2 py-2 hover:bg-muted/50">
                      <span className="flex items-center justify-between text-sm">
                        <span className="text-brand-text-2 group-hover:text-primary">{BUSINESS_STATUS_LABELS[s.status]}</span>
                        <span className="font-mono tabular-nums">
                          {formatNumber(s.count)} <span className="text-xs text-muted-foreground">{Math.round(share * 100)}%</span>
                        </span>
                      </span>
                      <span className="mt-1.5 block h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden>
                        <span className="block h-full rounded-full" style={{ width: `${Math.max(share * 100, s.count ? 2 : 0)}%`, background: CHART.series }} />
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
            <p className="mt-auto flex items-center justify-between border-t border-border px-2 pt-3 text-sm">
              <span className="text-muted-foreground">Total</span>
              <Link href="/businesses" className="font-mono tabular-nums hover:text-primary">{formatNumber(pipelineTotal)}</Link>
            </p>
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-lg font-medium"><Activity className="size-4 text-muted-foreground" /> Recent activity</CardTitle>
          </CardHeader>
          <CardContent>
            {d.recentActivity.length === 0 ? (
              <p className="text-sm text-muted-foreground">Nothing yet.</p>
            ) : (
              <ul className="space-y-3">
                {d.recentActivity.map((a) => (
                  <li key={a.id} className="flex items-start justify-between gap-4 text-sm">
                    {a.businessId ? (
                      <Link href={`/businesses/${a.businessId}`} className="text-brand-text-2 hover:text-primary">{a.message}</Link>
                    ) : (
                      <span className="text-brand-text-2">{a.message}</span>
                    )}
                    <span className="shrink-0 text-xs text-muted-foreground">{timeAgo(a.createdAt)}</span>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-lg font-medium"><Globe className="size-4 text-muted-foreground" /> API usage (all time)</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            {d.apiUsage.length === 0 && <p className="text-muted-foreground">No paid API calls recorded yet.</p>}
            {d.apiUsage.map((u) => (
              <div key={u.provider} className="rounded-lg border border-border p-3">
                <div className="flex justify-between font-medium">
                  <span>{u.provider === "ANTHROPIC" ? "Claude" : u.provider === "GOOGLE_PLACES" ? "Google Maps" : "Hunter"}</span>
                  <span className="font-mono tabular-nums">{formatNumber(u.calls)} calls</span>
                </div>
                {u.provider === "ANTHROPIC" && (
                  <div className="mt-1 text-xs text-muted-foreground">
                    {formatNumber(u.inputTokens)} input · {formatNumber(u.outputTokens)} output tokens
                  </div>
                )}
              </div>
            ))}
            {d.totals.failedAnalyses > 0 && (
              <Link href="/jobs?status=FAILED" className="flex items-center gap-2 text-xs text-warn hover:underline">
                <AlertTriangle className="size-3.5" /> {d.totals.failedAnalyses} failed analyses to review
              </Link>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
