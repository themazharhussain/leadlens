"use client";

import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type JobRecord, JOB_STATUSES, type Paginated, type QueueState } from "@leadlens/shared";
import { Ban, ListChecks, Pause, Play, RotateCcw, Trash2 } from "lucide-react";
import Link from "next/link";
import { toast } from "sonner";
import { JobStatusBadge } from "@/components/badges";
import { Confirm } from "@/components/confirm";
import { FilterSelect } from "@/components/filter-select";
import { PageHeader } from "@/components/page-header";
import { Pagination } from "@/components/pagination";
import { EmptyState, ErrorState, LoadingRows, Spinner } from "@/components/states";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { useUrlState } from "@/hooks/use-url-state";
import { api, errorMessage } from "@/lib/api";
import { formatDateTime, humanize, timeAgo } from "@/lib/format";

export function JobsView() {
  const { get, set } = useUrlState();
  const status = get("status");
  const page = Number(get("page") || 1);
  const qc = useQueryClient();
  const queue = useQuery({ queryKey: ["jobs", "queue"], queryFn: () => api.get<QueueState>("/jobs/queue"), refetchInterval: 3000 });
  const active = (queue.data?.counts.RUNNING ?? 0) + (queue.data?.counts.PENDING ?? 0) > 0;
  const list = useQuery({
    queryKey: ["jobs", "list", { status, page }],
    queryFn: () => api.get<Paginated<JobRecord>>("/jobs", { status, page, pageSize: 25 }),
    placeholderData: keepPreviousData,
    refetchInterval: active ? 2000 : 10000,
  });

  const refresh = () => {
    for (const k of ["jobs", "businesses", "business", "dashboard", "analyses"]) qc.invalidateQueries({ queryKey: [k] });
  };
  const action = useMutation({
    mutationFn: ({ id, act }: { id: string; act: "pause" | "resume" | "cancel" | "retry" | "delete" }) => (act === "delete" ? api.delete(`/jobs/${id}`) : api.post(`/jobs/${id}/${act}`)),
    onSuccess: (_, v) => {
      toast.success({ pause: "Job paused", resume: "Job resumed", cancel: "Job cancelled", retry: "Job queued again", delete: "Job removed" }[v.act]);
      refresh();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const setPaused = useMutation({
    mutationFn: (paused: boolean) => api.post<QueueState>("/jobs/queue", { paused }),
    // Flip the button and banner right away; the round trip to the database can take a second or two.
    onMutate: async (paused) => {
      await qc.cancelQueries({ queryKey: ["jobs", "queue"] });
      const previous = qc.getQueryData<QueueState>(["jobs", "queue"]);
      if (previous) qc.setQueryData<QueueState>(["jobs", "queue"], { ...previous, paused });
      return { previous };
    },
    onSuccess: (state, paused) => {
      // Show the new state straight away instead of waiting for the next poll.
      qc.setQueryData(["jobs", "queue"], state);
      toast.success(paused ? "Queue paused — the current step finishes, then nothing new starts" : "Queue resumed");
      refresh();
    },
    onError: (e, _paused, ctx) => {
      if (ctx?.previous) qc.setQueryData(["jobs", "queue"], ctx.previous);
      toast.error(errorMessage(e));
    },
  });
  const clear = useMutation({
    mutationFn: () => api.post<{ deleted: number }>("/jobs/clear-finished"),
    onSuccess: (r) => {
      toast.success(`Removed ${r.deleted} finished job${r.deleted === 1 ? "" : "s"}`);
      refresh();
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  const q = queue.data;
  return (
    <>
      <PageHeader
        eyebrow="Background work"
        title="Job Queue"
        description="Analyses run one at a time, one browser at a time. Jobs are stored in the database, so they survive restarts and pick up where they stopped."
        actions={
          q && (
            <>
              <Confirm
                trigger={<Button variant="outline"><Trash2 /> Clear finished</Button>}
                title="Clear finished jobs?"
                description="Removes completed and cancelled jobs from this list. Analyses and reports are kept."
                confirmLabel="Clear"
                onConfirm={() => clear.mutate()}
              />
              <Button variant={q.paused ? "default" : "outline"} onClick={() => setPaused.mutate(!q.paused)} disabled={setPaused.isPending}>
                {q.paused ? <Play /> : <Pause />} {q.paused ? "Resume queue" : "Pause queue"}
              </Button>
            </>
          )
        }
      />

      {q && (
        <div className="mb-6 grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
          {JOB_STATUSES.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => set({ status: status === s ? null : s })}
              className={`rounded-[16px] border bg-card px-4 py-3 text-left hover:border-primary/60 ${status === s ? "border-primary" : "border-transparent"}`}
            >
              <div className="eyebrow">{humanize(s)}</div>
              <div className="mt-1 text-2xl font-light tabular-nums">{q.counts[s] ?? 0}</div>
            </button>
          ))}
        </div>
      )}
      {q?.paused && <p className="mb-4 rounded-[16px] border border-warn/30 bg-warn/5 px-4 py-3 text-sm text-warn">The queue is paused. Queued jobs wait until you resume it.</p>}

      <div className="mb-4">
        <FilterSelect label="Status" value={status} onChange={(v) => set({ status: v })} options={JOB_STATUSES.map((s) => ({ value: s, label: humanize(s) }))} />
      </div>

      {list.isPending ? (
        <LoadingRows rows={6} />
      ) : list.isError ? (
        <ErrorState error={list.error} onRetry={() => list.refetch()} />
      ) : list.data.items.length === 0 ? (
        status ? (
        <EmptyState icon={ListChecks} title={`No ${humanize(status).toLowerCase()} jobs`} action={<Button variant="outline" onClick={() => set({ status: null })}>Show all jobs</Button>} />
      ) : (
        <EmptyState icon={ListChecks} title="No jobs" description="Jobs appear here when you analyse business websites." action={<Button variant="outline" asChild><Link href="/businesses">Choose businesses</Link></Button>} />
      )
      ) : (
        <>
          <ul className="space-y-2">
            {list.data.items.map((j) => (
              <li key={j.id} className="rounded-[22px] bg-card p-4">
                <div className="flex flex-wrap items-center gap-3">
                  <JobStatusBadge status={j.status} />
                  <div className="min-w-0 flex-1">
                    {j.businessId ? (
                      <Link href={`/businesses/${j.businessId}`} className="font-semibold hover:text-primary">{j.businessName ?? "Business"}</Link>
                    ) : (
                      <span className="font-semibold">{j.businessName ?? "Deleted business"}</span>
                    )}
                    <div className="text-xs text-muted-foreground">
                      Website analysis · queued {timeAgo(j.createdAt)} · attempt {j.attempts}/{j.maxAttempts}
                      {j.finishedAt && ` · finished ${formatDateTime(j.finishedAt)}`}
                    </div>
                  </div>
                  <div className="flex items-center gap-1">
                    {(j.status === "PENDING" || j.status === "RUNNING") && (
                      <Button size="sm" variant="outline" onClick={() => action.mutate({ id: j.id, act: "pause" })}><Pause /> Pause</Button>
                    )}
                    {j.status === "PAUSED" && <Button size="sm" onClick={() => action.mutate({ id: j.id, act: "resume" })}><Play /> Resume</Button>}
                    {(j.status === "FAILED" || j.status === "CANCELLED") && (
                      <Button size="sm" variant="outline" onClick={() => action.mutate({ id: j.id, act: "retry" })}><RotateCcw /> Retry</Button>
                    )}
                    {(j.status === "PENDING" || j.status === "RUNNING" || j.status === "PAUSED") && (
                      <Button size="sm" variant="ghost" className="hover:text-bad" onClick={() => action.mutate({ id: j.id, act: "cancel" })}><Ban /> Cancel</Button>
                    )}
                    {(j.status === "COMPLETED" || j.status === "FAILED" || j.status === "CANCELLED") && (
                      <Button size="icon-sm" variant="ghost" className="text-muted-foreground hover:text-bad" onClick={() => action.mutate({ id: j.id, act: "delete" })} aria-label="Remove job" title="Remove job">
                        <Trash2 />
                      </Button>
                    )}
                    {j.analysisId && j.status === "COMPLETED" && (
                      <Button size="sm" variant="outline" asChild><Link href={`/reports/${j.analysisId}`}>Report</Link></Button>
                    )}
                  </div>
                </div>
                {(j.status === "RUNNING" || j.status === "PAUSED" || (j.status === "PENDING" && j.progress > 0)) && (
                  <div className="mt-3">
                    <Progress value={j.progress} className="h-1.5" />
                    <div className="mt-1.5 flex items-center gap-2 text-xs text-muted-foreground">
                      {j.status === "RUNNING" && <Spinner className="size-3" />}
                      {j.progressMessage ?? humanize(j.step ?? "waiting")} · {j.progress}%
                    </div>
                  </div>
                )}
                {j.error && <p className="mt-2 text-xs text-bad">{j.error}</p>}
              </li>
            ))}
          </ul>
          <Pagination page={page} pageCount={list.data.pageCount} total={list.data.total} onPage={(p) => set({ page: p }, { resetPage: false })} label="jobs" />
        </>
      )}
    </>
  );
}
