"use client";

import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  BUSINESS_STATUS_LABELS,
  BUSINESS_STATUSES,
  type BusinessSummary,
  LEAD_PRIORITIES,
  LEAD_PRIORITY_LABELS,
  MANUAL_BUSINESS_STATUSES,
  type Paginated,
} from "@leadlens/shared";
import { ArrowDown, ArrowUp, Building2, ChevronDown, Download, FileUp, Plus, ScanSearch, Trash2, X } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { LeadPriorityBadge, ScoreBar, StatusBadge } from "@/components/badges";
import { BusinessFormDialog } from "@/components/business-form";
import { Confirm } from "@/components/confirm";
import { FilterSelect } from "@/components/filter-select";
import { ImportCsvDialog } from "@/components/import-csv";
import { PageHeader } from "@/components/page-header";
import { Pagination } from "@/components/pagination";
import { SearchInput } from "@/components/search-input";
import { EmptyState, ErrorState, LoadingRows } from "@/components/states";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { ContactLinks, GoogleRating } from "@/components/contact-links";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useStartAnalysis } from "@/hooks/use-analyse";
import { useUrlState } from "@/hooks/use-url-state";
import { api, downloadUrl, errorMessage } from "@/lib/api";
import { formatDate } from "@/lib/format";

type Facets = { industries: string[]; countries: string[]; cities: string[] };

