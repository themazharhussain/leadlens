import Link from "next/link";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { formatNumber } from "@/lib/format";

export function Stat({ label, value, hint, href, icon, accent }: { label: string; value: number | string; hint?: ReactNode; href?: string; icon?: ReactNode; accent?: boolean }) {
  const body = (
    <div className={cn("group flex h-full flex-col justify-between gap-3 rounded-xl border border-border bg-card p-5 transition-colors", href && "hover:border-primary/60")}>
      <div className="flex items-center justify-between gap-2">
        <span className="eyebrow">{label}</span>
        {icon && <span className="text-muted-foreground group-hover:text-primary [&_svg]:size-4">{icon}</span>}
      </div>
      <div>
        <div className={cn("text-3xl font-extrabold tracking-tight tabular-nums", accent && "text-primary")}>{typeof value === "number" ? formatNumber(value) : value}</div>
        {hint && <div className="mt-1 text-xs text-muted-foreground">{hint}</div>}
      </div>
    </div>
  );
  return href ? <Link href={href} className="block rounded-xl focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none">{body}</Link> : body;
}
