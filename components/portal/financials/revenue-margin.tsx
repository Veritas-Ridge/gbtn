"use client";

import { ResponsiveContainer, BarChart, Bar, LineChart, Line, XAxis, YAxis, Tooltip, CartesianGrid } from "recharts";
import { money, percent } from "@/lib/financials/metrics";

type Month = { label: string; revenue: number | null; grossMargin: number | null; ebitdaMargin: number | null };

const TICK = { fontSize: 12, fill: "var(--color-muted)" };
const TIP = { borderRadius: 10, border: "1px solid var(--color-line)", fontSize: 13 };
const GROSS = "var(--color-navy-2)";
const EBITDA = "var(--color-steel-bright)";

// Two charts, one above the other, sharing the same months. Dollars and percents
// on one picture need two scales, and then the lines cross wherever the scales
// happen to put them.
export function RevenueMargin({ months, limit = 12 }: { months: Month[]; limit?: number }) {
  const data = months.slice(-limit);
  const x = <XAxis dataKey="label" interval="preserveStartEnd" tickFormatter={(l: string) => l.split(" ")[0]} tick={TICK} tickLine={false} axisLine={{ stroke: "var(--color-line)" }} />;
  const latest = data.at(-1);
  return (
    <div className="grid gap-6 md:grid-cols-2">
      <figure className="min-w-0">
        <figcaption className="text-sm font-medium text-muted">Revenue</figcaption>
        <div className="mt-2 h-52">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data} margin={{ top: 8, right: 4, bottom: 0, left: 0 }}>
              <CartesianGrid stroke="var(--color-line)" vertical={false} />
              {x}
              <YAxis tick={TICK} tickLine={false} axisLine={false} tickFormatter={(v) => money(v).replace(/\.0+(?=[KM]$)/, "")} width={52} />
              <Tooltip formatter={(v: unknown) => money(Number(v))} contentStyle={TIP} cursor={{ fill: "var(--color-paper-soft)" }} />
              <Bar dataKey="revenue" name="Revenue" fill="var(--color-navy-2)" radius={[4, 4, 0, 0]} maxBarSize={30} isAnimationActive={false} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </figure>
      <figure className="min-w-0">
        <figcaption className="flex flex-wrap gap-x-4 text-sm font-medium text-muted">
          <span className="inline-flex items-center gap-2"><span aria-hidden="true" className="w-4 border-t-2" style={{ borderColor: GROSS }} />Gross margin{latest?.grossMargin != null ? ` ${percent(latest.grossMargin)}` : ""}</span>
          <span className="inline-flex items-center gap-2"><span aria-hidden="true" className="w-4 border-t-2" style={{ borderColor: EBITDA }} />EBITDA margin{latest?.ebitdaMargin != null ? ` ${percent(latest.ebitdaMargin)}` : ""}</span>
        </figcaption>
        <div className="mt-2 h-52">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={data} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
              <CartesianGrid stroke="var(--color-line)" vertical={false} />
              {x}
              <YAxis tick={TICK} tickLine={false} axisLine={false} tickFormatter={(v) => `${v}%`} width={44} />
              <Tooltip formatter={(v: unknown) => percent(Number(v))} contentStyle={TIP} />
              <Line dataKey="grossMargin" name="Gross margin" stroke={GROSS} strokeWidth={2} dot={false} activeDot={{ r: 4 }} connectNulls isAnimationActive={false} />
              <Line dataKey="ebitdaMargin" name="EBITDA margin" stroke={EBITDA} strokeWidth={2} dot={false} activeDot={{ r: 4 }} connectNulls isAnimationActive={false} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </figure>
    </div>
  );
}
