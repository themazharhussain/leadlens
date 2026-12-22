"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type DiscoveryProviderInfo, type DiscoveryResult, discoverySearchSchema, type ImportResult } from "@leadlens/shared";
import { AlertTriangle, Compass, FileUp, Info, Plus, Search, Star } from "lucide-react";
import Link from "next/link";
import { type FormEvent, useState } from "react";
import { toast } from "sonner";
import { Pill } from "@/components/badges";
import { BusinessFormDialog } from "@/components/business-form";
import { ImportCsvDialog } from "@/components/import-csv";
import { PageHeader } from "@/components/page-header";
import { EmptyState, ErrorState, LoadingRows, Spinner } from "@/components/states";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api, errorMessage } from "@/lib/api";
import { cn } from "@/lib/utils";

const KEY_VARS: Record<string, string> = { hunter: "HUNTER_API_KEY", "google-places": "GOOGLE_PLACES_API_KEY" };
const SHORT_NAMES: Record<string, string> = { hunter: "Hunter", "google-places": "Google Maps" };

const EMPTY = { country: "", city: "", industry: "", category: "", keywords: "", maxResults: "25" };

export function DiscoverView() {
  const qc = useQueryClient();
  const [form, setForm] = useState(EMPTY);
  const [formError, setFormError] = useState<string | null>(null);
  const [result, setResult] = useState<DiscoveryResult | null>(null);
  const [lastQuery, setLastQuery] = useState<Record<string, unknown> | undefined>();
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [enrich, setEnrich] = useState(false);
  const [noWebsiteOnly, setNoWebsiteOnly] = useState(false);
  const [providerId, setProviderId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [importing, setImporting] = useState(false);
  const [imported, setImported] = useState<(ImportResult & { notes?: string[] }) | null>(null);

  const providers = useQuery({ queryKey: ["discovery", "providers"], queryFn: () => api.get<DiscoveryProviderInfo[]>("/discovery/providers") });
  // Default to the first connected provider, preferring Google Maps.
  const ordered = [...(providers.data ?? [])].sort((a, b) => Number(b.id === "google-places") - Number(a.id === "google-places"));
  const provider = ordered.find((p) => p.id === providerId) ?? ordered.find((p) => p.configured) ?? ordered[0];
  const shortName = provider ? (SHORT_NAMES[provider.id] ?? provider.name) : "";
  const maxResults = provider?.id === "google-places" ? 60 : 100;
  const atLimit = !!provider?.usage && provider.usage.used >= provider.usage.limit;
  const resultProvider = ordered.find((p) => p.id === result?.provider);
  // Hunter's search returns no industry, only companies whose keywords matched these terms.
  const matchedTerms = lastQuery
    ? [lastQuery.industry, lastQuery.category, ...((lastQuery.keywords as string[] | undefined) ?? [])].filter((t) => typeof t === "string" && t.trim()).join(", ")
    : "";

  const search = useMutation({
    mutationFn: (body: Record<string, unknown>) => api.post<DiscoveryResult>("/discovery/search", body),
    onSuccess: (r) => {
      setResult(r);
      setImported(null);
      qc.invalidateQueries({ queryKey: ["discovery", "providers"] });
      // Pre-select everything that isn't already in LeadLens.
      setSelected(new Set(r.candidates.map((c, i) => (c.duplicateOf ? -1 : i)).filter((i) => i >= 0)));
    },
    onError: (e) => {
      toast.error(errorMessage(e));
      qc.invalidateQueries({ queryKey: ["discovery", "providers"] });
    },
  });

  const importMut = useMutation({
    mutationFn: () =>
      api.post<ImportResult & { notes?: string[] }>("/discovery/import", {
        provider: result!.provider,
        query: lastQuery,
        enrich: enrich && !!resultProvider?.supports.enrich,
        businesses: [...selected].map((i) => result!.candidates[i]).map(({ duplicateOf: _dup, ...b }) => b),
      }),
    onSuccess: (r) => {
      setImported(r);
      toast.success(`Added ${r.created} business${r.created === 1 ? "" : "es"}`);
      for (const k of ["businesses", "dashboard"]) qc.invalidateQueries({ queryKey: [k] });
      // Mark the imported rows as now existing.
      setResult((prev) =>
        prev && {
          ...prev,
          candidates: prev.candidates.map((c, i) => (selected.has(i) && !c.duplicateOf ? { ...c, duplicateOf: { id: "", name: c.name } } : c)),
        },
      );
      setSelected(new Set());
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!provider) return;
    const body = {
      provider: provider.id,
      country: form.country,
      city: form.city,
      industry: form.industry,
      category: form.category,
      keywords: form.keywords.split(",").map((k) => k.trim()).filter(Boolean),
      maxResults: Math.min(Number(form.maxResults) || 25, maxResults),
      noWebsiteOnly: provider.supports.noWebsiteOnly && noWebsiteOnly,
    };
    const parsed = discoverySearchSchema.safeParse(body);
    if (!parsed.success) {
      setFormError(parsed.error.issues[0]?.message ?? "Check the filters");
      return;
    }
    setFormError(null);
    setLastQuery(body);
    search.mutate(body);
  }

  const set = (k: keyof typeof EMPTY) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const candidates = result?.candidates ?? [];
  const selectable = candidates.map((c, i) => (c.duplicateOf ? -1 : i)).filter((i) => i >= 0);

  return (
    <>
      <PageHeader
        eyebrow="Discovery"
        title="Discover Businesses"
        description="Find real businesses to assess. LeadLens only shows what a provider actually returns — it never makes businesses up."
        actions={
          <>
            <Button variant="outline" onClick={() => setImporting(true)}><FileUp /> Import CSV</Button>
            <Button variant="outline" onClick={() => setAdding(true)}><Plus /> Add manually</Button>
          </>
        }
      />

      <div className="grid gap-6 xl:grid-cols-[380px_1fr]">
        <div className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center justify-between text-[15px] font-bold">
                Search with {shortName || "…"}
                {provider && <Pill tone={provider.configured ? "good" : "warn"}>{provider.configured ? "Connected" : "Not configured"}</Pill>}
              </CardTitle>
              {ordered.length > 1 && (
                <div role="tablist" aria-label="Search source" className="mt-3 grid grid-cols-2 gap-1 rounded-full border border-border p-1">
                  {ordered.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      role="tab"
                      aria-selected={p.id === provider?.id}
                      onClick={() => {
                        setProviderId(p.id);
                        setFormError(null);
                      }}
                      className={cn(
                        "rounded-full px-3 py-1.5 text-xs font-semibold transition-colors",
                        p.id === provider?.id ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      {SHORT_NAMES[p.id] ?? p.name}
                    </button>
                  ))}
                </div>
              )}
            </CardHeader>
            <CardContent>
              {providers.isPending ? (
                <LoadingRows rows={4} />
              ) : providers.isError ? (
                <ErrorState error={providers.error} onRetry={() => providers.refetch()} className="py-6" />
              ) : provider && !provider.configured ? (
                <div className="space-y-3 text-sm text-brand-text-2">
                  <p>Add your {shortName} API key to search:</p>
                  <pre className="overflow-x-auto rounded-lg border border-border bg-background p-3 font-mono text-xs">{KEY_VARS[provider.id] ?? "API_KEY"}=your-key</pre>
                  <p className="text-xs text-muted-foreground">Put it in the <code>.env</code> file in the project folder, then restart <code>pnpm dev</code>. Until then you can add businesses by hand or from a CSV.</p>
                </div>
              ) : (
                <form onSubmit={submit} className="grid grid-cols-2 gap-3" noValidate>
                  <Field id="d-country" label="Country code" className="col-span-1">
                    <Input id="d-country" value={form.country} onChange={set("country")} placeholder="GB" maxLength={2} className="uppercase" />
                  </Field>
                  <Field id="d-city" label="City">
                    <Input id="d-city" value={form.city} onChange={set("city")} placeholder="Leeds" />
                  </Field>
                  <Field id="d-industry" label="Industry" className="col-span-2">
                    <Input id="d-industry" value={form.industry} onChange={set("industry")} placeholder="Restaurants, dentists, plumbers…" />
                  </Field>
                  <Field id="d-category" label="Category" className="col-span-2">
                    <Input id="d-category" value={form.category} onChange={set("category")} placeholder="e.g. Italian" />
                  </Field>
                  <Field id="d-keywords" label="Keywords (comma separated)" className="col-span-2">
                    <Input id="d-keywords" value={form.keywords} onChange={set("keywords")} placeholder="family run, catering" />
                  </Field>
                  <Field id="d-max" label="Max results">
                    <Input id="d-max" type="number" min={1} max={maxResults} value={form.maxResults} onChange={set("maxResults")} />
                  </Field>
                  {provider?.supports.noWebsiteOnly && (
                    <label className="col-span-2 flex cursor-pointer items-center justify-between gap-3 rounded-lg border border-border px-3 py-2 text-sm">
                      <span>
                        <span className="font-semibold">No website only</span>
                        <span className="block text-xs text-muted-foreground">Hide businesses that have a website of their own.</span>
                      </span>
                      <Switch checked={noWebsiteOnly} onCheckedChange={setNoWebsiteOnly} aria-label="No website only" />
                    </label>
                  )}
                  {provider?.usage && (
                    <div className="col-span-2 space-y-1">
                      <div className="flex justify-between text-xs text-muted-foreground">
                        <span>Searches this month</span>
                        <span className="font-mono">{provider.usage.used} / {provider.usage.limit}</span>
                      </div>
                      <div className="h-1.5 overflow-hidden rounded-full bg-muted" role="progressbar" aria-label="Searches used this month" aria-valuenow={provider.usage.used} aria-valuemin={0} aria-valuemax={provider.usage.limit}>
                        <div className={cn("h-full rounded-full", atLimit ? "bg-bad" : "bg-primary")} style={{ width: `${Math.min(100, (provider.usage.used / Math.max(1, provider.usage.limit)) * 100)}%` }} />
                      </div>
                      <p className="text-[11px] text-muted-foreground">Each page of up to 20 results is one search. {atLimit ? "Limit reached for this month." : "LeadLens stops at this limit so you aren't charged."}</p>
                    </div>
                  )}
                  <div className="col-span-2">
                    {formError && <p className="mb-2 text-xs text-bad">{formError}</p>}
                    <Button type="submit" className="w-full" disabled={search.isPending || !provider || atLimit}>
                      {search.isPending ? <Spinner /> : <Search />} Search
                    </Button>
                  </div>
                </form>
              )}
            </CardContent>
          </Card>
          {provider && (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-[15px] font-bold"><Info className="size-4 text-muted-foreground" /> What {shortName} can and can't do</CardTitle>
              </CardHeader>
              <CardContent>
                <ul className="space-y-2 text-xs text-muted-foreground">
                  {provider.limitations.map((l) => <li key={l}>· {l}</li>)}
                </ul>
              </CardContent>
            </Card>
          )}
        </div>

        <div className="min-w-0">
          {search.isPending ? (
            <LoadingRows rows={8} />
          ) : !result ? (
            <EmptyState icon={Compass} title="Search for businesses" description="Results appear here. Pick the ones you want, then add them to LeadLens to analyse their websites." />
          ) : candidates.length === 0 ? (
            <div className="space-y-3">
              <EmptyState
                title="No businesses found"
                description={`${SHORT_NAMES[result.provider] ?? "The provider"} returned nothing for these filters. Try a broader industry, fewer keywords${result.provider === "google-places" ? ", or turn off “No website only”" : ", or only a country"}.`}
              />
              {result.notes.length > 0 && <p className="text-center text-xs text-muted-foreground">{result.notes.join(" · ")}</p>}
            </div>
          ) : (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-3">
                <p className="text-sm text-brand-text-2">
                  Showing {candidates.length} of {result.total.toLocaleString("en-GB")} found
                </p>
                <div className="ml-auto flex flex-wrap items-center gap-3">
                  {resultProvider?.supports.enrich && (
                    <label className="flex items-center gap-2 text-xs text-muted-foreground" title="Looks up phone, location, description and a generic email for each business. Uses Hunter credits.">
                      <Switch checked={enrich} onCheckedChange={setEnrich} /> Enrich details (uses credits)
                    </label>
                  )}
                  <Button onClick={() => importMut.mutate()} disabled={selected.size === 0 || importMut.isPending}>
                    {importMut.isPending ? <Spinner /> : <Plus />} Add {selected.size} to LeadLens
                  </Button>
                </div>
              </div>
              {imported && (
                <div className="rounded-xl border border-good/30 bg-good/5 p-3 text-sm">
                  Added {imported.created}. {imported.duplicates.length > 0 && `${imported.duplicates.length} already existed. `}
                  <Link href="/businesses" className="text-primary underline">View businesses →</Link>
                  {imported.notes && imported.notes.length > 0 && (
                    <ul className="mt-2 space-y-0.5 text-xs text-muted-foreground">{imported.notes.slice(0, 8).map((n) => <li key={n}>· {n}</li>)}</ul>
                  )}
                </div>
              )}
              <div className="overflow-hidden rounded-xl border border-border bg-card">
                <Table>
                  <TableHeader>
                    <TableRow className="hover:bg-transparent">
                      <TableHead className="w-10 pl-4">
                        <Checkbox
                          checked={selectable.length > 0 && selectable.every((i) => selected.has(i))}
                          onCheckedChange={(c) => setSelected(c ? new Set(selectable) : new Set())}
                          aria-label="Select all"
                        />
                      </TableHead>
                      <TableHead>Company</TableHead>
                      <TableHead className="hidden md:table-cell">Industry</TableHead>
                      <TableHead className="hidden lg:table-cell">Location</TableHead>
                      {result.provider === "google-places" && <TableHead className="hidden xl:table-cell">Rating</TableHead>}
                      <TableHead className="text-right pr-4">In LeadLens</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {candidates.map((c, i) => (
                      <TableRow key={`${c.externalId ?? c.domain}-${i}`} className={c.duplicateOf ? "opacity-60" : undefined}>
                        <TableCell className="pl-4">
                          <Checkbox
                            disabled={Boolean(c.duplicateOf)}
                            checked={selected.has(i)}
                            onCheckedChange={(v) =>
                              setSelected((s) => {
                                const n = new Set(s);
                                if (v) n.add(i);
                                else n.delete(i);
                                return n;
                              })
                            }
                            aria-label={`Select ${c.name}`}
                          />
                        </TableCell>
                        <TableCell className="max-w-72">
                          <div className="truncate font-semibold">{c.name}</div>
                          {c.websiteUrl ? (
                            <a href={c.websiteUrl} target="_blank" rel="noreferrer noopener" className="block truncate text-xs text-muted-foreground hover:text-primary">{c.domain}</a>
                          ) : c.domain ? (
                            <span className="text-xs text-muted-foreground">{c.domain}</span>
                          ) : (
                            <span className="mt-0.5 flex flex-wrap items-center gap-1.5">
                              <Pill tone="warn">{c.socialProfiles && Object.keys(c.socialProfiles).length ? `${Object.keys(c.socialProfiles)[0]} page only` : c.description ? "Listing only" : "No website"}</Pill>
                              {c.sourceUrl && <a href={c.sourceUrl} target="_blank" rel="noreferrer noopener" className="text-xs text-muted-foreground hover:text-primary">Maps ↗</a>}
                            </span>
                          )}
                        </TableCell>
                        <TableCell className="hidden text-brand-text-2 md:table-cell">
                          {c.industry ?? (matchedTerms ? <span className="text-xs text-muted-foreground">Matched “{matchedTerms}”</span> : "—")}
                        </TableCell>
                        <TableCell className="hidden text-brand-text-2 lg:table-cell">{[c.city, c.country].filter(Boolean).join(", ") || "—"}</TableCell>
                        {result.provider === "google-places" && (
                          <TableCell className="hidden text-brand-text-2 xl:table-cell">
                            {c.rating != null ? (
                              <span className="inline-flex items-center gap-1 text-xs">
                                <Star className="size-3 fill-current text-warn" aria-hidden /> {c.rating.toFixed(1)}
                                <span className="text-muted-foreground">({(c.reviewCount ?? 0).toLocaleString("en-GB")})</span>
                              </span>
                            ) : (
                              <span className="text-xs text-muted-foreground">—</span>
                            )}
                          </TableCell>
                        )}
                        <TableCell className="pr-4 text-right">
                          {c.duplicateOf ? (
                            c.duplicateOf.id ? (
                              <Link href={`/businesses/${c.duplicateOf.id}`} className="text-xs text-primary hover:underline">Already added</Link>
                            ) : (
                              <span className="text-xs text-good">Added</span>
                            )
                          ) : (
                            <span className="text-xs text-muted-foreground">New</span>
                          )}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
              {result.notes.length > 0 && (
                <p className="flex items-start gap-2 text-xs text-muted-foreground"><AlertTriangle className="mt-0.5 size-3 shrink-0" /> {result.notes.join(" · ")}</p>
              )}
            </div>
          )}
        </div>
      </div>

      <BusinessFormDialog open={adding} onOpenChange={setAdding} />
      <ImportCsvDialog open={importing} onOpenChange={setImporting} />
    </>
  );
}

function Field({ id, label, className, children }: { id: string; label: string; className?: string; children: React.ReactNode }) {
  return (
    <div className={`space-y-1.5 ${className ?? ""}`}>
      <Label htmlFor={id}>{label}</Label>
      {children}
    </div>
  );
}
