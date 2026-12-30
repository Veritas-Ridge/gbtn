"use client";

import { useMemo, useState } from "react";
import type { Period } from "@/lib/financials/metrics";
import { analyze, type Severity } from "@/lib/financials/analysis";
import { summarizeRange } from "@/lib/financials/compare";
import { RevenueMargin } from "@/components/portal/financials/revenue-margin";
import { ScoreTiles } from "@/components/portal/score-tiles";

const SEV_STYLES: Record<Severity, { dot: string; ring: string; chip: string }> = {
  critical: { dot: "bg-loss", ring: "border-loss/30", chip: "bg-loss-tint text-loss" },
  warn: { dot: "bg-watch", ring: "border-watch/30", chip: "bg-watch-tint text-watch" },
  good: { dot: "bg-profit", ring: "border-profit/30", chip: "bg-profit-tint text-profit" },
};

type RangeKind = "ytd" | "last" | "custom";

export function FinancialDashboard({ periods }: { periods: Period[] }) {
  const n = periods.length;
  const lastIdx = n - 1;

  // Year of the most recent period drives the YTD window.
  const latestYear = useMemo(() => {
    const end = periods[lastIdx]?.periodEnd;
    return end ? end.slice(0, 4) : null;
  }, [periods, lastIdx]);

  const ytdStart = useMemo(() => {
    if (latestYear == null) return 0;
    const i = periods.findIndex((p) => (p.periodEnd ?? "").slice(0, 4) === latestYear);
    return i < 0 ? 0 : i;
  }, [periods, latestYear]);

  const [kind, setKind] = useState<RangeKind>("ytd");
  const [fromIdx, setFromIdx] = useState(ytdStart);
  const [toIdx, setToIdx] = useState(lastIdx);

  // Resolve the selected window to [start, end] indices.
  const [start, end] =
    kind === "last"
      ? [lastIdx, lastIdx]
      : kind === "ytd"
        ? [ytdStart, lastIdx]
        : [Math.min(fromIdx, toIdx), Math.max(fromIdx, toIdx)];

  const summary = useMemo(() => summarizeRange(periods, start, end), [periods, start, end]);
  const { current, baseline } = summary;
  // Trend findings use the same earlier months as the tiles, so they can't disagree.
  const findings = useMemo(() => analyze(baseline ? [baseline, current] : [current]), [baseline, current]);

  const improvements = findings.filter((f) => f.severity !== "good");
  const strengths = findings.filter((f) => f.severity === "good");

  // The trend chart always shows the full monthly history for context.
  const chartData = periods.map((p) => ({
    label: p.label,
    revenue: p.pl?.revenue ?? null,
    grossMargin: p.pl?.grossMargin ?? null,
    ebitdaMargin: p.pl?.ebitdaMargin ?? null,
  }));
  const hasPlSeries = chartData.some((d) => d.revenue != null);

  const segBtn = (active: boolean) =>
    `min-h-11 rounded-md px-3 text-sm font-semibold sm:min-h-8 transition-colors ${
      active ? "bg-ink text-cream" : "text-muted hover:text-ink"
    }`;
  const selectCls =
    "field";

  return (
    <div className="space-y-6">
      {/* Range selector */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div aria-live="polite">
          <h2 className="text-xl font-bold text-ink">{summary.label}</h2>
          <p className="mt-0.5 text-sm text-muted">
            {summary.comparedWith
              ? `Compared with ${summary.comparedWith}`
              : "There aren't enough earlier months loaded to compare with."}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <div className="inline-flex rounded-lg border border-line bg-white p-1 ring-soft">
            <button type="button" aria-pressed={kind === "ytd"} onClick={() => setKind("ytd")} className={segBtn(kind === "ytd")}>
              This year
            </button>
            <button type="button" aria-pressed={kind === "last"} onClick={() => setKind("last")} className={segBtn(kind === "last")}>
              Last month
            </button>
            <button type="button" aria-pressed={kind === "custom"} onClick={() => setKind("custom")} className={segBtn(kind === "custom")}>
              Custom
            </button>
          </div>
          {kind === "custom" && (
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={fromIdx}
                onChange={(e) => setFromIdx(Number(e.target.value))}
                className={selectCls}
                aria-label="From month"
              >
                {periods.map((p, i) => (
                  <option key={p.label} value={i}>
                    {p.label}
                  </option>
                ))}
              </select>
              <span className="text-sm text-muted">to</span>
              <select
                value={toIdx}
                onChange={(e) => setToIdx(Number(e.target.value))}
                className={selectCls}
                aria-label="To month"
              >
                {periods.map((p, i) => (
                  <option key={p.label} value={i}>
                    {p.label}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>
      </div>

      <div>
        <ScoreTiles tiles={summary.tiles} columns={3} />
        {summary.balanceAsOf && start !== end ? (
          <p className="mt-3 text-sm text-muted">
            Cash, current ratio and equity are from the end of {summary.balanceAsOf}.
          </p>
        ) : null}
      </div>

      {/* Trend chart */}
      {hasPlSeries && (
        <div className="rounded-2xl border border-line bg-white p-5 ring-soft">
          <h3 className="text-base font-bold text-ink">Revenue and margin by month</h3>
          <div className="mt-4"><RevenueMargin months={chartData} limit={18} /></div>
        </div>
      )}

      {/* Top areas for improvement */}
      <div>
        <h3 className="text-lg font-bold tracking-tight text-ink">
          Top areas for improvement
        </h3>
        {improvements.length === 0 ? (
          <p className="mt-3 rounded-2xl border border-profit/30 bg-profit-tint/50 p-5 text-sm text-ink/80">
            Nothing flagged against our benchmarks for {summary.label}. The
            numbers look healthy. Keep the cadence and protect what&apos;s working.
          </p>
        ) : (
          <div className="mt-4 grid gap-4 md:grid-cols-2">
            {improvements.map((f) => {
              const s = SEV_STYLES[f.severity];
              return (
                <div key={f.id} className={`rounded-2xl border bg-white p-5 ring-soft ${s.ring}`}>
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-2">
                      <span className={`h-2 w-2 rounded-full ${s.dot}`} />
                      <h4 className="text-sm font-bold text-ink">{f.title}</h4>
                    </div>
                    <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-2xs font-semibold ${s.chip}`}>
                      {f.lever}
                    </span>
                  </div>
                  <div className="mt-3 flex gap-6 text-sm">
                    <div>
                      <p className="text-xs text-caption">Current</p>
                      <p className="font-bold text-ink">{f.current}</p>
                    </div>
                    <div>
                      <p className="text-xs text-caption">Target</p>
                      <p className="font-bold text-ink">{f.target}</p>
                    </div>
                  </div>
                  <p className="mt-3 text-sm leading-relaxed text-muted">{f.body}</p>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Strengths */}
      {strengths.length > 0 && (
        <div>
          <h3 className="text-base font-bold tracking-tight text-ink">What&apos;s working</h3>
          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {strengths.map((f) => (
              <div key={f.id} className="rounded-xl border border-profit/30 bg-profit-tint/40 p-4">
                <div className="flex items-center gap-2">
                  <span className="h-2 w-2 rounded-full bg-profit" />
                  <p className="text-sm font-semibold text-ink">{f.title}</p>
                </div>
                <p className="mt-1 text-sm text-muted">
                  {f.current} <span className="text-caption">vs {f.target}</span>
                </p>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
