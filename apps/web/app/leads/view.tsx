"use client";

import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import {
  BUSINESS_STATUS_LABELS,
  LEAD_PRIORITIES,
  LEAD_PRIORITY_LABELS,
  type LeadRow,
  MANUAL_BUSINESS_STATUSES,
  type Paginated,
  SERVICE_LABELS,
} from "@leadlens/shared";
import { Download, FileText, Mail, Target } from "lucide-react";
import Link from "next/link";
import { toast } from "sonner";
import { LeadPriorityBadge, ScoreBar } from "@/components/badges";
import { FilterSelect } from "@/components/filter-select";
import { StatusSelect } from "@/components/status-select";
import { PageHeader } from "@/components/page-header";
import { Pagination } from "@/components/pagination";
import { SearchInput } from "@/components/search-input";
import { EmptyState, ErrorState, LoadingRows } from "@/components/states";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useUrlState } from "@/hooks/use-url-state";
import { api, downloadUrl, errorMessage } from "@/lib/api";
import { formatDate } from "@/lib/format";

type Facets = { industries: string[]; countries: string[]; cities: string[] };

export function LeadsView() {
  const { get, set } = useUrlState();
  const qc = useQueryClient();
  const filters = {
    q: get("q"),
    priority: get("priority"),
    status: get("status"),
    industry: get("industry"),
    country: get("country"),
    minScore: get("minScore"),
    qualifiedOnly: get("qualifiedOnly") || "true",
  };
  const page = Number(get("page") || 1);
  const params = { ...filters, page, pageSize: 25 };
  const list = useQuery({
    queryKey: ["leads", params],
    queryFn: () => api.get<Paginated<LeadRow>>("/leads", params),
    placeholderData: keepPreviousData,
  });
  const facets = useQuery({
    queryKey: ["businesses", "facets"],
    queryFn: () => api.get<Facets>("/businesses/facets"),
  });

  const status = useMutation({
    // Saved one after another so quick changes land in the order they were made.
    scope: { id: "lead-status" },
    mutationKey: ["lead-status"],
    mutationFn: ({ id, status }: { id: string; status: string }) =>
      api.patch(`/businesses/${id}`, { status }),
    onSuccess: () => toast.success("Status updated"),
    onError: (e) => toast.error(errorMessage(e)),
    onSettled: () => {
      // Refetch once the last queued change is saved, not after each one.
      if (qc.isMutating({ mutationKey: ["lead-status"] }) <= 1) {
        for (const k of ["leads", "businesses", "business", "dashboard"])
          qc.invalidateQueries({ queryKey: [k] });
      }
    },
  });

  return (
    <>
      <PageHeader
        eyebrow="Pipeline"
        title="Qualified Leads"
        description="Businesses scoring 40 or more, best first. Scores are calculated by LeadLens from the evidence, not by the AI."
        actions={
          <Button variant="outline" asChild>
            <a href={downloadUrl("/leads/export.csv", filters)} download>
              <Download /> Export CSV
            </a>
          </Button>
        }
      />
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <SearchInput
          value={filters.q}
          onChange={(q) => set({ q })}
          placeholder="Search leads…"
        />
        <FilterSelect
          label="Priority"
          value={filters.priority}
          onChange={(priority) =>
            set({
              priority,
              qualifiedOnly: priority === "NOT_QUALIFIED" ? "false" : null,
            })
          }
          options={LEAD_PRIORITIES.map((p) => ({
            value: p,
            label: LEAD_PRIORITY_LABELS[p],
          }))}
        />
        <FilterSelect
          label="Status"
          value={filters.status}
          onChange={(status) => set({ status })}
          options={MANUAL_BUSINESS_STATUSES.map((s) => ({
            value: s,
            label: BUSINESS_STATUS_LABELS[s],
          }))}
        />
        <FilterSelect
          label="Min score"
          value={filters.minScore}
          onChange={(minScore) => set({ minScore })}
          className="w-36"
          options={["40", "50", "60", "70", "80", "90"].map((v) => ({
            value: v,
            label: `${v}+`,
          }))}
        />
        {facets.data && facets.data.industries.length > 0 && (
          <FilterSelect
            label="Industry"
            value={filters.industry}
            onChange={(industry) => set({ industry })}
            options={facets.data.industries.map((i) => ({
              value: i,
              label: i,
            }))}
          />
        )}
        {facets.data && facets.data.countries.length > 0 && (
          <FilterSelect
            label="Country"
            value={filters.country}
            onChange={(country) => set({ country })}
            className="w-36"
            options={facets.data.countries.map((c) => ({ value: c, label: c }))}
          />
        )}
      </div>

      {list.isPending ? (
        <LoadingRows rows={8} />
      ) : list.isError ? (
        <ErrorState error={list.error} onRetry={() => list.refetch()} />
      ) : list.data.items.length === 0 ? (
        filters.q ||
        filters.priority ||
        filters.status ||
        filters.industry ||
        filters.country ||
        filters.minScore ? (
          <EmptyState
            title="No leads match these filters"
            action={
              <Button
                variant="outline"
                onClick={() =>
                  set({
                    q: null,
                    priority: null,
                    status: null,
                    industry: null,
                    country: null,
                    minScore: null,
                    qualifiedOnly: null,
                  })
                }
              >
                Clear filters
              </Button>
            }
          />
        ) : (
          <EmptyState
            icon={Target}
            title="No qualified leads yet"
            description="Leads appear here after their websites are analysed and they score 40 or more."
            action={
              <Button asChild>
                <Link href="/analyses">Analyse websites</Link>
              </Button>
            }
          />
        )
      ) : (
        <>
          <div className="overflow-hidden rounded-[22px] bg-card">
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead className="pl-4">Business</TableHead>
                  <TableHead>Score</TableHead>
                  <TableHead className="hidden md:table-cell">
                    Priority
                  </TableHead>
                  <TableHead className="hidden xl:table-cell">
                    Main problem
                  </TableHead>
                  <TableHead className="hidden 2xl:table-cell">
                    Recommended service
                  </TableHead>
                  <TableHead className="hidden min-[1400px]:table-cell">
                    Contact
                  </TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="pr-4 text-right">Open</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody
                className={list.isPlaceholderData ? "opacity-60" : undefined}
              >
                {list.data.items.map((l) => (
                  <TableRow key={l.id}>
                    <TableCell className="max-w-56 pl-4">
                      <Link
                        href={`/businesses/${l.id}`}
                        className="block truncate font-semibold hover:text-primary"
                      >
                        {l.name}
                      </Link>
                      <span className="block truncate text-xs text-muted-foreground">
                        {[l.industry, l.city].filter(Boolean).join(" · ") ||
                          l.domain ||
                          "—"}{" "}
                        · {formatDate(l.analysisDate)}
                      </span>
                    </TableCell>
                    <TableCell>
                      <ScoreBar score={l.leadScore} />
                    </TableCell>
                    <TableCell className="hidden md:table-cell">
                      <LeadPriorityBadge priority={l.leadPriority} />
                    </TableCell>
                    <TableCell className="hidden max-w-60 xl:table-cell">
                      <span className="line-clamp-2 text-sm text-brand-text-2">
                        {l.mainProblem ?? "—"}
                      </span>
                    </TableCell>
                    <TableCell className="hidden text-brand-text-2 2xl:table-cell">
                      {l.recommendedService
                        ? SERVICE_LABELS[l.recommendedService]
                        : "—"}
                    </TableCell>
                    <TableCell className="hidden max-w-44 min-[1400px]:table-cell">
                      <span className="block truncate text-xs text-brand-text-2">
                        {l.email ?? "—"}
                      </span>
                      <span className="block truncate text-xs text-muted-foreground">
                        {l.phone ?? ""}
                      </span>
                    </TableCell>
                    <TableCell>
                      <StatusSelect
                        label={`Status of ${l.name}`}
                        value={l.status}
                        onChange={(s) =>
                          status.mutateAsync({ id: l.id, status: s })
                        }
                        className="h-8 w-36 text-xs"
                      />
                    </TableCell>
                    <TableCell className="pr-4">
                      <div className="flex justify-end gap-1">
                        {l.latestAnalysisId && (
                          <Button
                            size="icon-sm"
                            variant="ghost"
                            asChild
                            title="Report"
                          >
                            <Link
                              href={`/reports/${l.latestAnalysisId}`}
                              aria-label={`Report for ${l.name}`}
                            >
                              <FileText />
                            </Link>
                          </Button>
                        )}
                        <Button
                          size="icon-sm"
                          variant="ghost"
                          asChild
                          title="Outreach"
                        >
                          <Link
                            href={`/businesses/${l.id}`}
                            aria-label={`Business page for ${l.name}`}
                          >
                            <Mail />
                          </Link>
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <Pagination
            page={page}
            pageCount={list.data.pageCount}
            total={list.data.total}
            onPage={(p) => set({ page: p }, { resetPage: false })}
            label="leads"
          />
        </>
      )}
    </>
  );
}
