"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api, errorMessage } from "@/lib/api";

type StartResult = { queued: number; jobIds: string[]; skipped: { businessId: string; reason: string }[] };

/** Queues website analyses and reports what happened. */
export function useStartAnalysis() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (businessIds: string[]) => api.post<StartResult>("/analyses", { businessIds }),
    onSuccess: (r) => {
      for (const key of ["businesses", "business", "jobs", "dashboard", "analyses"]) qc.invalidateQueries({ queryKey: [key] });
      if (r.queued) toast.success(`Queued ${r.queued} analysis job${r.queued === 1 ? "" : "s"}`, { description: "Follow progress in the Job Queue." });
      if (r.skipped.length) toast.message(`${r.skipped.length} skipped`, { description: [...new Set(r.skipped.map((s) => s.reason))].join("; ") });
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
}
