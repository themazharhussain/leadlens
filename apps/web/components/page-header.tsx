import type { ReactNode } from "react";

export function PageHeader({ eyebrow, title, description, actions }: { eyebrow?: string; title: string; description?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="hero-panel mb-7 flex flex-col gap-5 px-5 py-6 sm:px-8 sm:py-8 md:flex-row md:items-end md:justify-between">
      <div className="min-w-0">
        {eyebrow && <p className="mb-3 inline-block rounded-[6px] border border-white/35 bg-white/10 px-2.5 py-1 font-mono text-[11px]">{eyebrow}</p>}
        <h1 className="text-3xl font-light sm:text-[42px] sm:leading-tight">{title}</h1>
        {description && <p className="mt-1.5 max-w-2xl text-sm text-white/85">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}