export function BusinessesView() {
  const { get, set } = useUrlState();
  const [picked, setSelected] = useState<Set<string>>(new Set());
  const [creating, setCreating] = useState(false);
  const [importing, setImporting] = useState(false);
  const qc = useQueryClient();
  const analyse = useStartAnalysis();

  // Deep links from the dashboard (/businesses?new=1 and ?import=1) open the dialogs; closing clears the param.
  const createOpen = creating || Boolean(get("new"));
  const importOpen = importing || Boolean(get("import"));
  const closeDeepLink = (key: "new" | "import", setter: (o: boolean) => void) => (o: boolean) => {
    setter(o);
    if (!o && get(key)) set({ [key]: null }, { resetPage: false });
  };

  const filters = {
    q: get("q"),
    status: get("status"),
    priority: get("priority"),
    industry: get("industry"),
    country: get("country"),
    hasWebsite: get("hasWebsite"),
    contact: get("contact"),
    sort: get("sort") || "createdAt",
    order: get("order") || "desc",
  };
  const page = Number(get("page") || 1);
  const queryParams = { ...filters, page, pageSize: 25 };

  const list = useQuery({
    queryKey: ["businesses", queryParams],
    queryFn: () => api.get<Paginated<BusinessSummary>>("/businesses", queryParams),
    placeholderData: keepPreviousData,
    refetchInterval: (q) => (q.state.data?.items.some((b) => b.status === "ANALYSING" || b.status === "PENDING_ANALYSIS") ? 4000 : false),
  });
  const facets = useQuery({ queryKey: ["businesses", "facets"], queryFn: () => api.get<Facets>("/businesses/facets") });

  // Only selections still on screen count.
  const ids = useMemo(() => new Set(list.data?.items.map((b) => b.id) ?? []), [list.data]);
  const selected = useMemo(() => new Set([...picked].filter((id) => ids.has(id))), [picked, ids]);

  const invalidate = () => {
    for (const k of ["businesses", "dashboard", "leads"]) qc.invalidateQueries({ queryKey: [k] });
  };
  const bulkStatus = useMutation({
    mutationFn: (status: string) => api.post<{ updated: number }>("/businesses/bulk/status", { ids: [...selected], status }),
    onSuccess: (r) => {
      toast.success(`Updated ${r.updated} business${r.updated === 1 ? "" : "es"}`);
      invalidate();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const bulkDelete = useMutation({
    mutationFn: () => api.post<{ deleted: number }>("/businesses/bulk/delete", { ids: [...selected] }),
    onSuccess: (r) => {
      toast.success(`Deleted ${r.deleted} business${r.deleted === 1 ? "" : "es"}`);
      setSelected(new Set());
      invalidate();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const items = list.data?.items ?? [];
  const allChecked = items.length > 0 && items.every((b) => selected.has(b.id));
  const anyFilter = Object.entries(filters).some(([k, v]) => v && k !== "sort" && k !== "order");

  function toggleSort(field: string) {
    if (filters.sort === field) set({ order: filters.order === "asc" ? "desc" : "asc" });
    else set({ sort: field, order: field === "name" ? "asc" : "desc" });
  }
  const sortProps = { sort: filters.sort, order: filters.order, onSort: toggleSort };

  return (
    <>
      <PageHeader
        eyebrow="Businesses"
        title="All Businesses"
        description="Every business you've discovered, imported or added. Select some to analyse their websites."
        actions={
          <>
            <Button variant="outline" asChild>
              <a href={downloadUrl("/businesses/export.csv", filters)} download>
                <Download /> Export CSV
              </a>
            </Button>
            <Button variant="outline" onClick={() => setImporting(true)}>
              <FileUp /> Import CSV
            </Button>
            <Button onClick={() => setCreating(true)}>
              <Plus /> Add business
            </Button>
          </>
        }
      />

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <SearchInput value={filters.q} onChange={(q) => set({ q })} placeholder="Search name, domain, email, phone…" />
        <FilterSelect label="Status" value={filters.status} onChange={(status) => set({ status })} options={BUSINESS_STATUSES.map((s) => ({ value: s, label: BUSINESS_STATUS_LABELS[s] }))} />
        <FilterSelect label="Lead priority" value={filters.priority} onChange={(priority) => set({ priority })} options={LEAD_PRIORITIES.map((p) => ({ value: p, label: LEAD_PRIORITY_LABELS[p] }))} />
        <FilterSelect label="Website" value={filters.hasWebsite} onChange={(hasWebsite) => set({ hasWebsite })} className="w-36" options={[{ value: "yes", label: "Has website" }, { value: "no", label: "No website" }]} />
        <FilterSelect label="Contact" value={filters.contact} onChange={(contact) => set({ contact })} className="w-40" options={[{ value: "phone", label: "Has phone" }, { value: "email", label: "Has email" }, { value: "none", label: "No contact details" }]} />
        {facets.data && facets.data.industries.length > 0 && (
          <FilterSelect label="Industry" value={filters.industry} onChange={(industry) => set({ industry })} options={facets.data.industries.map((i) => ({ value: i, label: i }))} />
        )}
        {facets.data && facets.data.countries.length > 0 && (
          <FilterSelect label="Country" value={filters.country} onChange={(country) => set({ country })} className="w-36" options={facets.data.countries.map((c) => ({ value: c, label: c }))} />
        )}
        {anyFilter && (
          <Button variant="ghost" size="sm" onClick={() => set({ q: null, status: null, priority: null, industry: null, country: null, hasWebsite: null, contact: null })}>
            <X /> Clear filters
          </Button>
        )}
      </div>

      {selected.size > 0 && (
        <div className="sticky top-14 z-20 mb-3 flex flex-wrap items-center gap-2 rounded-xl border border-primary/40 bg-card px-4 py-2.5 lg:top-2">
          <span className="mr-2 text-sm font-medium">{selected.size} selected</span>
          <Button size="sm" onClick={() => analyse.mutate([...selected])} disabled={analyse.isPending}>
            <ScanSearch /> Analyse websites
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button size="sm" variant="outline">
                Set status <ChevronDown />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent>
              <DropdownMenuLabel>Change status to</DropdownMenuLabel>
              <DropdownMenuSeparator />
              {MANUAL_BUSINESS_STATUSES.map((s) => (
                <DropdownMenuItem key={s} onSelect={() => bulkStatus.mutate(s)}>
                  {BUSINESS_STATUS_LABELS[s]}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
          <Confirm
            trigger={
              <Button size="sm" variant="destructive">
                <Trash2 /> Delete
              </Button>
            }
            title={`Delete ${selected.size} business${selected.size === 1 ? "" : "es"}?`}
            description="This removes them with their analyses, screenshots, notes and drafts. It can't be undone."
            confirmLabel="Delete"
            destructive
            onConfirm={() => bulkDelete.mutate()}
          />
          <Button size="sm" variant="ghost" className="ml-auto" onClick={() => setSelected(new Set())}>
            Clear selection
          </Button>
        </div>
      )}

      {list.isPending ? (
        <LoadingRows rows={8} />
      ) : list.isError ? (
        <ErrorState error={list.error} onRetry={() => list.refetch()} />
      ) : items.length === 0 ? (
        anyFilter ? (
          <EmptyState title="No businesses match these filters" description={filters.status === "ARCHIVED" ? undefined : "Archived businesses are hidden unless you filter by the Archived status."} action={<Button variant="outline" onClick={() => set({ q: null, status: null, priority: null, industry: null, country: null, hasWebsite: null, contact: null })}>Clear filters</Button>} />
        ) : (
          <EmptyState
            icon={Building2}
            title="No businesses yet"
            description="Discover businesses with Hunter, import a CSV, or add one by hand."
            action={
              <>
                <Button asChild><Link href="/discover">Discover businesses</Link></Button>
                <Button variant="outline" onClick={() => setImporting(true)}>Import CSV</Button>
                <Button variant="outline" onClick={() => setCreating(true)}>Add manually</Button>
              </>
            }
          />
        )
      ) : (
        <>
          <div className="overflow-hidden rounded-[22px] bg-card">
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead className="w-10 pl-4">
                    <Checkbox
                      checked={allChecked}
                      onCheckedChange={(c) => setSelected(c ? new Set(items.map((b) => b.id)) : new Set())}
                      aria-label="Select all on this page"
                    />
                  </TableHead>
                  <SortHead {...sortProps} field="name">Business</SortHead>
                  <TableHead className="hidden xl:table-cell">Industry</TableHead>
                  <TableHead className="hidden min-[1400px]:table-cell">Location</TableHead>
                  <TableHead className="hidden lg:table-cell">Contact</TableHead>
                  <TableHead className="hidden min-[1400px]:table-cell">Google rating</TableHead>
                  <SortHead {...sortProps} field="status">Status</SortHead>
                  <SortHead {...sortProps} field="leadScore">Score</SortHead>
                  <TableHead className="hidden 2xl:table-cell">Priority</TableHead>
                  <SortHead {...sortProps} field="lastAnalysedAt" className="hidden xl:table-cell">Analysed</SortHead>
                </TableRow>
              </TableHeader>
              <TableBody className={list.isPlaceholderData ? "opacity-60" : undefined}>
                {items.map((b) => (
                  <TableRow key={b.id} data-state={selected.has(b.id) ? "selected" : undefined}>
                    <TableCell className="pl-4">
                      <Checkbox
                        checked={selected.has(b.id)}
                        onCheckedChange={(c) =>
                          setSelected((s) => {
                            const n = new Set(s);
                            if (c) n.add(b.id);
                            else n.delete(b.id);
                            return n;
                          })
                        }
                        aria-label={`Select ${b.name}`}
                      />
                    </TableCell>
                    <TableCell className="max-w-40 sm:max-w-72">
                      <Link href={`/businesses/${b.id}`} className="block truncate font-semibold hover:text-primary">
                        {b.name}
                      </Link>
                      <span className="block truncate text-xs text-muted-foreground">{b.domain ?? "No website"}</span>
                    </TableCell>
                    <TableCell className="hidden max-w-36 truncate text-brand-text-2 xl:table-cell">{b.industry ?? "—"}</TableCell>
                    <TableCell className="hidden text-brand-text-2 min-[1400px]:table-cell">{[b.city, b.country].filter(Boolean).join(", ") || "—"}</TableCell>
                    <TableCell className="hidden lg:table-cell">
                      <ContactLinks name={b.name} phone={b.phone} email={b.email} sourceUrl={b.sourceUrl} socialProfiles={b.socialProfiles} />
                    </TableCell>
                    <TableCell className="hidden min-[1400px]:table-cell">
                      <GoogleRating rating={b.googleRating} reviewCount={b.googleReviewCount} mapsUrl={b.sourceUrl} />
                    </TableCell>
                    <TableCell><StatusBadge status={b.status} /></TableCell>
                    <TableCell><ScoreBar score={b.leadScore} /></TableCell>
                    <TableCell className="hidden 2xl:table-cell"><LeadPriorityBadge priority={b.leadPriority} /></TableCell>
                    <TableCell className="hidden text-muted-foreground xl:table-cell">{formatDate(b.lastAnalysedAt)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <Pagination page={page} pageCount={list.data.pageCount} total={list.data.total} onPage={(p) => set({ page: p }, { resetPage: false })} label="businesses" />
        </>
      )}

      <BusinessFormDialog open={createOpen} onOpenChange={closeDeepLink("new", setCreating)} />
      <ImportCsvDialog open={importOpen} onOpenChange={closeDeepLink("import", setImporting)} />
    </>
  );
}

function SortHead({ field, sort, order, onSort, children, className }: { field: string; sort: string; order: string; onSort: (field: string) => void; children: React.ReactNode; className?: string }) {
  return (
    <TableHead className={className}>
      <button type="button" onClick={() => onSort(field)} className="inline-flex items-center gap-1 hover:text-foreground">
        {children}
        {sort === field && (order === "asc" ? <ArrowUp className="size-3" /> : <ArrowDown className="size-3" />)}
      </button>
    </TableHead>
  );
}
