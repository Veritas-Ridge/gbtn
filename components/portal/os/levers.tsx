"use client";

import { useState } from "react";
import { n0, usd } from "@/lib/gut-check-report/model";
import { monthName, whatItTakes, type LeverKey, type LeverSet, type Words } from "@/lib/vantage/flow";

const n1 = (v: number) => v.toLocaleString("en-US", { maximumFractionDigits: 1 });
/** Half a lead books nobody. The tiny bit off keeps 29.0000001 from reading as 30. */
const up = (v: number) => n0(Math.ceil(v - 1e-6));

function Out({ label, value, sub }: { label: string; value: string; sub: string }) {
  return (
    <div className="rounded-xl border border-line bg-paper-soft p-4">
      <dt className="text-sm font-medium text-muted">{label}</dt>
      <dd className="mt-1 font-label text-3xl font-semibold leading-none text-ink">{value}</dd>
      <dd className="mt-1.5 text-xs text-caption">{sub}</dd>
    </div>
  );
}

/** Move a lever, see what the goal takes. Runs in the browser and saves nothing. */
export function Levers({ set, words }: { set: LeverSet; words: Words }) {
  const { levers, days } = set;
  const start = Object.fromEntries(Object.entries(levers).map(([k, l]) => [k, l.value])) as Partial<Record<LeverKey, number>>;
  const [v, setV] = useState(start);
  const moved = Object.keys(start).some((k) => v[k as LeverKey] !== start[k as LeverKey]);
  const month = monthName(set.month);
  const t = whatItTakes(v, days);

  const pct = (x: number) => `${n1(x)}%`;
  const rows: [LeverKey, string, (x: number) => string][] = [
    ["goal", "Goal: sales for the month", usd],
    ["ticket", "Average job", usd],
    ["cpl", "Cost per lead", usd],
    ["book", `Share of leads ${words.rate}`, pct],
    ["close", "Close rate", pct],
    ["capacity", "Jobs crews can finish in a working day", n1],
    ["deposit", "Deposit taken at the sale", pct],
    ["margin", "Gross margin", pct],
  ];
  const cash: [string, string, boolean?][] = [
    ["Value of jobs finished", usd(t.doneValue)],
    ["Deposits taken at the sale", usd(t.deposits)],
    ["Balances taken at the finish", usd(t.balances)],
    ["Cash collected", usd(t.cash), true],
    ...(t.grossProfit == null ? [] : [["Gross profit on finished jobs", usd(t.grossProfit), true] as [string, string, boolean]]),
  ];
  const verdict = {
    even: { chip: "In balance", tone: "bg-profit-tint text-profit", text: `Crews finish what gets sold, about ${n1(t.soldADay)} jobs a working day.` },
    behind: {
      chip: "Backlog building",
      tone: "bg-watch-tint text-watch",
      text: `Sales would bring in ${n1(t.soldADay)} jobs a working day and crews finish ${n1(v.capacity!)}. The backlog grows by about ${up(t.balance.diff * days)} jobs a month.`,
    },
    room: {
      chip: "Crews have room",
      tone: "bg-steel-tint text-steel",
      text: `Crews can finish ${n1(v.capacity!)} jobs a working day and sales would bring in ${n1(t.soldADay)}. More leads or a better close rate would fill them.`,
    },
  }[t.balance.state];

  return (
    <section aria-labelledby="levers" className="rounded-2xl border border-line bg-white p-5 ring-soft sm:p-8">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="levers" className="text-xl font-bold tracking-tight text-ink">Levers</h2>
          <p className="mt-1 max-w-2xl text-sm text-muted">Move one and see what the goal takes. They start at your real numbers for {month}, rounded. Nothing here is saved.</p>
        </div>
        <button type="button" className="btn btn-sm btn-secondary" disabled={!moved} onClick={() => setV(start)}>Reset</button>
      </div>

      <div className="mt-6 grid gap-x-10 gap-y-5 md:grid-cols-2">
        {rows.map(([k, label, show]) => {
          const l = levers[k];
          if (!l) return null;
          return (
            <div key={k}>
              <div className="flex items-baseline justify-between gap-3">
                <label htmlFor={`lever-${k}`} className="text-sm font-medium text-ink">{label}</label>
                <output htmlFor={`lever-${k}`} className="font-label text-lg font-semibold text-ink">{show(v[k]!)}</output>
              </div>
              <input
                id={`lever-${k}`}
                type="range"
                min={l.min}
                max={l.max}
                step={l.step}
                value={v[k]}
                aria-valuetext={show(v[k]!)}
                onChange={(e) => setV((s) => ({ ...s, [k]: Number(e.target.value) }))}
                className="mt-1 h-6 w-full cursor-pointer accent-steel"
              />
              <p className="text-xs text-caption">{l.measured ? `Started at ${show(l.value)}, from ${month}` : "Not measured yet, so set your own"}</p>
            </div>
          );
        })}
      </div>

      <h3 className="mt-9 text-base font-semibold text-ink">What {usd(v.goal!)} takes in a month</h3>
      <dl className="mt-3 grid grid-cols-2 gap-3 xl:grid-cols-4">
        <Out label="Leads" value={up(t.leads)} sub={`${n1(t.leads / days)} a working day`} />
        <Out label={words.booked} value={up(t.booked)} sub={`${n1(t.booked / days)} a working day`} />
        <Out label="Jobs sold" value={up(t.jobs)} sub={`${n1(t.soldADay)} a working day`} />
        {t.spend == null ? null : <Out label="Marketing spend" value={usd(t.spend)} sub={`${usd(t.spend / t.jobs)} a job sold`} />}
      </dl>

      <h3 className="mt-9 text-base font-semibold text-ink">Work and cash for the month</h3>
      <dl className="mt-3 divide-y divide-line rounded-xl border border-line">
        {cash.map(([label, value, strong]) => (
          <div key={label} className={`flex items-center justify-between gap-3 px-4 py-2.5 text-sm ${strong ? "bg-paper-soft font-semibold text-ink" : "text-muted"}`}>
            <dt>{label}</dt>
            <dd className="tabular-nums text-ink">{value}</dd>
          </div>
        ))}
      </dl>
      <div className="mt-4 flex flex-wrap items-center gap-3 text-sm text-ink">
        <span className={`rounded-full px-3 py-1 font-semibold ${verdict.tone}`}>{verdict.chip}</span>
        <p className="min-w-0 flex-1 basis-64">{verdict.text}</p>
      </div>
      <p className="mt-4 text-xs text-caption">Based on {days} working days, Monday to Friday. Leads, {words.booked.toLowerCase()} and jobs are rounded up.</p>
    </section>
  );
}
