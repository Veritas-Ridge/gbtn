"use client";

import {
  ResponsiveContainer,
  ComposedChart,
  BarChart,
  Bar,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  Legend,
} from "recharts";
import type { BridgeReport } from "@/lib/briefing/bridge";
import { money } from "@/lib/financials/metrics";
import { MUTED, NAVY, STEEL, TAUPE, Panel, moneyFmt, short, thousands, tipStyle } from "./chart-bits";

/** The charts for a client that sells, schedules and installs orders (RFMS today). */
export function OrdersPanels({ report, opsAsOf }: { report: BridgeReport; opsAsOf: string | null }) {
  const { months, forward, latest } = report;

  const flowData = months.map((m) => ({
    name: short(m.label),
    booked: m.booked,
    installed: m.installed,
    recognized: m.recognized ?? 0,
  }));

  const marginData = months.map((m) => ({
    name: short(m.label),
    installed: m.installed,
    gm: m.grossMargin,
  }));

  const cashData = latest
    ? [
        { name: "Backlog", value: report.backlog, fill: STEEL },
        { name: "Cust. deposits", value: latest.deposits ?? 0, fill: NAVY },
        { name: "CWIP", value: latest.cwip ?? 0, fill: TAUPE },
      ]
    : [];

  return (
    <>
      {/* 1. Booked vs installed vs recognized */}
      <Panel title="Booked → installed → recognized" caption="what was sold, delivered, and put on the books, by month">
        <div className="h-72 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={flowData} margin={{ top: 8, right: 8, bottom: 4, left: 8 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#eee7db" vertical={false} />
              <XAxis dataKey="name" tick={{ fontSize: 11, fill: MUTED }} axisLine={false} tickLine={false} />
              <YAxis tickFormatter={thousands} tick={{ fontSize: 11, fill: MUTED }} axisLine={false} tickLine={false} width={44} />
              <Tooltip contentStyle={tipStyle} formatter={moneyFmt} />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              <Bar dataKey="booked" name="Booked (sold)" fill={NAVY} radius={[3, 3, 0, 0]} maxBarSize={22} />
              <Bar dataKey="installed" name="Installed" fill={STEEL} radius={[3, 3, 0, 0]} maxBarSize={22} />
              <Line dataKey="recognized" name="Recognized (P&L)" stroke={TAUPE} strokeWidth={2.2} dot={{ r: 3 }} />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
        <p className="mt-2 text-[11.5px] leading-relaxed text-caption">
          Booked is RFMS order value by order date; installed is order value by install date; recognized is P&L
          revenue. Installed tracking recognized within ~10% is what makes the install schedule a usable revenue signal.
        </p>
      </Panel>

      {/* 2. Backlog / forward coverage */}
      {forward.length > 0 ? (
        <Panel title="Backlog → forward coverage" caption={`installs scheduled after ${opsAsOf ?? "today"}`}>
          <div className="h-56 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={forward.map((f) => ({ name: short(f.label), installed: f.installed }))} margin={{ top: 8, right: 8, bottom: 4, left: 8 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#eee7db" vertical={false} />
                <XAxis dataKey="name" tick={{ fontSize: 11, fill: MUTED }} axisLine={false} tickLine={false} />
                <YAxis tickFormatter={thousands} tick={{ fontSize: 11, fill: MUTED }} axisLine={false} tickLine={false} width={44} />
                <Tooltip contentStyle={tipStyle} formatter={moneyFmt} />
                <Bar dataKey="installed" name="Scheduled installs" fill={STEEL} radius={[3, 3, 0, 0]} maxBarSize={40} />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <p className="mt-2 text-[11.5px] leading-relaxed text-caption">
            {money(report.backlog)} of work is sold and scheduled but not yet installed
            {report.coverageMonths != null ? `, about ${report.coverageMonths.toFixed(1)} months at your ${money(report.avgRecognized ?? 0)} average.` : "."}
            {" "}This is the leading edge of next month&apos;s revenue.
          </p>
        </Panel>
      ) : null}

      {/* 3. Install throughput vs margin */}
      <Panel title="Install throughput vs margin" caption="does more volume convert to profit?">
        <div className="h-64 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={marginData} margin={{ top: 8, right: 8, bottom: 4, left: 8 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#eee7db" vertical={false} />
              <XAxis dataKey="name" tick={{ fontSize: 11, fill: MUTED }} axisLine={false} tickLine={false} />
              <YAxis yAxisId="d" tickFormatter={thousands} tick={{ fontSize: 11, fill: MUTED }} axisLine={false} tickLine={false} width={44} />
              <YAxis yAxisId="p" orientation="right" tickFormatter={(v) => `${v}%`} domain={[0, "auto"]} tick={{ fontSize: 11, fill: MUTED }} axisLine={false} tickLine={false} width={40} />
              <Tooltip contentStyle={tipStyle} formatter={(v: unknown, n: unknown) => (n === "Gross margin" ? `${Number(v).toFixed(1)}%` : money(Number(v) || 0))} />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              <Bar yAxisId="d" dataKey="installed" name="Installed $" fill={STEEL} radius={[3, 3, 0, 0]} maxBarSize={34} />
              <Line yAxisId="p" dataKey="gm" name="Gross margin" stroke={NAVY} strokeWidth={2.2} dot={{ r: 3 }} connectNulls />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
        <p className="mt-2 text-[11.5px] leading-relaxed text-caption">
          If install volume rises while the margin line holds or climbs, growth is profitable. If margin dips as
          volume climbs, you&apos;re buying revenue, the thing to catch before scaling.
        </p>
      </Panel>

      {/* 4. Cash mechanics */}
      {cashData.length > 0 ? (
        <Panel title="Cash mechanics" caption={`backlog vs the cash already collected · ${latest?.label ?? ""}`}>
          <div className="h-52 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={cashData} layout="vertical" margin={{ top: 4, right: 16, bottom: 4, left: 8 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#eee7db" horizontal={false} />
                <XAxis type="number" tickFormatter={thousands} tick={{ fontSize: 11, fill: MUTED }} axisLine={false} tickLine={false} />
                <YAxis type="category" dataKey="name" tick={{ fontSize: 12, fill: "#33302b" }} axisLine={false} tickLine={false} width={110} />
                <Tooltip contentStyle={tipStyle} formatter={moneyFmt} />
                <Bar dataKey="value" radius={[0, 4, 4, 0]} maxBarSize={30} />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <p className="mt-2 text-[11.5px] leading-relaxed text-caption">
            {report.depositCoverage != null && report.depositCoverage >= 1
              ? "Deposits exceed the backlog. Customers have pre-funded the scheduled work, so growth isn't leaning on the balance sheet."
              : "Deposits are below the backlog. The uncovered portion is carried on credit and receivables until it installs and bills."}
            {" "}CWIP is work started but not yet closed to revenue.
          </p>
        </Panel>
      ) : null}
    </>
  );
}
