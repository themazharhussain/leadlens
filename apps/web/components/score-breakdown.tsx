import type { LeadScoreRecord } from "@leadlens/shared";
import { LeadPriorityBadge } from "@/components/badges";

/** The backend-computed score: total, band and each criterion with its reasons. */
export function ScoreBreakdown({ score }: { score: LeadScoreRecord }) {
  return (
    <div className="space-y-4">
      <div className="flex items-end justify-between gap-4">
        <div>
          <div className="text-5xl font-extrabold tracking-tight tabular-nums">
            {score.total}
            <span className="text-lg font-semibold text-muted-foreground">/100</span>
          </div>
        </div>
        <LeadPriorityBadge priority={score.priority} />
      </div>
      <ul className="space-y-3.5">
        {score.breakdown.map((c) => (
          <li key={c.key}>
            <div className="mb-1 flex items-baseline justify-between gap-2 text-sm">
              <span className="font-medium">{c.label}</span>
              <span className="font-mono text-xs tabular-nums text-brand-text-2">
                {c.points}/{c.max}
              </span>
            </div>
            <div className="h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden>
              <div className="h-full rounded-full bg-primary" style={{ width: `${c.max ? (c.points / c.max) * 100 : 0}%` }} />
            </div>
            {c.reasons.length > 0 && (
              <ul className="mt-1.5 space-y-0.5 text-xs text-muted-foreground">
                {c.reasons.map((r, i) => (
                  <li key={i}>· {r}</li>
                ))}
              </ul>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
