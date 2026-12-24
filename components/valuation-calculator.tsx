"use client";

import { useState } from "react";

type Key = "net" | "itda" | "owner" | "oneTime" | "debt";

// The starting example. The guide's worked example quotes the same numbers.
const START: Record<Key, string> = {
  net: "520,000",
  itda: "310,000",
  owner: "120,000",
  oneTime: "50,000",
  debt: "800,000",
};

const FIELDS: { key: Key; label: string; hint: string }[] = [
  { key: "net", label: "Net income", hint: "The bottom line of your last 12 months." },
  {
    key: "itda",
    label: "Interest, income taxes, depreciation and amortization",
    hint: "Added together, from the same 12 months.",
  },
  {
    key: "owner",
    label: "Owner pay above market",
    hint: "What you take beyond the cost of hiring your replacement. Use a minus sign if you're underpaid.",
  },
  {
    key: "oneTime",
    label: "One time costs",
    hint: "Only costs you can document that won't come back, like a lawsuit or a move.",
  },
  { key: "debt", label: "Debt, less cash", hint: "Loans a buyer would expect you to pay off at closing." },
];

function parse(s: string): number {
  const n = Number(s.replace(/[$,\s]/g, ""));
  return Number.isFinite(n) ? n : 0;
}

function money(n: number): string {
  const abs = Math.abs(n);
  const sign = n < 0 ? "-" : "";
  if (abs >= 999_500) return `${sign}$${(abs / 1_000_000).toFixed(1)}M`;
  return `${sign}$${Math.round(abs / 1000).toLocaleString("en-US")}K`;
}

const field =
  "w-full rounded-xl border border-line bg-white px-4 py-3 text-base text-ink tabular-nums focus:border-brand-400 focus:outline-none focus:ring-2 focus:ring-brand-100";

/** Everything here runs in the browser. Nothing is stored or sent. */
export function ValuationCalculator() {
  const [v, setV] = useState(START);
  const [a, setA] = useState("4");
  const [b, setB] = useState("7");

  const ebitda = parse(v.net) + parse(v.itda) + parse(v.owner) + parse(v.oneTime);
  // A box left empty borrows the other one, so clearing it to retype never
  // shows a $0 valuation.
  const multiples = [parse(a), parse(b)].filter((m) => m > 0);
  const low = multiples.length ? Math.min(...multiples) : 0;
  const high = multiples.length ? Math.max(...multiples) : 0;
  const debt = parse(v.debt);
  const works = ebitda > 0 && high > 0;

  return (
    <div className="grid overflow-hidden rounded-lg border border-line bg-white ring-card lg:grid-cols-[1.3fr_1fr]">
      <div className="grid content-start gap-5 p-6 sm:p-9">
        {FIELDS.map((f) => (
          <div key={f.key}>
            <label htmlFor={`val-${f.key}`} className="block text-base font-medium text-ink">
              {f.label}
            </label>
            <p id={`val-${f.key}-hint`} className="mb-2 mt-0.5 text-sm text-muted">
              {f.hint}
            </p>
            <div className="relative">
              <span className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-muted">$</span>
              <input
                id={`val-${f.key}`}
                aria-describedby={`val-${f.key}-hint`}
                className={`${field} pl-8`}
                autoComplete="off"
                value={v[f.key]}
                onChange={(e) => setV({ ...v, [f.key]: e.target.value })}
                onBlur={() => setV({ ...v, [f.key]: parse(v[f.key]).toLocaleString("en-US") })}
              />
            </div>
          </div>
        ))}
        <fieldset>
          <legend className="text-base font-medium text-ink">Multiple range</legend>
          <p id="val-multiple-hint" className="mb-2 mt-0.5 text-sm text-muted">
            4x to 7x is a starting point. See the market data below before you
            change it.
          </p>
          <div className="grid grid-cols-2 gap-4">
            {[
              { id: "val-low", label: "Low", value: a, set: setA },
              { id: "val-high", label: "High", value: b, set: setB },
            ].map((m) => (
              <div key={m.id}>
                <label htmlFor={m.id} className="mb-1 block text-sm text-ink">
                  {m.label}
                </label>
                <input
                  id={m.id}
                  aria-describedby="val-multiple-hint"
                  type="number"
                  min={0}
                  max={20}
                  step={0.5}
                  className={field}
                  value={m.value}
                  onChange={(e) => m.set(e.target.value)}
                />
              </div>
            ))}
          </div>
        </fieldset>
      </div>

      <div className="bg-navy p-6 text-cream sm:p-9" aria-live="polite">
        <p className="text-sm text-cream/70">Adjusted EBITDA</p>
        <p className="font-label mt-1 text-3xl font-semibold">{money(ebitda)}</p>
        {works ? (
          <>
            <p className="mt-8 text-sm text-cream/70">Estimated business value</p>
            <p className="font-label mt-1 text-4xl font-semibold">
              {money(ebitda * low)} to {money(ebitda * high)}
            </p>
            <p className="mt-8 text-sm text-cream/70">After debt, before taxes and deal costs</p>
            <p className="font-label mt-1 text-2xl font-semibold">
              {money(ebitda * low - debt)} to {money(ebitda * high - debt)}
            </p>
            <p className="mt-8 border-t border-white/15 pt-6 text-base leading-relaxed text-cream/80">
              At these multiples, every extra $100K of yearly EBITDA adds{" "}
              {money(100_000 * low)} to {money(100_000 * high)} to the price.
            </p>
            {ebitda < 1_000_000 ? (
              <p className="mt-4 text-base leading-relaxed text-cream/80">
                Under about $1M of EBITDA, buyers often price an owner run shop
                on seller&apos;s discretionary earnings instead. Treat this
                range as the high side.
              </p>
            ) : null}
          </>
        ) : (
          <p className="mt-8 text-base leading-relaxed text-cream/80">
            {ebitda > 0
              ? "Enter a multiple to see your range."
              : "A multiple of earnings doesn't work when adjusted EBITDA is zero or negative. A buyer would look at your assets, customer list and agreements instead."}
          </p>
        )}
        <p className="mt-6 text-sm leading-relaxed text-cream/70">
          A rough estimate, not an appraisal or an offer. Your numbers stay in
          this browser. We don&apos;t save them.
        </p>
      </div>
    </div>
  );
}
