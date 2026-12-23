import { Injectable } from "@nestjs/common";
import { ISSUE_CATEGORY_LABELS, LEAD_PRIORITY_LABELS, SERVICE_LABELS, TECH_CATEGORIES, TECH_CATEGORY_LABELS, type AnalysisDetail, type BusinessDetail, type DetectedTechnology } from "@leadlens/shared";
import fs from "node:fs/promises";
import { PrismaService } from "../../common/prisma.service.js";
import { StorageService } from "../../common/storage.service.js";
import { AnalysisService } from "../analysis/analysis.service.js";
import { BusinessesService } from "../businesses/businesses.service.js";

export interface BusinessReport {
  generatedAt: string;
  business: BusinessDetail;
  analysis: AnalysisDetail;
}

const esc = (s: unknown) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const safeHref = (u: string | null | undefined) => (u && /^https?:\/\//i.test(u) ? esc(u) : "#");

@Injectable()
export class ReportsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly analyses: AnalysisService,
    private readonly businesses: BusinessesService,
    private readonly storage: StorageService,
  ) {}

  async build(analysisId: string): Promise<BusinessReport> {
    const analysis = await this.analyses.detail(analysisId);
    const business = await this.businesses.detail(analysis.businessId);
    return { generatedAt: new Date().toISOString(), business, analysis };
  }

  /** Writes the report to storage/reports/{businessId}/{analysisId}.{ext} and returns its contents. */
  async export(analysisId: string, format: "html" | "md" | "json") {
    const report = await this.build(analysisId);
    const body = format === "json" ? JSON.stringify(report, null, 2) : format === "md" ? this.markdown(report) : await this.html(report);
    const target = await this.storage.reportPath(report.business.id, analysisId, format);
    await fs.writeFile(target.absolute, body, "utf8");
    await this.storage.persist(target.relative);
    const slug = report.business.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "business";
    return { body, filename: `${slug}-report-${analysisId.slice(-6)}.${format}`, savedTo: target.relative };
  }

  markdown(r: BusinessReport): string {
    const { business: b, analysis: a } = r;
    const s = a.crawlSummary;
    const lines: string[] = [];
    lines.push(`# Website report: ${b.name}`, "", `Generated ${r.generatedAt.slice(0, 16).replace("T", " ")} UTC · Analysis ${a.id}`, "");
    lines.push("## 1. Business overview", "");
    lines.push(`- Website: ${b.websiteUrl ?? "none on record"}`, `- Industry: ${b.industry ?? "—"}`, `- Location: ${[b.city, b.country].filter(Boolean).join(", ") || b.location || "—"}`, `- Status: ${b.status}`);
    if (b.description) lines.push("", b.description);
    lines.push("", "## 2. Website overview", "");
    if (s) {
      lines.push(`- Final URL: ${s.finalUrl ?? "—"}`, `- Reachable: ${s.reachable ? "yes" : "no"}`, `- HTTPS: ${s.https ? "yes" : "no"}`, `- Pages inspected: ${a.pagesCrawled}`);
      if (s.timing) lines.push(`- Load (one measurement): ${s.timing.loadMs ?? "—"} ms, ${s.timing.requestCount} requests, ${Math.round(s.timing.transferBytes / 1024)} KB`);
      if (s.techStack?.length) {
        lines.push("- Built with:");
        for (const [category, items] of groupStack(s.techStack)) lines.push(`  - ${category}: ${items.join(", ")}`);
      } else if (s.technologies.length) lines.push(`- Technology: ${s.technologies.join(", ")}`);
      if (s.error) lines.push(`- Note: ${s.error}`);
    } else lines.push("No website to inspect.");
    lines.push("", "## 3. Screenshots", "", a.screenshots.length ? a.screenshots.map((x) => `- ${x.kind}: ${x.url} (${x.width}×${x.height})`).join("\n") : "None captured.");
    const assessments: [string, string | undefined][] = [
      ["4. Design assessment", a.aiAssessment?.design],
      ["5. Technical assessment", a.aiAssessment?.technical],
      ["6. Mobile assessment", a.aiAssessment?.mobile],
      ["7. Functionality assessment", a.aiAssessment?.functionality],
    ];
    for (const [title, text] of assessments) lines.push("", `## ${title}`, "", text ?? "No AI assessment for this analysis (rule-based checks only).");
    lines.push("", "## 8. Identified problems", "");
    for (const i of a.issues) {
      lines.push(`### ${i.title} (${i.severity.toLowerCase()}, ${ISSUE_CATEGORY_LABELS[i.category]})`, "", i.description, "", `- Evidence: ${i.evidence}`, `- Evidence URL: ${i.evidenceUrl ?? "—"}`, `- Recommendation: ${i.recommendation}`, `- Source: ${i.source === "AI" ? "Claude" : "rule check"}, confidence ${Math.round(i.confidence * 100)}%`, "");
    }
    if (!a.issues.length) lines.push("No problems found.");
    lines.push("", "## 9. Opportunities", "");
    for (const o of a.opportunities) lines.push(`- **${SERVICE_LABELS[o.service]}** (${o.priority.toLowerCase()}): ${o.problem}. ${o.benefit}`);
    if (!a.opportunities.length) lines.push("None.");
    lines.push("", "## 10. Recommended services", "", [...new Set(a.opportunities.map((o) => SERVICE_LABELS[o.service]))].join(", ") || "None.");
    lines.push("", "## 11. Lead score", "");
    if (a.leadScore) {
      lines.push(`**${a.leadScore.total}/100 · ${LEAD_PRIORITY_LABELS[a.leadScore.priority]}**`, "");
      for (const c of a.leadScore.breakdown) lines.push(`- ${c.label}: ${c.points}/${c.max} (${c.reasons.join("; ")})`);
    } else lines.push("Not scored.");
    lines.push("", "## 12. Contact information", "", `- Email: ${b.email ?? "—"}`, `- Phone: ${b.phone ?? "—"}`);
    for (const [k, v] of Object.entries(b.socialProfiles ?? {})) lines.push(`- ${k}: ${v}`);
    lines.push("", "## 13. Evidence and source URLs", "", ...a.pages.map((p) => `- ${p.url} (HTTP ${p.httpStatus ?? "—"})`));
    if (b.sourceUrl) lines.push(`- Discovery source: ${b.sourceUrl}`);
    return lines.join("\n") + "\n";
  }

  async html(r: BusinessReport): Promise<string> {
    const { business: b, analysis: a } = r;
    const s = a.crawlSummary;
    const shots: string[] = [];
    let missingShots = 0;
    for (const shot of a.screenshots.filter((x) => x.kind !== "PAGE")) {
      try {
        const row = await this.prisma.screenshot.findUnique({ where: { id: shot.id } });
        const data = await this.storage.read(row!.filePath);
        shots.push(`<figure><img alt="${esc(shot.kind)} screenshot of ${esc(shot.url)}" src="data:image/jpeg;base64,${data.toString("base64")}"><figcaption>${esc(shot.kind === "MOBILE" ? "Mobile (390px)" : "Desktop (1366px)")} · ${esc(shot.url)}</figcaption></figure>`);
      } catch {
        missingShots++; // file missing from storage: skip it, but say so below
      }
    }
    const section = (n: number, title: string, inner: string) => `<section><h2><span>${n}</span>${esc(title)}</h2>${inner}</section>`;
    const para = (t: string | undefined) => `<p>${t ? esc(t) : '<span class="muted">No AI assessment for this analysis (rule-based checks only).</span>'}</p>`;
    const sev = { CRITICAL: "#f5383e", HIGH: "#f5383e", MEDIUM: "#f0b429", LOW: "#9a9a9a" } as const;

    return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Website report · ${esc(b.name)}</title>
<style>
:root{--bg:#000;--surface:#1c1d1e;--border:#2f3235;--text:#fff;--text2:#c8ccd0;--muted:#9aa0a5;--accent:#5fd0e0}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--text);font:15px/1.6 'Hanken Grotesk',system-ui,-apple-system,Segoe UI,sans-serif}
main{max-width:920px;margin:0 auto;padding:48px 24px}h1{font-weight:300;font-size:40px;letter-spacing:-.015em;margin:8px 0 4px}
.eyebrow{font:12px ui-monospace,monospace;letter-spacing:.12em;text-transform:uppercase;color:var(--accent)}
h2{font-size:18px;margin:0 0 12px;display:flex;gap:10px;align-items:center}h2 span{font:12px ui-monospace,monospace;color:var(--muted)}
section{border:1px solid var(--border);background:var(--surface);border-radius:22px;padding:20px 22px;margin:16px 0}
p,li{color:var(--text2)}.muted{color:var(--muted)}a{color:var(--accent)}dl{display:grid;grid-template-columns:180px 1fr;gap:6px 16px;margin:0}dt{color:var(--muted)}dd{margin:0}
.issue{border-top:1px solid var(--border);padding:12px 0}.issue:first-of-type{border-top:0}.tag{display:inline-block;font-size:12px;border:1px solid var(--border);border-radius:5px;padding:1px 8px;margin-right:6px;color:var(--text2)}
.score{font-size:52px;font-weight:300;letter-spacing:-.03em}.bar{height:6px;background:#2d3032;border-radius:9px;overflow:hidden}.bar i{display:block;height:100%;background:var(--accent)}
figure{margin:0 0 16px}img{max-width:100%;border:1px solid var(--border);border-radius:10px}figcaption{font-size:12px;color:var(--muted)}
footer{color:var(--muted);font-size:12px;text-align:center;margin-top:32px}
@media print{body{background:#fff;color:#000}section{background:#fff;border-color:#ddd}p,li,dd{color:#222}}
</style></head><body><main>
<div class="eyebrow">LeadLens website report</div><h1>${esc(b.name)}</h1>
<p class="muted">Generated ${esc(r.generatedAt.slice(0, 16).replace("T", " "))} UTC · analysis ${esc(a.id)}${a.aiModel ? ` · reviewed by ${esc(a.aiModel)}` : ""}</p>
${section(1, "Business overview", `<dl><dt>Website</dt><dd>${b.websiteUrl ? `<a href="${safeHref(b.websiteUrl)}">${esc(b.websiteUrl)}</a>` : "None on record"}</dd><dt>Industry</dt><dd>${esc(b.industry ?? "—")}</dd><dt>Location</dt><dd>${esc([b.city, b.country].filter(Boolean).join(", ") || b.location || "—")}</dd><dt>Status</dt><dd>${esc(b.status)}</dd></dl>${b.description ? `<p>${esc(b.description)}</p>` : ""}`)}
${section(2, "Website overview", s ? `<dl><dt>Final URL</dt><dd>${esc(s.finalUrl ?? "—")}</dd><dt>Reachable</dt><dd>${s.reachable ? "Yes" : "No"}</dd><dt>HTTPS</dt><dd>${s.https ? "Yes" : "No"}</dd><dt>Pages inspected</dt><dd>${a.pagesCrawled}</dd>${s.timing ? `<dt>Load (one run)</dt><dd>${s.timing.loadMs ?? "—"} ms · ${s.timing.requestCount} requests · ${Math.round(s.timing.transferBytes / 1024)} KB</dd>` : ""}${s.mobile ? `<dt>Mobile</dt><dd>${s.mobile.hasViewportMeta ? "Viewport tag present" : "No viewport tag"} · ${s.mobile.horizontalOverflowPx}px sideways overflow</dd>` : ""}${s.techStack?.length ? groupStack(s.techStack).map(([category, items]) => `<dt>${esc(category)}</dt><dd>${esc(items.join(", "))}</dd>`).join("") : `<dt>Technology</dt><dd>${esc(s.technologies.join(", ") || "—")}</dd>`}</dl>${s.error ? `<p class="muted">${esc(s.error)}</p>` : ""}` : `<p class="muted">No website to inspect.</p>`)}
${section(3, "Screenshots", shots.join("") + (missingShots ? `<p class="muted">${missingShots} screenshot file${missingShots === 1 ? " is" : "s are"} missing from storage.</p>` : shots.length ? "" : '<p class="muted">None captured.</p>'))}
${section(4, "Design assessment", para(a.aiAssessment?.design))}
${section(5, "Technical assessment", para(a.aiAssessment?.technical))}
${section(6, "Mobile assessment", para(a.aiAssessment?.mobile))}
${section(7, "Functionality assessment", para(a.aiAssessment?.functionality))}
${section(8, "Identified problems", a.issues.map((i) => `<div class="issue"><strong>${esc(i.title)}</strong><div><span class="tag" style="border-color:${sev[i.severity]};color:${sev[i.severity]}">${esc(i.severity.toLowerCase())}</span><span class="tag">${esc(ISSUE_CATEGORY_LABELS[i.category])}</span><span class="tag">${i.source === "AI" ? "Claude" : "Rule check"} · ${Math.round(i.confidence * 100)}%</span></div><p>${esc(i.description)}</p><p><strong>Evidence:</strong> ${esc(i.evidence)}${i.evidenceUrl ? ` (<a href="${safeHref(i.evidenceUrl)}">${esc(i.evidenceUrl)}</a>)` : ""}</p><p><strong>Recommendation:</strong> ${esc(i.recommendation)}</p></div>`).join("") || '<p class="muted">No problems found.</p>')}
${section(9, "Opportunities", a.opportunities.length ? `<ul>${a.opportunities.map((o) => `<li><strong>${esc(SERVICE_LABELS[o.service])}</strong> (${esc(o.priority.toLowerCase())} priority): ${esc(o.problem)}. ${esc(o.benefit)}</li>`).join("")}</ul>` : '<p class="muted">None.</p>')}
${section(10, "Recommended services", `<p>${esc([...new Set(a.opportunities.map((o) => SERVICE_LABELS[o.service]))].join(", ") || "None")}</p>`)}
${section(11, "Lead score", a.leadScore ? `<div class="score">${a.leadScore.total}<span class="muted" style="font-size:18px">/100 · ${esc(LEAD_PRIORITY_LABELS[a.leadScore.priority])}</span></div>${a.leadScore.breakdown.map((c) => `<p><strong>${esc(c.label)}</strong> ${c.points}/${c.max}<span class="bar"><i style="width:${c.max ? Math.round((c.points / c.max) * 100) : 0}%"></i></span><span class="muted">${esc(c.reasons.join(" · "))}</span></p>`).join("")}` : '<p class="muted">Not scored.</p>')}
${section(12, "Contact information", `<dl><dt>Email</dt><dd>${esc(b.email ?? "—")}</dd><dt>Phone</dt><dd>${esc(b.phone ?? "—")}</dd>${Object.entries(b.socialProfiles ?? {}).map(([k, v]) => `<dt>${esc(k)}</dt><dd><a href="${safeHref(v)}">${esc(v)}</a></dd>`).join("")}</dl>`)}
${section(13, "Evidence and source URLs", `<ul>${a.pages.map((p) => `<li><a href="${safeHref(p.url)}">${esc(p.url)}</a> <span class="muted">HTTP ${p.httpStatus ?? "—"}</span></li>`).join("")}${b.sourceUrl ? `<li>Discovery source: ${esc(b.sourceUrl)}</li>` : ""}</ul>`)}
<footer>Generated by LeadLens</footer>
</main></body></html>`;
  }
}

/** Detected technologies grouped by category label, in category order: [["CMS", ["WordPress 6.4"]], ...]. */
function groupStack(stack: DetectedTechnology[]): [string, string[]][] {
  const groups = new Map<string, string[]>();
  for (const category of TECH_CATEGORIES) {
    const items = stack.filter((t) => t.category === category).map((t) => (t.version ? `${t.name} ${t.version}` : t.name));
    if (items.length) groups.set(TECH_CATEGORY_LABELS[category], items);
  }
  return [...groups];
}
