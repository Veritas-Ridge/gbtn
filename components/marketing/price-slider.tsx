"use client";

import Link from "next/link";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Arrow } from "@/components/ui";
import { countOnce } from "@/lib/count";
import { EXAMPLE_JOBS, EXAMPLE_MARGIN, JOB_STATUS, scoreAt, shiftJob } from "./example-jobs";

const MAX = 20;

/** Reads "5,000,000", "$5M" or "750k". Null when it isn't a number. */
function readAmount(text: string) {
  const m = text.replace(/[$,%\s]/g, "").match(/^(-?\d*\.?\d+)([mk])?$/i);
  if (!m) return null;
  const unit = m[2]?.toLowerCase();
  return Number(m[1]) * (unit === "m" ? 1e6 : unit === "k" ? 1e3 : 1);
}

function dollars(n: number) {
  const size = Math.abs(n);
  if (size >= 999_500) return `$${(size / 1e6).toLocaleString("en-US", { maximumFractionDigits: 2 })} million`;
  const step = size < 100_000 ? 100 : 1000;
  return `$${(Math.round(size / step) * step).toLocaleString("en-US")}`;
}

function Field({
  label,
  before,
  after,
  ...input
}: { label: string; before?: string; after?: string } & React.ComponentProps<"input">) {
  return (
    <label className="block min-w-0">
      <span className="font-label block text-base font-medium text-cream">{label}</span>
      <span className="mt-1 flex h-11 items-center gap-1 rounded-md border border-cream/40 bg-stage px-3 text-base text-cream focus-within:border-cream focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-steel-bright">
        {before && <span aria-hidden="true">{before}</span>}
        <input
          type="text"
          inputMode="decimal"
          autoComplete="off"
          className="w-full min-w-0 bg-transparent tabular-nums outline-none placeholder:text-cream/60"
          {...input}
        />
        {after && <span aria-hidden="true">{after}</span>}
      </span>
    </label>
  );
}

/**
 * Raise the price on every example job and see how many stop losing money, on
 * our example margin or the visitor's own. The block scene reads `data-raise`
 * and `data-margin` on the stage, so this works on its own when the 3D doesn't
 * load. What a visitor types stays in this component: never save or send it.
 * `countOnce` counts that a step happened, without the numbers.
 */
