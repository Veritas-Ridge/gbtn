"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ResponsiveContainer, LineChart, Line, YAxis } from "recharts";
import type { FpaReport, FpaLine, FpaKpi } from "@/lib/financials/fpa";
import { money, percent } from "@/lib/financials/metrics";

const NAVY = "var(--color-navy-2)";
/** What fits on a laptop without scrolling. Older months are one click away. */
const RECENT = 12;

const short = (label: string) => label.split(" ")[0];
/** The year, under the first column and each January, so two Junes can't be mixed up. */
const yearMark = (months: string[], i: number) => (i === 0 || short(months[i]) === "Jan" ? months[i].split(" ")[1] ?? "" : "");

function Spark({ data, color = NAVY }: { data: (number | null)[]; color?: string }) {
  const rows = data.map((v, i) => ({ i, v }));
  const nums = data.filter((v): v is number => v != null);
  if (nums.length < 2) return <div className="h-7" />;
  const min = Math.min(...nums);
  const max = Math.max(...nums);
  return (
    <div className="h-7 w-20">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={rows} margin={{ top: 3, bottom: 3, left: 0, right: 0 }}>
          <YAxis hide domain={[min, max]} />
          <Line
            type="monotone"
            dataKey="v"
            stroke={color}
            strokeWidth={1.6}
            dot={false}
            isAnimationActive={false}
            connectNulls
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

function KpiCard({ kpi, series, tone }: { kpi: string; series: (number | null)[]; tone: "value" | "growth" }) {
  const latest = [...series].reverse().find((v) => v != null) ?? null;
  const color = tone === "growth" && latest != null && latest < 0 ? "var(--color-watch)" : NAVY;
  return (
    <div className="rounded-2xl border border-line bg-white p-5 ring-soft">
      <p className="text-xs font-semibold text-caption">{kpi}</p>
      <div className="mt-2 flex flex-wrap items-end justify-between gap-x-3 gap-y-1">
        <p className="text-2xl font-bold tracking-tight" style={{ color }}>
          {latest == null ? "—" : `${latest > 0 && tone === "growth" ? "+" : ""}${percent(latest)}`}
        </p>
        <Spark data={series} color={color} />
      </div>
    </div>
  );
}

/** The line names stay put while the months slide under them. */
const STICK = "sticky left-0 z-[1] min-w-32 bg-white pl-5 pr-3";

// One % (or $) matrix: SG&A or COGS by month, largest lines first, current
// month emphasized, a per-row trend, and a Total row that ties to the P&L.
function RatioTable({
  title,
  caption,
  lines,
  months,
  revenue,
  mode,
  totalLabel,
}: {
  title: string;
  caption: string;
  lines: FpaLine[];
  months: string[];
  revenue: number[];
  mode: "pct" | "dollars";
  totalLabel: string;
}) {
  const lastIdx = months.length - 1;
  // Start at the newest month. On a phone the older ones are a swipe back.
  const scroller = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (scroller.current) scroller.current.scrollLeft = scroller.current.scrollWidth;
  }, [months.length]);
  const cell = (line: FpaLine, i: number) =>
    mode === "pct" ? percent(line.pctByMonth[i]) : money(line.byMonth[i]);

  // Column totals (the P&L subtotal for this group) + its % of revenue.
  const colTotal = months.map((_, i) => lines.reduce((t, l) => t + l.byMonth[i], 0));
  const grand = colTotal.reduce((t, v) => t + v, 0);
  const totalRev = revenue.reduce((t, v) => t + v, 0);
  const totalCell = (i: number) =>
    mode === "pct"
      ? percent(revenue[i] ? (colTotal[i] / revenue[i]) * 100 : null)
      : money(colTotal[i]);

  return (
    <section className="rounded-2xl border border-line bg-white ring-soft">
      <div className="flex items-baseline justify-between px-5 pt-5">
        <h3 className="text-sm font-bold text-ink">{title}</h3>
        <p className="text-xs text-caption">{caption}</p>
      </div>
      <div ref={scroller} className="mt-3 overflow-x-auto">
        <table className="w-full min-w-[60rem] border-collapse text-sm">
          <thead>
            <tr className="border-b border-line text-xs text-caption">
              <th className={`${STICK} py-2 text-left align-bottom font-semibold`}>Line</th>
              {months.map((m, i) => (
                <th
                  key={m}
                  className={`px-2.5 py-2 text-right align-bottom font-semibold ${i === lastIdx ? "text-ink" : ""}`}
                >
                  {yearMark(months, i) ? <span className="block font-normal">{yearMark(months, i)}</span> : null}
                  {short(m)}
                </th>
              ))}
              <th className="px-2.5 py-2 text-center align-bottom font-semibold">Trend</th>
              <th className="px-4 py-2 text-right align-bottom font-semibold">{months.length > 1 ? `${months.length} months` : "Total"}</th>
            </tr>
          </thead>
          <tbody>
            {lines.map((line) => (
              <tr key={line.label} className="border-b border-line/60">
                <td className={`${STICK} py-2 text-left font-medium text-ink`}>{line.label}</td>
                {months.map((m, i) => (
                  <td
                    key={m}
                    className={`px-2.5 py-2 text-right tabular-nums ${
                      i === lastIdx ? "font-semibold text-ink" : "text-muted"
                    } ${line.byMonth[i] < 0 ? "text-loss" : ""}`}
                  >
                    {cell(line, i)}
                  </td>
                ))}
                <td className="px-3 py-1 align-middle">
                  <div className="flex justify-center">
                    <Spark data={mode === "pct" ? line.pctByMonth : line.byMonth} />
                  </div>
                </td>
                <td className="px-4 py-2 text-right font-semibold tabular-nums text-ink">
                  {mode === "pct" ? percent(line.totalPct) : money(line.total)}
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="border-t-2 border-line font-semibold text-ink">
              <td className={`${STICK} py-2.5 text-left`}>{totalLabel}</td>
              {months.map((m, i) => (
                <td
                  key={m}
                  className={`px-2.5 py-2.5 text-right tabular-nums ${i === lastIdx ? "text-ink" : "text-muted"}`}
                >
                  {totalCell(i)}
                </td>
              ))}
              <td />
              <td className="px-4 py-2.5 text-right tabular-nums">
                {mode === "pct" ? percent(totalRev ? (grand / totalRev) * 100 : null) : money(grand)}
              </td>
            </tr>
          </tfoot>
        </table>
      </div>
    </section>
  );
}

export function FpaDashboard({ report }: { report: FpaReport }) {
  const [mode, setMode] = useState<"pct" | "dollars">("pct");

  const [all, setAll] = useState(false);
  const from = all ? 0 : Math.max(0, report.months.length - RECENT);

  const shown = report.months.slice(from);
  const monthLabels = shown.map((m) => m.label);
  const revenue = shown.map((m) => m.revenue);
  const kpis = useMemo(() => report.kpis.slice(from), [report.kpis, from]);
  // Totals follow the months on screen. Every value is added with its sign.
  const inView = useMemo(() => {
    const rev = report.months.slice(from).reduce((t, m) => t + m.revenue, 0);
    const cut = (lines: FpaLine[]) =>
      lines
        .map((l) => {
          const byMonth = l.byMonth.slice(from);
          const total = byMonth.reduce((t, v) => t + v, 0);
          return { ...l, byMonth, pctByMonth: l.pctByMonth.slice(from), total, totalPct: rev ? (total / rev) * 100 : null };
        })
        // A line that only had activity in older months would be a row of zeros.
        .filter((l) => l.byMonth.some((v) => v !== 0))
        .sort((a, b) => b.total - a.total);
    return { sga: cut(report.sga), cogs: cut(report.cogs) };
  }, [report, from]);

  const series = useMemo(
    () => ({
      gm: kpis.map((k: FpaKpi) => k.grossMargin),
      ebitda: kpis.map((k: FpaKpi) => k.ebitdaMargin),
      opex: kpis.map((k: FpaKpi) => k.opexRatio),
      growth: kpis.map((k: FpaKpi) => k.revenueGrowth),
    }),
    [kpis]
  );

  const first = shown[0]?.label;
  const last = report.latest;
  const window = first && last ? (first === last ? first : `${first} to ${last}`) : "";

  // Top movers worth a callout: material dollar swings only.
  const movers = report.movers.filter((m) => Math.abs(m.deltaDollars) >= 1000).slice(0, 8);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-wrap items-baseline gap-x-4">
          <h2 className="text-lg font-bold text-ink">{window}</h2>
          {report.months.length > RECENT ? (
            <button type="button" onClick={() => setAll(!all)} className="text-sm font-semibold text-steel hover:underline">
              {all ? `Show the last ${RECENT} months` : `Show all ${report.months.length} months`}
            </button>
          ) : null}
        </div>
        <div className="inline-flex rounded-lg border border-line bg-white p-0.5 text-xs font-semibold ring-soft">
          {(["pct", "dollars"] as const).map((m) => (
            <button
              key={m}
              type="button"
              aria-pressed={mode === m}
              onClick={() => setMode(m)}
              className={`rounded-md px-3 py-1.5 pointer-coarse:min-h-10 transition-colors ${
                mode === m ? "bg-ink text-white" : "text-muted hover:text-ink"
              }`}
            >
              {m === "pct" ? "% of revenue" : "Dollars"}
            </button>
          ))}
        </div>
      </div>

      {/* Trend KPIs */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <KpiCard kpi="Gross margin" series={series.gm} tone="value" />
        <KpiCard kpi="EBITDA margin" series={series.ebitda} tone="value" />
        <KpiCard kpi="Overhead, % of revenue" series={series.opex} tone="value" />
        <KpiCard kpi="Revenue, month over month" series={series.growth} tone="growth" />
      </div>

      {/* MoM variance */}
      {movers.length > 0 && report.prior ? (
        <section className="rounded-2xl border border-line bg-white ring-soft">
          <div className="flex items-baseline justify-between px-5 pt-5">
            <h3 className="text-sm font-bold text-ink">
              What moved in {report.latest}, compared with {report.prior}
            </h3>
            <p className="text-xs text-caption">Biggest changes first. Points are the change in share of revenue.</p>
          </div>
          <ul className="mt-3 divide-y divide-line/60">
            {movers.map((m) => {
              // These are expenses: more spend needs a look (amber), less is green.
              const worse = m.deltaDollars > 0;
              return (
                <li key={`${m.group}:${m.label}`} className="flex items-center gap-4 px-5 py-2.5">
                  <span
                    className={`rounded px-1.5 py-0.5 text-2xs font-semibold ${
                      m.group === "SG&A" ? "bg-brand-50 text-brand-700" : "bg-paper-tint text-muted"
                    }`}
                  >
                    {m.group === "SG&A" ? "Overhead" : "Job costs"}
                  </span>
                  <span className="flex-1 truncate text-sm font-medium text-ink">{m.label}</span>
                  <span className="hidden w-40 text-right text-xs text-muted sm:block">
                    {percent(m.prevPct)} → <span className="font-semibold text-ink">{percent(m.currPct)}</span>
                  </span>
                  <span className={`w-24 text-right text-sm font-semibold tabular-nums ${worse ? "text-watch" : "text-profit"}`}>
                    {worse ? "+" : "−"}
                    {money(Math.abs(m.deltaDollars))}
                  </span>
                  <span className={`w-20 text-right text-xs tabular-nums text-muted`}>
                    {m.deltaBps == null
                      ? "—"
                      : Math.abs(m.deltaBps) < 5
                        ? "No change"
                        : `${m.deltaBps > 0 ? "+" : "−"}${(Math.abs(m.deltaBps) / 100).toFixed(1)} pts`}
                  </span>
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}

      {/* SG&A */}
      <RatioTable
        title="Overhead, line by line"
        caption={mode === "pct" ? "% of revenue by month" : "Dollars by month"}
        lines={inView.sga}
        months={monthLabels}
        revenue={revenue}
        mode={mode}
        totalLabel="Total overhead"
      />

      {/* COGS */}
      <RatioTable
        title="Job costs, line by line"
        caption={mode === "pct" ? "% of revenue by month" : "Dollars by month"}
        lines={inView.cogs}
        months={monthLabels}
        revenue={revenue}
        mode={mode}
        totalLabel="Total job costs"
      />

      <p className="max-w-[70ch] text-xs leading-relaxed text-caption">
        Each percentage is that line divided by the month&apos;s net revenue. A negative amount in red is a credit, such as a
        refund. Overhead is SG&A and job costs are COGS, and both totals match your P&L.
      </p>
    </div>
  );
}
