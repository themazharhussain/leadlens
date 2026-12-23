"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import {
  type OpportunityRecord,
  type Paginated,
  PRIORITIES,
  SERVICE_LABELS,
  SERVICE_TYPES,
  type ServiceType,
} from "@leadlens/shared";
import { FileText, Lightbulb } from "lucide-react";
import Link from "next/link";
import {
  LeadPriorityBadge,
  PriorityBadge,
  ServiceBadge,
} from "@/components/badges";
import { FilterSelect } from "@/components/filter-select";
import { PageHeader } from "@/components/page-header";
import { Pagination } from "@/components/pagination";
import { SearchInput } from "@/components/search-input";
import { EmptyState, ErrorState, LoadingRows } from "@/components/states";
import { Button } from "@/components/ui/button";
import { useUrlState } from "@/hooks/use-url-state";
import { api } from "@/lib/api";
import { humanize, pct } from "@/lib/format";
import { cn } from "@/lib/utils";

type Result = Paginated<OpportunityRecord> & {
  byService: { service: ServiceType; count: number }[];
};

export function OpportunitiesView() {
  const { get, set } = useUrlState();
  const filters = {
    q: get("q"),
    service: get("service"),
    priority: get("priority"),
  };
  const page = Number(get("page") || 1);
  const params = { ...filters, page, pageSize: 20 };
  const list = useQuery({
    queryKey: ["opportunities", params],
    queryFn: () => api.get<Result>("/opportunities", params),
    placeholderData: keepPreviousData,
  });

  return (
    <>
      <PageHeader
        eyebrow="Opportunities"
        title="Opportunities"
        description="Services each business could use, each one backed by problems found on their website. From each business's latest analysis."
      />
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <SearchInput
          value={filters.q}
          onChange={(q) => set({ q })}
          placeholder="Search by business…"
        />
        <FilterSelect
          label="Service"
          value={filters.service}
          onChange={(service) => set({ service })}
          className="w-56"
          options={SERVICE_TYPES.map((s) => ({
            value: s,
            label: SERVICE_LABELS[s],
          }))}
        />
        <FilterSelect
          label="Priority"
          value={filters.priority}
          onChange={(priority) => set({ priority })}
          className="w-36"
          options={PRIORITIES.map((p) => ({ value: p, label: humanize(p) }))}
        />
      </div>
      {list.data && list.data.byService.length > 0 && (
        <div className="mb-5 flex flex-wrap gap-2">
          {list.data.byService.map((s) => (
            <button
              key={s.service}
              type="button"
              aria-pressed={filters.service === s.service}
              onClick={() => set({ service: filters.service === s.service ? null : s.service })}
              className={cn(
                "rounded-[5px] border border-border px-3 py-1 text-xs text-brand-text-2 hover:border-primary hover:text-primary",
                filters.service === s.service && "border-primary bg-primary/10 text-primary",
              )}
            >
              {SERVICE_LABELS[s.service]}{" "}
              <span className="ml-1 font-mono text-muted-foreground">
                {s.count}
              </span>
            </button>
          ))}
        </div>
      )}
      {list.isPending ? (
        <LoadingRows rows={6} />
      ) : list.isError ? (
        <ErrorState error={list.error} onRetry={() => list.refetch()} />
      ) : list.data.items.length === 0 ? (
        filters.q || filters.service || filters.priority ? (
          <EmptyState
            title="No opportunities match these filters"
            action={
              <Button
                variant="outline"
                onClick={() => set({ q: null, service: null, priority: null })}
              >
                Clear filters
              </Button>
            }
          />
        ) : (
          <EmptyState
            icon={Lightbulb}
            title="No opportunities found"
            description="Opportunities appear after website analyses find evidence-backed problems."
            action={
              <Button variant="outline" asChild>
                <Link href="/analyses">Website analysis</Link>
              </Button>
            }
          />
        )
      ) : (
        <>
          <div className="grid gap-4 lg:grid-cols-2">
            {list.data.items.map((o) => (
              <article
                key={o.id}
                className="flex flex-col rounded-[22px] bg-card p-5"
              >
                <div className="mb-3 flex flex-wrap items-center gap-2">
                  <ServiceBadge service={o.service} />
                  <PriorityBadge priority={o.priority} />
                  <span className="ml-auto text-xs text-muted-foreground">
                    Confidence {pct(o.confidence)}
                  </span>
                </div>
                {o.business && (
                  <Link
                    href={`/businesses/${o.business.id}`}
                    className="mb-1 flex items-center gap-2 font-bold hover:text-primary"
                  >
                    {o.business.name}
                    <LeadPriorityBadge priority={o.business.leadPriority} />
                  </Link>
                )}
                <p className="text-sm text-brand-text-2">{o.problem}</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {o.benefit}
                </p>
                <ul className="mt-3 space-y-1 border-l-2 border-primary/40 pl-3 text-xs text-muted-foreground">
                  {o.evidence.slice(0, 3).map((e, i) => (
                    <li key={i} className="line-clamp-2">
                      <span className="text-foreground">{e.title}:</span>{" "}
                      {e.evidence}
                    </li>
                  ))}
                  {o.evidence.length > 3 && (
                    <li>+{o.evidence.length - 3} more</li>
                  )}
                </ul>
                <div className="mt-auto flex justify-end pt-4">
                  <Button size="sm" variant="outline" asChild>
                    <Link href={`/reports/${o.analysisId}#s9`}>
                      <FileText /> Evidence in report
                    </Link>
                  </Button>
                </div>
              </article>
            ))}
          </div>
          <Pagination
            page={page}
            pageCount={list.data.pageCount}
            total={list.data.total}
            onPage={(p) => set({ page: p }, { resetPage: false })}
            label="opportunities"
          />
        </>
      )}
    </>
  );
}