export function PriceSlider() {
  const id = useId();
  const box = useRef<HTMLDivElement>(null);
  const [raise, setRaise] = useState(0);
  const [revenueText, setRevenueText] = useState("");
  const [marginText, setMarginText] = useState("");

  const typedRevenue = readAmount(revenueText);
  const typedMargin = readAmount(marginText);
  const revenue = typedRevenue !== null && typedRevenue >= 10_000 && typedRevenue <= 1e10 ? typedRevenue : null;
  const margin = typedMargin !== null && typedMargin >= -50 && typedMargin <= 60 ? typedMargin / 100 : null;

  useEffect(() => {
    const stage = box.current?.closest<HTMLElement>("[data-stage]");
    if (!stage) return;
    stage.dataset.raise = String(raise / 100);
    if (margin === null) delete stage.dataset.margin;
    else stage.dataset.margin = String(margin);
  }, [raise, margin]);

  const jobs = useMemo(
    () => (margin === null ? EXAMPLE_JOBS : EXAMPLE_JOBS.map((j) => shiftJob(j, margin - EXAMPLE_MARGIN))),
    [margin]
  );
  const start = useMemo(() => scoreAt(jobs, 0), [jobs]);
  const now = useMemo(() => scoreAt(jobs, raise / 100), [jobs, raise]);

  const own = revenue !== null && margin !== null;
  useEffect(() => {
    if (own) countOnce("Own numbers entered");
  }, [own]);
  const per100 = (n: number) => (n < 0 ? `lose $${-n}` : `keep $${n}`);
  let result: string;
  if (own) {
    const today = revenue * margin;
    const then = revenue * (margin + raise / 100);
    result =
      raise === 0
        ? `You ${today < 0 ? "lose" : "keep"} ${dollars(today)} a year. ${start.lost > 0 ? `In this mix, losing jobs cost you ${dollars(revenue * start.lost)}.` : "No job in this mix loses money."}`
        : `You'd ${then < 0 ? "lose" : "keep"} ${dollars(then)} a year. That's ${dollars(then - today)} better than today.`;
  } else {
    const who = margin === null ? "These jobs" : "You";
    result =
      raise === 0
        ? `${who} ${per100(start.kept)} of every $100 sold.`
        : `${who} ${per100(now.kept)} of every $100 sold. Before, it was ${start.kept < 0 ? "a loss of " : ""}$${Math.abs(start.kept)}.`;
  }

  let hint = "";
  if (revenueText.trim() && revenue === null) hint = "Enter revenue in full, like 5,000,000.";
  else if (marginText.trim() && margin === null) hint = "Enter a profit margin from -50 to 60.";
  else if (margin !== null && margin > 0.3) hint = "Is that gross margin? Use what's left after every cost.";
  else if (revenue !== null && margin === null) hint = "Add your profit margin to see it in dollars.";
  else if (margin !== null && revenue === null) hint = "Add your revenue to see it in dollars.";

  return (
    <div
      ref={box}
      data-control
      className="pointer-events-auto max-w-lg rounded-lg border border-cream/20 bg-stage p-4 sm:p-5 md:mt-7 md:bg-stage/85"
    >
      <div role="group" aria-label="Try your own numbers" className="grid grid-cols-[3fr_2fr] gap-3">
        <Field
          label="Your yearly revenue"
          before="$"
          placeholder="5,000,000"
          value={revenueText}
          onChange={(e) => setRevenueText(e.target.value)}
          onBlur={() => revenue !== null && setRevenueText(Math.round(revenue).toLocaleString("en-US"))}
          aria-describedby={`${id}-hint`}
        />
        <Field
          label="Profit margin"
          after="%"
          placeholder={String(Math.round(EXAMPLE_MARGIN * 100))}
          value={marginText}
          onChange={(e) => setMarginText(e.target.value)}
          aria-describedby={`${id}-hint`}
        />
      </div>
      <p id={`${id}-hint`} aria-live="polite" className="mt-1.5 text-sm leading-snug text-cream/75">
        {hint || "Profit after every cost. We never save or send what you type."}
      </p>

      <div className="mt-3 flex items-baseline justify-between gap-4">
        <label htmlFor={id} className="font-label text-lg font-medium text-cream">
          Raise your prices
        </label>
        <span aria-hidden="true" className="font-label text-2xl font-semibold tabular-nums text-cream">
          {raise}%
        </span>
      </div>
      <input
        id={id}
        type="range"
        min={0}
        max={MAX}
        step={1}
        value={raise}
        onChange={(e) => {
          setRaise(Number(e.target.value));
          countOnce("Price slider used");
        }}
        aria-valuetext={`${raise} percent. Of every 100 jobs, ${now.by.loss} lose money and ${now.by.profit} are profitable.`}
        className="price-range mt-1 w-full"
        style={{ "--at": `${(raise / MAX) * 100}%` } as React.CSSProperties}
      />
      <div className="mt-1 flex h-2.5 gap-0.5 overflow-hidden rounded-full" aria-hidden="true">
        {JOB_STATUS.map((s) => (
          <span
            key={s.key}
            className={`${s.dot} transition-[flex-grow] duration-300 motion-reduce:transition-none`}
            style={{ flexGrow: now.by[s.key], flexBasis: 0 }}
          />
        ))}
      </div>
      <ul className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-base text-cream/85 sm:gap-x-5">
        {JOB_STATUS.map((s) => (
          <li key={s.key} className="flex items-center gap-1.5 sm:gap-2">
            <span className={`h-2.5 w-2.5 rounded-full ${s.dot}`} aria-hidden="true" />
            <span className="font-label font-semibold tabular-nums text-cream">{now.by[s.key]}</span> {s.label}
          </li>
        ))}
      </ul>
      <p aria-live="polite" className="mt-3 text-pretty text-lg leading-snug text-cream">
        {result}
      </p>
      <p className="mt-1 text-sm leading-snug text-cream/70">
        Per 100 example jobs, if each one still sells and costs the same.
        {margin !== null && " Your real mix will differ."}
      </p>
      {own && (
        <Link
          href="/gut-check"
          onClick={() => countOnce("Gut Check clicked from numbers")}
          className="font-label mt-1 inline-flex min-h-11 items-center gap-2 text-base font-medium text-cream underline underline-offset-4"
        >
          Find your real leaks with a free Gut Check <Arrow />
        </Link>
      )}
    </div>
  );
}
