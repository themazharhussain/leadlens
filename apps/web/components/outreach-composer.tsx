"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { OutreachDraftRecord, Paginated } from "@leadlens/shared";
import { Check, Copy, MailCheck, RefreshCw, Save, Sparkles, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Pill } from "@/components/badges";
import { Confirm } from "@/components/confirm";
import { Spinner } from "@/components/states";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { api, errorMessage } from "@/lib/api";
import { formatDateTime } from "@/lib/format";

const TONES = [
  { value: "friendly", label: "Friendly" },
  { value: "direct", label: "Direct" },
  { value: "formal", label: "Formal" },
];

function invalidateOutreach(qc: ReturnType<typeof useQueryClient>) {
  for (const k of ["outreach", "business", "businesses", "leads", "dashboard"]) qc.invalidateQueries({ queryKey: [k] });
}

/** Generate a Claude-written email draft for a business from its analysis findings. Nothing is ever sent. */
export function OutreachGenerator({ businessId, analysisId, disabledReason }: { businessId: string; analysisId?: string | null; disabledReason?: string | null }) {
  const [tone, setTone] = useState("friendly");
  const [instructions, setInstructions] = useState("");
  const qc = useQueryClient();
  const gen = useMutation({
    mutationFn: () => api.post<OutreachDraftRecord>("/outreach/generate", { businessId, analysisId: analysisId ?? undefined, tone, instructions: instructions || undefined }),
    onSuccess: () => {
      toast.success("Draft written", { description: "Review and edit it before you send it yourself." });
      invalidateOutreach(qc);
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end gap-2">
        <div className="space-y-1.5">
          <Label htmlFor={`tone-${businessId}`}>Tone</Label>
          <Select value={tone} onValueChange={setTone}>
            <SelectTrigger id={`tone-${businessId}`} className="w-32">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {TONES.map((t) => (
                <SelectItem key={t.value} value={t.value}>
                  {t.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="min-w-48 flex-1 space-y-1.5">
          <Label htmlFor={`instr-${businessId}`}>Extra instructions (optional)</Label>
          <Input id={`instr-${businessId}`} value={instructions} onChange={(e) => setInstructions(e.target.value)} placeholder="e.g. mention I'm based in Leeds too" maxLength={500} />
        </div>
        <Button onClick={() => gen.mutate()} disabled={gen.isPending || Boolean(disabledReason)} title={disabledReason ?? undefined}>
          {gen.isPending ? <Spinner /> : <Sparkles />} {gen.isPending ? "Writing…" : "Generate draft"}
        </Button>
      </div>
      {disabledReason && <p className="text-xs text-muted-foreground">{disabledReason}</p>}
    </div>
  );
}

export function DraftEditor({ draft, showBusiness }: { draft: OutreachDraftRecord; showBusiness?: boolean }) {
  const [subject, setSubject] = useState(draft.subject);
  const [body, setBody] = useState(draft.body);
  const [copied, setCopied] = useState(false);
  // Take the server's text whenever the saved draft changes.
  const [shown, setShown] = useState(draft);
  if (draft.subject !== shown.subject || draft.body !== shown.body) {
    setShown(draft);
    setSubject(draft.subject);
    setBody(draft.body);
  }
  const qc = useQueryClient();
  const dirty = subject !== draft.subject || body !== draft.body;

  const save = useMutation({
    mutationFn: () => api.patch<OutreachDraftRecord>(`/outreach/${draft.id}`, { subject, body, status: draft.status === "CONTACTED" ? undefined : "SAVED" }),
    onSuccess: () => {
      toast.success("Draft saved");
      invalidateOutreach(qc);
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const contacted = useMutation({
    mutationFn: async () => {
      if (dirty) await api.patch(`/outreach/${draft.id}`, { subject, body });
      return api.post<OutreachDraftRecord>(`/outreach/${draft.id}/contacted`);
    },
    onSuccess: () => {
      toast.success("Marked as contacted");
      invalidateOutreach(qc);
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const remove = useMutation({
    mutationFn: () => api.delete(`/outreach/${draft.id}`),
    onSuccess: () => {
      toast.success("Draft deleted");
      invalidateOutreach(qc);
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  async function copy() {
    const to = draft.business?.email ? `To: ${draft.business.email}\n` : "";
    await navigator.clipboard.writeText(`${to}Subject: ${subject}\n\n${body}`);
    setCopied(true);
    toast.success("Copied to clipboard");
    setTimeout(() => setCopied(false), 1500);
  }

  return (
    <div className="space-y-3 rounded-[22px] bg-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          {showBusiness && draft.business && <span className="text-sm font-semibold text-foreground">{draft.business.name}</span>}
          <Pill tone={draft.status === "CONTACTED" ? "good" : draft.status === "SAVED" ? "info" : "neutral"}>{draft.status === "CONTACTED" ? "Contacted" : draft.status === "SAVED" ? "Saved" : "Draft"}</Pill>
          <span>{formatDateTime(draft.createdAt)}</span>
          {draft.model && <span className="font-mono">{draft.model}</span>}
          {draft.business?.email ? <span>To: {draft.business.email}</span> : <span className="text-warn">No email on file</span>}
        </div>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor={`subj-${draft.id}`}>Subject</Label>
        <Input id={`subj-${draft.id}`} value={subject} onChange={(e) => setSubject(e.target.value)} maxLength={200} />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor={`body-${draft.id}`}>Email</Label>
        <Textarea id={`body-${draft.id}`} value={body} onChange={(e) => setBody(e.target.value)} rows={12} className="font-[inherit] leading-relaxed" />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" variant="outline" onClick={copy}>
          {copied ? <Check /> : <Copy />} Copy
        </Button>
        <Button size="sm" variant="outline" onClick={() => save.mutate()} disabled={save.isPending || (!dirty && draft.status !== "DRAFT")}>
          {save.isPending ? <Spinner /> : <Save />} Save
        </Button>
        {draft.status !== "CONTACTED" && (
          <Button size="sm" onClick={() => contacted.mutate()} disabled={contacted.isPending}>
            {contacted.isPending ? <Spinner /> : <MailCheck />} Mark as contacted
          </Button>
        )}
        <Confirm
          trigger={
            <Button size="sm" variant="ghost" className="ml-auto text-muted-foreground hover:text-bad">
              <Trash2 /> Delete
            </Button>
          }
          title="Delete this draft?"
          description="The draft is removed. The business and its analysis stay."
          confirmLabel="Delete"
          destructive
          onConfirm={() => remove.mutate()}
        />
      </div>
      <p className="text-xs text-muted-foreground">LeadLens never sends email. Copy the draft into your own email client when you&apos;re ready.</p>
    </div>
  );
}

export function BusinessOutreach({ businessId, analysisId, canGenerate }: { businessId: string; analysisId: string | null; canGenerate: string | null }) {
  const drafts = useQuery({ queryKey: ["outreach", { businessId }], queryFn: () => api.get<Paginated<OutreachDraftRecord>>("/outreach", { businessId, pageSize: 20 }) });
  return (
    <div className="space-y-4">
      <OutreachGenerator businessId={businessId} analysisId={analysisId} disabledReason={canGenerate} />
      {drafts.data?.items.length ? (
        <div className="space-y-3">
          <p className="flex items-center gap-2 text-xs text-muted-foreground">
            <RefreshCw className="size-3" /> Generating again keeps earlier drafts, so you can compare them.
          </p>
          {drafts.data.items.map((d) => (
            <DraftEditor key={d.id} draft={d} />
          ))}
        </div>
      ) : null}
    </div>
  );
}
