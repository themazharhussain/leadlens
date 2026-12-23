"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import type { OutreachDraftRecord, Paginated } from "@leadlens/shared";
import { Mail } from "lucide-react";
import Link from "next/link";
import { DraftEditor } from "@/components/outreach-composer";
import { FilterSelect } from "@/components/filter-select";
import { PageHeader } from "@/components/page-header";
import { Pagination } from "@/components/pagination";
import { SearchInput } from "@/components/search-input";
import { EmptyState, ErrorState, LoadingRows } from "@/components/states";
import { Button } from "@/components/ui/button";
import { useUrlState } from "@/hooks/use-url-state";
import { api } from "@/lib/api";

export function OutreachView() {
  const { get, set } = useUrlState();
  const filters = { q: get("q"), status: get("status") };
  const page = Number(get("page") || 1);
  const params = { ...filters, page, pageSize: 10 };
  const list = useQuery({ queryKey: ["outreach", params], queryFn: () => api.get<Paginated<OutreachDraftRecord>>("/outreach", params), placeholderData: keepPreviousData });

  return (
    <>
      <PageHeader
        eyebrow="Outreach"
        title="Outreach Drafts"
        description="Emails written by Claude from each business's real findings. Edit, copy and send them yourself — LeadLens never sends anything."
        actions={<Button variant="outline" asChild><Link href="/leads">Write a new draft from a lead</Link></Button>}
      />
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <SearchInput value={filters.q} onChange={(q) => set({ q })} placeholder="Search by business or subject…" />
        <FilterSelect label="Status" value={filters.status} onChange={(status) => set({ status })} className="w-36" options={[{ value: "DRAFT", label: "Draft" }, { value: "SAVED", label: "Saved" }, { value: "CONTACTED", label: "Contacted" }]} />
      </div>
      {list.isPending ? (
        <LoadingRows rows={4} />
      ) : list.isError ? (
        <ErrorState error={list.error} onRetry={() => list.refetch()} />
      ) : list.data.items.length === 0 ? (
        filters.q || filters.status ? (
          <EmptyState
            title="No drafts match these filters"
            action={<Button variant="outline" onClick={() => set({ q: null, status: null })}>Clear filters</Button>}
          />
        ) : (
        <EmptyState
          icon={Mail}
          title="No drafts yet"
          description="Open a qualified lead and use the Outreach tab to generate a draft from its analysis."
          action={<Button asChild><Link href="/leads">Qualified leads</Link></Button>}
        />
        )
      ) : (
        <>
          <div className="space-y-4">
            {list.data.items.map((d) => (
              <div key={d.id}>
                <DraftEditor draft={d} showBusiness />
                {d.business && (
                  <Link href={`/businesses/${d.businessId}`} className="mt-1.5 inline-block text-xs text-muted-foreground hover:text-primary">Open {d.business.name} →</Link>
                )}
              </div>
            ))}
          </div>
          <Pagination page={page} pageCount={list.data.pageCount} total={list.data.total} onPage={(p) => set({ page: p }, { resetPage: false })} label="drafts" />
        </>
      )}
    </>
  );
}
