"use client";

import { BUSINESS_STATUS_LABELS, type BusinessStatus, MANUAL_BUSINESS_STATUSES } from "@leadlens/shared";
import { useEffect, useState } from "react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";

/**
 * Sets a business's status. Unlike the list filters it has no "any" option. It keeps showing the latest
 * pick until the server reports that same value, so slow saves or refetches of an older value can't make
 * it flicker back (or swallow the next change). If the save fails it falls back to the server's value.
 */
export function StatusSelect({
  value,
  onChange,
  className,
  label = "Status",
}: {
  value: BusinessStatus;
  onChange: (s: BusinessStatus) => Promise<unknown> | void;
  className?: string;
  label?: string;
}) {
  const [picked, setPicked] = useState<BusinessStatus | null>(null);
  useEffect(() => {
    if (picked !== null && value === picked) setPicked(null); // the server caught up with the latest pick
  }, [value, picked]);
  const current = picked ?? value;
  const options = [...new Set<BusinessStatus>([...MANUAL_BUSINESS_STATUSES, value])];
  return (
    <Select
      value={current}
      onValueChange={(next) => {
        const s = next as BusinessStatus;
        if (s === current) return;
        setPicked(s);
        const result = onChange(s);
        if (result) result.catch(() => setPicked((p) => (p === s ? null : p)));
      }}
    >
      <SelectTrigger aria-label={label} className={cn("w-44", className)}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {options.map((s) => (
          <SelectItem key={s} value={s}>
            {BUSINESS_STATUS_LABELS[s]}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
