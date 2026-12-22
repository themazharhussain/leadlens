"use client";

import { useQuery } from "@tanstack/react-query";
import type { HealthResponse, QueueState } from "@leadlens/shared";
import {
  Building2,
  Compass,
  Gauge,
  Lightbulb,
  ListChecks,
  Mail,
  Menu,
  ScanSearch,
  Settings,
  Target,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { type ReactNode, useEffect, useState } from "react";
import { cn } from "@/lib/utils";
import { api } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";

export const NAV = [
  { href: "/", label: "Dashboard", icon: Gauge },
  { href: "/discover", label: "Discover Businesses", icon: Compass },
  { href: "/businesses", label: "All Businesses", icon: Building2 },
  { href: "/analyses", label: "Website Analysis", icon: ScanSearch },
  { href: "/leads", label: "Qualified Leads", icon: Target },
  { href: "/opportunities", label: "Opportunities", icon: Lightbulb },
  { href: "/outreach", label: "Outreach Drafts", icon: Mail },
  { href: "/jobs", label: "Job Queue", icon: ListChecks },
  { href: "/settings", label: "Settings", icon: Settings },
] as const;

export const PORTFOLIO_URL = "https://portfolio.mazherhussain.com/";

function isActive(pathname: string, href: string) {
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(`${href}/`) || (href === "/analyses" && pathname.startsWith("/reports/"));
}

export function Logo({ className }: { className?: string }) {
  return (
    <Link href="/" className={cn("flex items-center gap-2 text-[17px] font-extrabold tracking-tight", className)} aria-label="LeadLens home">
      <span className="grid size-7 place-items-center rounded-full bg-primary text-primary-foreground">
        <ScanSearch className="size-4" strokeWidth={2.5} />
      </span>
      <span>
        Lead<span className="text-primary">Lens</span>
      </span>
    </Link>
  );
}

function NavLinks({ onNavigate }: { onNavigate?: () => void }) {
  const pathname = usePathname();
  const queue = useQuery({ queryKey: ["jobs", "queue"], queryFn: () => api.get<QueueState>("/jobs/queue"), refetchInterval: 5000 });
  const active = (queue.data?.counts.RUNNING ?? 0) + (queue.data?.counts.PENDING ?? 0);
  return (
    <nav className="flex flex-col gap-0.5" aria-label="Main">
      {NAV.map(({ href, label, icon: Icon }) => {
        const on = isActive(pathname, href);
        return (
          <Link
            key={href}
            href={href}
            onClick={onNavigate}
            aria-current={on ? "page" : undefined}
            className={cn(
              "group flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium text-brand-text-2 transition-colors hover:bg-accent hover:text-foreground",
              on && "bg-accent text-foreground",
            )}
          >
            <Icon className={cn("size-4 text-muted-foreground group-hover:text-foreground", on && "text-primary group-hover:text-primary")} />
            <span className="flex-1">{label}</span>
            {href === "/jobs" && active > 0 && (
              <span className="rounded-full bg-primary px-1.5 font-mono text-[10px] font-bold leading-4 text-primary-foreground" title={`${active} active job(s)`}>
                {active}
              </span>
            )}
          </Link>
        );
      })}
    </nav>
  );
}

function ApiStatus() {
  const health = useQuery({ queryKey: ["health"], queryFn: () => api.get<HealthResponse>("/health"), refetchInterval: 15000, retry: false });
  const state = health.isPending ? "checking" : health.isError ? "offline" : health.data?.database ? "online" : "db";
  const text = { checking: "Checking API…", offline: "API offline", online: "API connected", db: "Database unavailable" }[state];
  const color = { checking: "bg-muted-foreground", offline: "bg-bad", online: "bg-good", db: "bg-warn" }[state];
  return (
    <Link href="/settings" className="flex items-center gap-2 rounded-lg px-3 py-2 text-xs text-muted-foreground hover:text-foreground">
      <span className={cn("size-2 rounded-full", color)} aria-hidden />
      {text}
    </Link>
  );
}

export function Footer() {
  return (
    <footer className="mt-auto flex flex-wrap items-center justify-between gap-2 border-t border-border px-6 py-5 text-xs text-muted-foreground lg:px-10">
      <span>LeadLens · local prospecting workspace</span>
      <a href={PORTFOLIO_URL} target="_blank" rel="noreferrer" className="font-medium text-brand-text-2 hover:text-primary">
        Built by Mazhar Hussain ↗
      </a>
    </footer>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();
  useEffect(() => setOpen(false), [pathname]);

  return (
    <div className="flex min-h-dvh">
      <aside className="sticky top-0 hidden h-dvh w-64 shrink-0 flex-col border-r border-border bg-sidebar lg:flex">
        <div className="px-5 pt-6 pb-5">
          <Logo />
        </div>
        <div className="flex-1 overflow-y-auto px-3">
          <NavLinks />
        </div>
        <div className="border-t border-border p-3">
          <ApiStatus />
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-border bg-background/90 px-4 backdrop-blur lg:hidden">
          <Logo />
          <Button variant="ghost" size="icon" onClick={() => setOpen(true)} aria-label="Open menu">
            <Menu />
          </Button>
        </header>
        <Sheet open={open} onOpenChange={setOpen}>
          <SheetContent side="left" className="w-72 bg-background p-0">
            <SheetTitle className="sr-only">Navigation</SheetTitle>
            <div className="px-5 pt-6 pb-5">
              <Logo />
            </div>
            <div className="px-3">
              <NavLinks onNavigate={() => setOpen(false)} />
            </div>
            <div className="mt-auto border-t border-border p-3">
              <ApiStatus />
            </div>
          </SheetContent>
        </Sheet>

        <main className="mx-auto w-full max-w-[2200px] flex-1 px-4 py-6 sm:px-6 lg:px-10 lg:py-9">{children}</main>
        <Footer />
      </div>
    </div>
  );
}
