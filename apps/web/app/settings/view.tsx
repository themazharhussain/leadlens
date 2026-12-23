"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type IntegrationStatus, SERVICE_LABELS, SERVICE_TYPES, type ScoringWeights, type Settings, settingsSchema } from "@leadlens/shared";
import { CheckCircle2, CircleAlert, PlugZap, RotateCcw, Save } from "lucide-react";
import { type ReactNode, useState } from "react";
import { toast } from "sonner";
import { Confirm } from "@/components/confirm";
import { PageHeader } from "@/components/page-header";
import { ErrorState, LoadingRows, Spinner } from "@/components/states";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { api, errorMessage } from "@/lib/api";
import { cn } from "@/lib/utils";

type SettingsResponse = { settings: Settings; models: readonly { id: string; label: string }[]; defaults: Settings };

const WEIGHT_LABELS: Record<keyof ScoringWeights, string> = {
  websiteCondition: "Website condition",
  businessOpportunity: "Business opportunity",
  serviceSuitability: "Service suitability",
  contactAvailability: "Contact availability",
  evidenceQuality: "Evidence quality",
};

export function SettingsView() {
  const qc = useQueryClient();
  const query = useQuery({ queryKey: ["settings"], queryFn: () => api.get<SettingsResponse>("/settings") });
  const [draft, setDraft] = useState<Settings | null>(null);
  // Reset the form whenever fresh settings arrive from the server.
  const [loaded, setLoaded] = useState(query.data);
  if (query.data !== loaded) {
    setLoaded(query.data);
    if (query.data) setDraft(query.data.settings);
  }

  const save = useMutation({
    mutationFn: (s: Settings) => api.put<{ settings: Settings }>("/settings", s),
    onSuccess: (r) => {
      qc.setQueryData<SettingsResponse>(["settings"], (old) => (old ? { ...old, settings: r.settings } : old));
      qc.invalidateQueries({ queryKey: ["integrations"] });
      toast.success("Settings saved");
    },
    onError: (e) => toast.error(errorMessage(e)),
  });
  const reset = useMutation({
    mutationFn: () => api.post<{ settings: Settings }>("/settings/reset"),
    onSuccess: (r) => {
      qc.setQueryData<SettingsResponse>(["settings"], (old) => (old ? { ...old, settings: r.settings } : old));
      setDraft(r.settings);
      toast.success("Settings reset to defaults");
    },
    onError: (e) => toast.error(errorMessage(e)),
  });

  if (query.isPending || (query.data && !draft)) return <LoadingRows rows={10} />;
  if (query.isError || !query.data || !draft) return <ErrorState error={query.error} onRetry={() => query.refetch()} />;

  const s = draft;
  const up = <K extends keyof Settings>(k: K, v: Settings[K]) => setDraft({ ...s, [k]: v });
  const num = <K extends keyof Settings>(k: K) => (e: { target: { value: string } }) => up(k, Number(e.target.value) as Settings[K]);
  const weightTotal = Object.values(s.scoringWeights).reduce((a, b) => a + b, 0);
  const validation = settingsSchema.safeParse(s);
  const dirty = JSON.stringify(s) !== JSON.stringify(query.data.settings);

  return (
    <>
      <PageHeader
        eyebrow="Configuration"
        title="Settings"
        description="Stored in your local database. API keys are never shown or stored here — they live in the .env file on this machine."
        actions={
          <>
            <Confirm
              trigger={<Button variant="outline"><RotateCcw /> Reset to defaults</Button>}
              title="Reset all settings?"
              description="Every setting on this page goes back to its default. Your businesses and analyses are not touched."
              confirmLabel="Reset"
              onConfirm={() => reset.mutate()}
            />
            <Button onClick={() => validation.success && save.mutate(s)} disabled={!dirty || !validation.success || save.isPending}>
              {save.isPending ? <Spinner /> : <Save />} Save changes
            </Button>
          </>
        }
      />
      {!validation.success && <p className="mb-4 rounded-xl border border-bad/30 bg-bad/5 px-4 py-3 text-sm text-bad">{describeIssue(validation.error.issues[0])}</p>}

      <div className="grid gap-6 xl:grid-cols-2">
        <Integrations />

        <Section title="AI analysis (Claude)" description="Claude reviews the crawled evidence and screenshots. Its findings are validated before they're saved; scores are never taken from the AI.">
          <Row label="Use Claude" hint="When off, analyses use the automated checks only.">
            <Switch checked={s.aiEnabled} onCheckedChange={(v) => up("aiEnabled", v)} />
          </Row>
          <Row label="Model">
            <Select value={s.claudeModel} onValueChange={(v) => up("claudeModel", v)}>
              <SelectTrigger className="w-80 max-w-full"><SelectValue /></SelectTrigger>
              <SelectContent>
                {query.data.models.map((m) => <SelectItem key={m.id} value={m.id}>{m.label}</SelectItem>)}
              </SelectContent>
            </Select>
          </Row>
          <Row label="Send screenshots to Claude" hint="Lets Claude judge the visual design. Costs more tokens.">
            <Switch checked={s.aiSendScreenshots} onCheckedChange={(v) => up("aiSendScreenshots", v)} />
          </Row>
          <Row label="Max page text sent (characters)">
            <Input type="number" className="w-32" min={2000} max={60000} step={1000} value={s.aiMaxContentChars} onChange={num("aiMaxContentChars")} />
          </Row>
        </Section>

        <Section title="Website crawler" description="Runs one site at a time in a sandboxed Chromium. Private and internal addresses are always blocked.">
          <Row label="Pages per site"><Input type="number" className="w-24" min={1} max={20} value={s.crawlerMaxPages} onChange={num("crawlerMaxPages")} /></Row>
          <Row label="Link depth" hint="0 = homepage only"><Input type="number" className="w-24" min={0} max={3} value={s.crawlerDepth} onChange={num("crawlerDepth")} /></Row>
          <Row label="Page timeout (ms)"><Input type="number" className="w-32" min={5000} max={90000} step={1000} value={s.crawlerTimeoutMs} onChange={num("crawlerTimeoutMs")} /></Row>
          <Row label="Links to check for breakage"><Input type="number" className="w-24" min={0} max={60} value={s.crawlerLinkCheckLimit} onChange={num("crawlerLinkCheckLimit")} /></Row>
          <Row label="Respect robots.txt" hint="Recommended. Pages a site disallows are skipped.">
            <Switch checked={s.crawlerRespectRobots} onCheckedChange={(v) => up("crawlerRespectRobots", v)} />
          </Row>
        </Section>

        <Section title="Screenshots" description="Saved under the storage folder on this machine, and copied to the bucket when one is configured.">
          <Row label="Capture screenshots"><Switch checked={s.screenshotsEnabled} onCheckedChange={(v) => up("screenshotsEnabled", v)} /></Row>
          <Row label="Mobile screenshot"><Switch checked={s.screenshotMobile} onCheckedChange={(v) => up("screenshotMobile", v)} /></Row>
          <Row label="JPEG quality"><Input type="number" className="w-24" min={30} max={95} value={s.screenshotQuality} onChange={num("screenshotQuality")} /></Row>
          <Row label="Max height (px)"><Input type="number" className="w-28" min={800} max={8000} step={100} value={s.screenshotMaxHeight} onChange={num("screenshotMaxHeight")} /></Row>
          <Row label="Storage folder" hint="Relative to the project folder.">
            <Input className="w-56 font-mono text-xs" value={s.storageDir} onChange={(e) => up("storageDir", e.target.value)} />
          </Row>
        </Section>

        <Section title="Lead scoring weights" description="How many of the 100 points each criterion is worth. Bands: 80+ high, 60–79 medium, 40–59 low, under 40 not qualified.">
          {(Object.keys(WEIGHT_LABELS) as (keyof ScoringWeights)[]).map((k) => (
            <Row key={k} label={WEIGHT_LABELS[k]}>
              <Input
                type="number"
                className="w-24"
                min={0}
                max={100}
                value={s.scoringWeights[k]}
                onChange={(e) => up("scoringWeights", { ...s.scoringWeights, [k]: Number(e.target.value) })}
              />
            </Row>
          ))}
          <p className={cn("text-right text-sm font-medium tabular-nums", weightTotal === 100 ? "text-good" : "text-bad")}>Total {weightTotal}/100</p>
          <p className="text-xs text-muted-foreground">New weights apply to analyses run after you save.</p>
        </Section>

        <Section title="Services you offer" description="Opportunities are only suggested for services you tick.">
          <div className="grid gap-2 sm:grid-cols-2">
            {SERVICE_TYPES.map((svc) => (
              <label key={svc} className="flex items-center gap-2 text-sm">
                <Checkbox
                  checked={s.offeredServices.includes(svc)}
                  onCheckedChange={(v) => up("offeredServices", v ? [...s.offeredServices, svc] : s.offeredServices.filter((x) => x !== svc))}
                />
                {SERVICE_LABELS[svc]}
              </label>
            ))}
          </div>
        </Section>

        <Section title="Outreach identity" description="Used by Claude when writing email drafts.">
          <Field id="s-sender" label="Your name"><Input id="s-sender" value={s.senderName} onChange={(e) => up("senderName", e.target.value)} /></Field>
          <Field id="s-agency" label="Agency / business name (optional)"><Input id="s-agency" value={s.agencyName} onChange={(e) => up("agencyName", e.target.value)} /></Field>
          <Field id="s-web" label="Your website"><Input id="s-web" value={s.agencyWebsite} onChange={(e) => up("agencyWebsite", e.target.value)} /></Field>
          <Field id="s-intro" label="One-line introduction"><Textarea id="s-intro" rows={3} value={s.agencyIntro} onChange={(e) => up("agencyIntro", e.target.value)} /></Field>
        </Section>
      </div>
    </>
  );
}

