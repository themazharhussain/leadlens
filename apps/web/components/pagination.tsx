"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatNumber } from "@/lib/format";

const SINGULAR: Record<string, string> = { businesses: "business", analyses: "analysis", opportunities: "opportunity" };

export function Pagination({ page, pageCount, total, onPage, label = "results" }: { page: number; pageCount: number; total: number; onPage: (p: number) => void; label?: string }) {
  const noun = total === 1 ? (SINGULAR[label] ?? label.replace(/s$/, "")) : label;
  return (
    <div className="flex items-center justify-between gap-3 pt-4 text-sm text-muted-foreground">
      <span>
        {formatNumber(total)} {noun}
      </span>
      {pageCount > 1 && (
        <div className="flex items-center gap-2">
          <Button variant="outline" size="icon-sm" disabled={page <= 1} onClick={() => onPage(page - 1)} aria-label="Previous page">
            <ChevronLeft />
          </Button>
          <span className="tabular-nums">
            Page {page} of {pageCount}
          </span>
          <Button variant="outline" size="icon-sm" disabled={page >= pageCount} onClick={() => onPage(page + 1)} aria-label="Next page">
            <ChevronRight />
          </Button>
        </div>
      )}
    </div>
  );
}
