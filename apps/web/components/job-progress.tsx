"use client";

import type { JobRecord } from "@leadlens/shared";
import Link from "next/link";
import { JobStatusBadge } from "@/components/badges";
import { Spinner } from "@/components/states";
import { Progress } from "@/components/ui/progress";

export function JobProgress({ job }: { job: JobRecord }) {
  return (
    <div className="rounded-xl border border-info/30 bg-info/5 p-4">
      <div className="mb-2 flex items-center justify-between gap-2 text-sm">
        <span className="flex items-center gap-2 font-medium">
          {job.status === "RUNNING" && <Spinner className="text-info" />}
          {job.status === "RUNNING" ? "Analysing website…" : job.status === "PAUSED" ? "Analysis paused" : "Analysis queued"}
        </span>
        <JobStatusBadge status={job.status} />
      </div>
      <Progress value={job.progress} className="h-1.5" />
      <div className="mt-2 flex justify-between text-xs text-muted-foreground">
        <span>{job.progressMessage ?? "Waiting for the worker"}</span>
        <Link href="/jobs" className="hover:text-primary">Job queue →</Link>
      </div>
    </div>
  );
}