function Section({ title, description, children }: { title: string; description?: string; children: ReactNode }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-[15px] font-bold">{title}</CardTitle>
        {description && <CardDescription className="text-xs">{description}</CardDescription>}
      </CardHeader>
      <CardContent className="space-y-4">{children}</CardContent>
    </Card>
  );
}

/** A <label> wrapper, so each input, switch and select is named by its row text. */
function Row({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="flex items-center justify-between gap-4">
      <span>
        <span className="block text-sm">{label}</span>
        {hint && <span className="block text-xs text-muted-foreground">{hint}</span>}
      </span>
      {children}
    </label>
  );
}

function Field({ id, label, children }: { id: string; label: string; children: ReactNode }) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      {children}
    </div>
  );
}

function Integrations() {
  const status = useQuery({ queryKey: ["integrations"], queryFn: () => api.get<IntegrationStatus>("/integrations/status") });
  const test = useMutation({
    mutationFn: (which: "anthropic" | "hunter" | "google-places") => api.post<{ ok: boolean; message: string }>(`/integrations/${which}/test`),
    onSuccess: (r) => (r.ok ? toast.success(r.message) : toast.error(r.message)),
    onError: (e) => toast.error(errorMessage(e)),
  });
  const d = status.data;
  return (
    <Card className="xl:col-span-2">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-[15px] font-bold"><PlugZap className="size-4 text-muted-foreground" /> Integrations</CardTitle>
        <CardDescription className="text-xs">Keys are read from <code className="font-mono">.env</code> on the server. Testing a key makes one small API call.</CardDescription>
      </CardHeader>
      <CardContent>
        {status.isPending ? (
          <LoadingRows rows={3} />
        ) : status.isError || !d ? (
          <ErrorState error={status.error} onRetry={() => status.refetch()} className="py-6" />
        ) : (
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            <Status ok={d.database.connected} title="Database" detail={d.database.connected ? "PostgreSQL connected" : (d.database.error ?? "Not connected — check DATABASE_URL")} />
            <Status
              ok={d.anthropic.configured}
              title="Claude"
              detail={d.anthropic.configured ? "Credentials found" : "Set ANTHROPIC_API_KEY in .env, or sign in with: ant auth login"}
              action={d.anthropic.configured && <Button size="xs" variant="outline" onClick={() => test.mutate("anthropic")} disabled={test.isPending}>Test</Button>}
            />
            <Status
              ok={d.hunter.configured}
              title="Hunter"
              detail={d.hunter.configured ? "API key found" : "Set HUNTER_API_KEY to search for businesses"}
              action={d.hunter.configured && <Button size="xs" variant="outline" onClick={() => test.mutate("hunter")} disabled={test.isPending}>Test</Button>}
            />
            <Status
              ok={d.googlePlaces.configured && d.googlePlaces.usedThisMonth < d.googlePlaces.monthlyLimit}
              title="Google Maps"
              detail={
                !d.googlePlaces.configured
                  ? "Optional. Set GOOGLE_PLACES_API_KEY to find businesses on Google Maps, including ones without a website"
                  : `${d.googlePlaces.usedThisMonth} of ${d.googlePlaces.monthlyLimit} searches used this month${d.googlePlaces.usedThisMonth >= d.googlePlaces.monthlyLimit ? " — limit reached, resets on the 1st" : ""}`
              }
              action={d.googlePlaces.configured && <Button size="xs" variant="outline" onClick={() => test.mutate("google-places")} disabled={test.isPending}>Test</Button>}
            />
            <Status ok={d.browser.available} title="Browser" detail={d.browser.available ? "Chromium ready" : (d.browser.error ?? "Install it with: pnpm browsers:install")} />
            <Status ok={d.storage.writable} title="Storage" detail={d.storage.path} mono />
            <Status
              ok={!d.bucket.configured || d.bucket.reachable}
              title="Bucket"
              detail={
                !d.bucket.configured
                  ? "Optional. Files stay on disk only. Set the AWS_* and S3_BUCKET variables to keep them in Neon Object Storage"
                  : d.bucket.reachable
                    ? `Screenshots and reports are kept in "${d.bucket.name}"`
                    : (d.bucket.error ?? "Bucket unreachable")
              }
            />
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function Status({ ok, title, detail, action, mono }: { ok: boolean; title: string; detail: string; action?: ReactNode; mono?: boolean }) {
  return (
    <div className={cn("rounded-xl border p-3", ok ? "border-border" : "border-warn/40 bg-warn/5")}>
      <div className="mb-1 flex items-center justify-between gap-2">
        <span className="flex items-center gap-1.5 text-sm font-semibold">
          {ok ? <CheckCircle2 className="size-4 text-good" /> : <CircleAlert className="size-4 text-warn" />} {title}
        </span>
        {action}
      </div>
      <p className={cn("text-xs break-all text-muted-foreground", mono && "font-mono")}>{detail}</p>
    </div>
  );
}

const FIELD_LABELS: Record<string, string> = {
  aiMaxContentChars: "Max page text sent",
  crawlerMaxPages: "Pages per site",
  crawlerDepth: "Link depth",
  crawlerTimeoutMs: "Page timeout",
  crawlerLinkCheckLimit: "Links to check for breakage",
  screenshotQuality: "JPEG quality",
  screenshotMaxHeight: "Max height",
  storageDir: "Storage folder",
  scoringWeights: "Each scoring weight",
  offeredServices: "Services you offer",
  senderName: "Your name",
  agencyName: "Agency name",
  agencyWebsite: "Your website",
  agencyIntro: "One-line introduction",
};

/** Turns a Zod issue into a sentence that names the field, e.g. "JPEG quality must be at most 95." */
function describeIssue(issue: { code: string; path: PropertyKey[]; message: string; maximum?: unknown; minimum?: unknown } | undefined) {
  if (!issue) return "Check the highlighted values.";
  const key = String(issue.path[0] ?? "");
  const label = FIELD_LABELS[key] ?? key.replace(/([A-Z])/g, " $1").replace(/^./, (c) => c.toUpperCase());
  if (issue.code === "custom") return issue.message;
  if (key === "offeredServices") return "Tick at least one service you offer.";
  if (issue.code === "too_big" && issue.maximum !== undefined) return `${label} must be at most ${String(issue.maximum)}.`;
  if (issue.code === "too_small" && issue.minimum !== undefined) return `${label} must be at least ${String(issue.minimum)}.`;
  return label ? `${label}: ${issue.message}` : issue.message;
}
