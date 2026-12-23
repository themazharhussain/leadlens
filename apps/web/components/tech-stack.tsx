import { type CrawlSummary, TECH_CATEGORIES, TECH_CATEGORY_LABELS } from "@leadlens/shared";
import { cn } from "@/lib/utils";

/**
 * The technologies an analysis detected, grouped by category. Hovering a chip shows the evidence it was
 * detected from. Older analyses only stored plain names, so they fall back to a simple list.
 */
export function TechStack({ summary, className }: { summary: Pick<CrawlSummary, "technologies" | "techStack"> | null | undefined; className?: string }) {
  if (!summary) return null;
  const stack = summary.techStack;
  if (!stack?.length) {
    return summary.technologies.length ? <span className={className}>{summary.technologies.join(", ")}</span> : <span className="text-muted-foreground">None detected</span>;
  }
  const groups = TECH_CATEGORIES.map((c) => ({ category: c, items: stack.filter((t) => t.category === c) })).filter((g) => g.items.length);
  return (
    <dl className={cn("grid gap-x-4 gap-y-2 sm:grid-cols-[8.5rem_1fr]", className)}>
      {groups.map((g) => (
        <div key={g.category} className="contents">
          <dt className="pt-0.5 text-xs text-muted-foreground">{TECH_CATEGORY_LABELS[g.category]}</dt>
          <dd className="flex flex-wrap gap-1.5">
            {g.items.map((t) => (
              <span key={t.name} title={`Detected from: ${t.evidence}`} className="cursor-help rounded-[5px] border border-border px-2 py-0.5 text-xs text-brand-text-2">
                {t.name}
                {t.version && <span className="ml-1 font-mono text-muted-foreground">{t.version}</span>}
              </span>
            ))}
          </dd>
        </div>
      ))}
    </dl>
  );
}
