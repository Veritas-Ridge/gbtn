"use client";

import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, CartesianGrid, Legend } from "recharts";
import type { OperatingChart as Chart } from "@/lib/briefing/operating";
import { MUTED, NAVY, STEEL, TAUPE, Panel, moneyFmt, short, thousands, tipStyle } from "./chart-bits";

const COLORS = [NAVY, STEEL, TAUPE];
const plain = (v: unknown) => (Number(v) || 0).toLocaleString("en-US");
const hours = (v: unknown) => `${plain(v)} hours`;

/** Any operating system's months, as up to three plain bars. */
export function OperatingChart({ chart }: { chart: Chart }) {
  return (
    <Panel title={chart.title} caption={chart.caption}>
      <div className="h-72 w-full">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={chart.rows} margin={{ top: 8, right: 8, bottom: 4, left: 8 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="#eee7db" vertical={false} />
            <XAxis dataKey="label" tickFormatter={short} tick={{ fontSize: 12, fill: MUTED }} axisLine={false} tickLine={false} />
            <YAxis tickFormatter={chart.unit === "money" ? thousands : undefined} tick={{ fontSize: 12, fill: MUTED }} axisLine={false} tickLine={false} width={48} />
            <Tooltip contentStyle={tipStyle} formatter={chart.unit === "money" ? moneyFmt : chart.unit === "hours" ? hours : plain} />
            <Legend wrapperStyle={{ fontSize: 12 }} />
            {chart.series.map((s, i) => (
              <Bar key={s.key} dataKey={s.key} name={s.name} stackId={chart.stacked ? "all" : undefined} fill={COLORS[i]} maxBarSize={34} />
            ))}
          </BarChart>
        </ResponsiveContainer>
      </div>
      <p className="mt-2 text-2xs leading-relaxed text-caption">{chart.note}</p>
    </Panel>
  );
}
