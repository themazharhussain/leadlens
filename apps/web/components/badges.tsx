import {
  BUSINESS_STATUS_LABELS,
  type BusinessStatus,
  type JobStatus,
  LEAD_PRIORITY_LABELS,
  type LeadPriority,
  type Priority,
  SERVICE_LABELS,
  type ServiceType,
  type Severity,
} from "@leadlens/shared";
import { cn } from "@/lib/utils";
import { humanize } from "@/lib/format";

type Tone = "good" | "info" | "warn" | "bad" | "neutral" | "accent";

const TONES: Record<Tone, string> = {
  good: "border-good/30 bg-good/10 text-good",
  accent: "border-transparent bg-primary text-primary-foreground",
  info: "border-info/30 bg-info/10 text-info",
  warn: "border-warn/30 bg-warn/10 text-warn",
  bad: "border-bad/30 bg-bad/10 text-bad",
  neutral: "border-border bg-muted text-brand-text-2",
};

export function Pill({ tone = "neutral", className, children, title }: { tone?: Tone; className?: string; children: React.ReactNode; title?: string }) {
  return (
    <span title={title} className={cn("inline-flex h-6 shrink-0 items-center gap-1 rounded-[5px] border px-2 font-mono text-[11px] font-medium whitespace-nowrap", TONES[tone], className)}>
      {children}
    </span>
  );
}

const STATUS_TONE: Record<BusinessStatus, Tone> = {
  NEW: "neutral",
  DISCOVERED: "neutral",
  PENDING_ANALYSIS: "info",
  ANALYSING: "info",
  ANALYSED: "neutral",
  QUALIFIED: "good",
  NOT_QUALIFIED: "warn",
  CONTACTED: "info",
  CONVERTED: "accent",
  ARCHIVED: "neutral",
};

export const StatusBadge = ({ status }: { status: BusinessStatus }) => <Pill tone={STATUS_TONE[status]}>{BUSINESS_STATUS_LABELS[status]}</Pill>;

const LEAD_TONE: Record<LeadPriority, Tone> = { HIGH: "good", MEDIUM: "info", LOW: "warn", NOT_QUALIFIED: "neutral" };
export const LeadPriorityBadge = ({ priority }: { priority: LeadPriority | null }) =>
  priority ? <Pill tone={LEAD_TONE[priority]}>{LEAD_PRIORITY_LABELS[priority]}</Pill> : <span className="text-muted-foreground">—</span>;

const SEVERITY_TONE: Record<Severity, Tone> = { CRITICAL: "bad", HIGH: "bad", MEDIUM: "warn", LOW: "neutral" };
export const SeverityBadge = ({ severity }: { severity: Severity }) => <Pill tone={SEVERITY_TONE[severity]}>{humanize(severity)}</Pill>;

const PRIORITY_TONE: Record<Priority, Tone> = { HIGH: "good", MEDIUM: "info", LOW: "neutral" };
export const PriorityBadge = ({ priority }: { priority: Priority }) => <Pill tone={PRIORITY_TONE[priority]}>{humanize(priority)} priority</Pill>;

const JOB_TONE: Record<JobStatus, Tone> = { PENDING: "neutral", RUNNING: "info", PAUSED: "warn", COMPLETED: "good", FAILED: "bad", CANCELLED: "neutral" };
export const JobStatusBadge = ({ status }: { status: JobStatus }) => <Pill tone={JOB_TONE[status]}>{humanize(status)}</Pill>;

export const ServiceBadge = ({ service }: { service: ServiceType }) => <Pill tone="neutral">{SERVICE_LABELS[service]}</Pill>;

/** Score out of 100 with a coloured bar, banded the same way the backend bands it. */
export function ScoreBar({ score, className }: { score: number | null; className?: string }) {
  if (score === null) return <span className="text-muted-foreground">—</span>;
  const color = score >= 80 ? "bg-good" : score >= 60 ? "bg-info" : score >= 40 ? "bg-warn" : "bg-muted-foreground";
  return (
    <span className={cn("inline-flex items-center gap-2", className)} title={`Lead score ${score}/100`}>
      <span className="w-7 text-right font-mono text-sm font-semibold tabular-nums">{score}</span>
      <span className="h-1.5 w-14 overflow-hidden rounded-full bg-muted" aria-hidden>
        <span className={cn("block h-full rounded-full", color)} style={{ width: `${score}%` }} />
      </span>
    </span>
  );
}
