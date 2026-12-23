"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { type AnalysisSummary, type BusinessSummary, type Paginated } from "@leadlens/shared";
import { FileText, ScanSearch } from "lucide-react";
import Link from "next/link";
import { Pill, ScoreBar } from "@/components/badges";
import { Confirm } from "@/components/confirm";
import { FilterSelect } from "@/components/filter-select";
import { PageHeader } from "@/components/page-header";
import { Pagination } from "@/components/pagination";
import { EmptyState, ErrorState, LoadingRows, Spinner } from "@/components/states";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useStartAnalysis } from "@/hooks/use-analyse";
import { useUrlState } from "@/hooks/use-url-state";
import { api } from "@/lib/api";
import { formatDateTime, humanize } from "@/lib/format";

type Row = AnalysisSummary & { business: { id: string; name: string; domain: string | null } };

const STATUS_TONE = { PENDING: "neutral", CRAWLING: "info", ANALYSING: "info", COMPLETED: "good", FAILED: "bad", CANCELLED: "neutral" } as const;
const AI_LABEL = { NOT_RUN: "Not run", SKIPPED: "Skipped", COMPLETED: "Claude", FAILED: "Failed" } as const;

export function AnalysesView() {
  const { get, set } = useUrlState();
  const status = get("status");
  const page = Number(get("page") || 1);
  const list = useQuery({
    queryKey: ["analyses", { status, page }],
    queryFn: () => api.get<Paginated<Row>>("/analyses", { status, page, pageSize: 25 }),
    placeholderData: keepPreviousData,
    refetchInterval: (q) => (q.state.data?.items.some((a) => a.status === "PENDING" || a.status === "CRAWLING" || a.status === "ANALYSING") ? 3000 : false),
  });
  const waiting = useQuery({
    queryKey: ["businesses", "not-analysed"],
    queryFn: () => api.get<Paginated<BusinessSummary>>("/businesses", { status: ["NEW", "DISCOVERED"], pageSize: 200 }),
  });
  const analyse = useStartAnalysis();
  const waitingIds = waiting.data?.items.map((b) => b.id) ?? [];

  return (
    <>
      <PageHeader
        eyebrow="Inspector"
        title="Website Analysis"
        description="Each analysis crawls the site in a sandboxed browser, captures screenshots, runs automated checks and (if configured) asks Claude for an evidence-based review."
        actions={
          <Confirm
            title={`Analyse ${waitingIds.length} business${waitingIds.length === 1 ? "" : "es"}?`}
            description="Each one is crawled in a sandboxed browser and, if Claude is configured, reviewed by Claude, which uses API credit. You can pause or cancel jobs in the Job Queue."
            confirmLabel="Queue analyses"
            onConfirm={() => analyse.mutate(waitingIds)}
            trigger={
              <Button disabled={!waitingIds.length || analyse.isPending}>
                {analyse.isPending ? <Spinner /> : <ScanSearch />}
                {waiting.data && waiting.data.total > 0 ? `Analyse ${waitingIds.length} new business${waitingIds.length === 1 ? "" : "es"}` : "No new businesses to analyse"}
              </Button>
            }
          />
        }
      />
      <div className="mb-4 flex gap-2">
        <FilterSelect
          label="Status"
          value={status}
          onChange={(v) => set({ status: v })}
          options={["PENDING", "CRAWLING", "ANALYSING", "COMPLETED", "FAILED", "CANCELLED"].map((s) => ({ value: s, label: humanize(s) }))}
        />
      </div>
      {list.isPending ? (
        <LoadingRows rows={8} />
      ) : list.isError ? (
        <ErrorState error={list.error} onRetry={() => list.refetch()} />
      ) : list.data.items.length === 0 ? (
        <EmptyState
          icon={ScanSearch}
          title={status ? "No analyses with this status" : "No analyses yet"}
          description="Pick businesses on the All Businesses page and choose “Analyse websites”, or use the button above."
          action={<Button variant="outline" asChild><Link href="/businesses">Go to businesses</Link></Button>}
        />
      ) : (
        <>
          <div className="overflow-hidden rounded-[22px] bg-card">
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead className="pl-4">Business</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="hidden md:table-cell">AI</TableHead>
                  <TableHead className="hidden md:table-cell text-right">Pages</TableHead>
                  <TableHead className="hidden lg:table-cell text-right">Problems</TableHead>
                  <TableHead className="hidden lg:table-cell text-right">Opportunities</TableHead>
                  <TableHead>Score</TableHead>
                  <TableHead className="hidden xl:table-cell">Finished</TableHead>
                  <TableHead className="pr-4 text-right">Report</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {list.data.items.map((a) => (
                  <TableRow key={a.id}>
                    <TableCell className="max-w-64 pl-4">
                      <Link href={`/businesses/${a.business.id}`} className="block truncate font-semibold hover:text-primary">{a.business.name}</Link>
                      <span className="block truncate text-xs text-muted-foreground">{a.business.domain ?? "No website"}</span>
                    </TableCell>
                    <TableCell>
                      <Pill tone={STATUS_TONE[a.status]} title={a.error ?? undefined}>{humanize(a.status)}</Pill>
                    </TableCell>
                    <TableCell className="hidden md:table-cell text-brand-text-2" title={a.aiError ?? undefined}>
                      {AI_LABEL[a.aiStatus]}
                    </TableCell>
                    <TableCell className="hidden md:table-cell text-right tabular-nums">{a.pagesCrawled}</TableCell>
                    <TableCell className="hidden lg:table-cell text-right tabular-nums">{a.issueCount}</TableCell>
                    <TableCell className="hidden lg:table-cell text-right tabular-nums">{a.opportunityCount}</TableCell>
                    <TableCell><ScoreBar score={a.score} /></TableCell>
                    <TableCell className="hidden xl:table-cell text-muted-foreground">{formatDateTime(a.completedAt)}</TableCell>
                    <TableCell className="pr-4 text-right">
                      {a.status === "COMPLETED" ? (
                        <Button size="sm" variant="outline" asChild>
                          <Link href={`/reports/${a.id}`}><FileText /> View</Link>
                        </Button>
                      ) : (
                        <span className="text-xs text-muted-foreground">—</span>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <Pagination page={page} pageCount={list.data.pageCount} total={list.data.total} onPage={(p) => set({ page: p }, { resetPage: false })} label="analyses" />
        </>
      )}
    </>
  );
}
