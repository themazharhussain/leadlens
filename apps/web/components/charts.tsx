"use client";

import { BarChart3, Table2 } from "lucide-react";
import { type ReactNode, useState } from "react";
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { EmptyState } from "@/components/states";

/**
 * Chart colours, validated for the #111111 card surface with the dataviz palette validator
 * (lightness band, CVD separation, contrast). The brand lime #c7fa3e is too light for chart
 * marks on dark, so marks use a darker step of the same hue.
 */
export const CHART = {
  series: "#86ad22",
  failed: "#c2373e",
  grid: "#242424",
  axis: "#9a9a9a",
  surface: "#111111",
};

const tooltipStyle = {
  contentStyle: { background: "#161616", border: "1px solid #242424", borderRadius: 10, fontSize: 12, color: "#fff" },
  labelStyle: { color: "#c9c9c9", marginBottom: 4 },
  itemStyle: { color: "#fff", padding: 0 },
  cursor: { fill: "rgba(255,255,255,0.04)" },
};

export function ChartCard({ title, description, table, children, empty }: { title: string; description?: string; table: { columns: string[]; rows: (string | number)[][] }; children: ReactNode; empty?: boolean }) {
  const [view, setView] = useState<"chart" | "table">("chart");
  return (
    <Card>
      <CardHeader className="flex flex-row items-start justify-between gap-3">
        <div>
          <CardTitle className="text-[15px] font-bold">{title}</CardTitle>
          {description && <CardDescription className="mt-0.5 text-xs">{description}</CardDescription>}
        </div>
        {!empty && (
          <Button variant="ghost" size="icon-sm" onClick={() => setView(view === "chart" ? "table" : "chart")} aria-label={view === "chart" ? "Show as table" : "Show as chart"} title={view === "chart" ? "Show as table" : "Show as chart"}>
            {view === "chart" ? <Table2 /> : <BarChart3 />}
          </Button>
        )}
      </CardHeader>
      <CardContent>
        {empty ? (
          <EmptyState title="No data yet" description="This fills in once websites have been analysed." className="py-10" />
        ) : view === "chart" ? (
          children
        ) : (
          <div className="max-h-72 overflow-auto rounded-lg border border-border">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-muted text-left text-xs text-muted-foreground">
                <tr>{table.columns.map((c) => <th key={c} className="px-3 py-2 font-medium">{c}</th>)}</tr>
              </thead>
              <tbody>
                {table.rows.map((r, i) => (
                  <tr key={i} className="border-t border-border">
                    {r.map((cell, j) => <td key={j} className={j > 0 ? "px-3 py-1.5 text-right tabular-nums" : "px-3 py-1.5"}>{cell}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

/** Horizontal bars for one measure across categories (single series: no legend). */
export function HBarChart({ data, valueLabel }: { data: { label: string; value: number }[]; valueLabel: string }) {
  const height = Math.max(120, data.length * 30 + 20);
  return (
    <div style={{ height }} role="img" aria-label={`${valueLabel} by category`}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} layout="vertical" margin={{ top: 0, right: 28, bottom: 0, left: 0 }} barCategoryGap={6}>
          <CartesianGrid horizontal={false} stroke={CHART.grid} />
          <XAxis type="number" allowDecimals={false} tick={{ fill: CHART.axis, fontSize: 11 }} axisLine={false} tickLine={false} />
          <YAxis type="category" dataKey="label" width={150} tick={{ fill: "#c9c9c9", fontSize: 12 }} axisLine={false} tickLine={false} />
          <Tooltip {...tooltipStyle} formatter={(v) => [v, valueLabel]} />
          <Bar isAnimationActive={false} dataKey="value" name={valueLabel} fill={CHART.series} radius={[0, 4, 4, 0]} maxBarSize={16} label={{ position: "right", fill: "#c9c9c9", fontSize: 11 }} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

/** Completed vs failed analyses per day: stacked bars with a 2px surface gap between segments. */
export function AnalysesPerDayChart({ data }: { data: { date: string; completed: number; failed: number }[] }) {
  const fmt = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short" });
  const rows = data.map((d) => ({ ...d, label: fmt.format(new Date(d.date)) }));
  return (
    <div className="h-64" role="img" aria-label="Analyses completed and failed per day">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={rows} margin={{ top: 8, right: 4, bottom: 0, left: -18 }}>
          <CartesianGrid vertical={false} stroke={CHART.grid} />
          <XAxis dataKey="label" tick={{ fill: CHART.axis, fontSize: 11 }} axisLine={false} tickLine={false} interval="preserveStartEnd" minTickGap={16} />
          <YAxis allowDecimals={false} tick={{ fill: CHART.axis, fontSize: 11 }} axisLine={false} tickLine={false} />
          <Tooltip {...tooltipStyle} />
          <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 12 }} formatter={(value) => <span style={{ color: "#c9c9c9" }}>{value}</span>} />
          <Bar isAnimationActive={false} dataKey="completed" name="Completed" stackId="a" fill={CHART.series} stroke={CHART.surface} strokeWidth={2} maxBarSize={22} />
          <Bar isAnimationActive={false} dataKey="failed" name="Failed" stackId="a" fill={CHART.failed} stroke={CHART.surface} strokeWidth={2} radius={[4, 4, 0, 0]} maxBarSize={22} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
