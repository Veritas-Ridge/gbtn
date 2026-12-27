"use client";

import { useId, useMemo, useRef, useState } from "react";
import { JOB_STATUS, exampleJob, scoreAt } from "./example-jobs";

const MAX = 20;
/** Same jobs as the wide version of the scene. */
const JOBS = 44 * 34;

/**
 * Raise the price on every example job and see how many stop losing money. The
 * block scene reads the number from `data-raise` on the stage, so this works on
 * its own when the 3D doesn't load.
 */
export function PriceSlider() {
  const id = useId();
  const box = useRef<HTMLDivElement>(null);
  const [raise, setRaise] = useState(0);
  const jobs = useMemo(() => Array.from({ length: JOBS }, (_, i) => exampleJob(i)), []);
  const start = useMemo(() => scoreAt(jobs, 0), [jobs]);
  const now = useMemo(() => scoreAt(jobs, raise / 100), [jobs, raise]);

  return (
    <div
      ref={box}
      data-control
      className="pointer-events-auto max-w-lg rounded-lg border border-cream/20 bg-stage p-5 md:mt-7 md:bg-stage/85"
    >
      <div className="flex items-baseline justify-between gap-4">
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
          const next = Number(e.target.value);
          setRaise(next);
          const stage = box.current?.closest<HTMLElement>("[data-stage]");
          if (stage) stage.dataset.raise = String(next / 100);
        }}
        aria-valuetext={`${raise} percent. Of every 100 jobs, ${now.by.loss} lose money and ${now.by.profit} are profitable.`}
        className="price-range mt-1 w-full"
        style={{ "--at": `${(raise / MAX) * 100}%` } as React.CSSProperties}
      />
      <div className="mt-2 flex h-2.5 gap-0.5 overflow-hidden rounded-full" aria-hidden="true">
        {JOB_STATUS.map((s) => (
          <span
            key={s.key}
            className={`${s.dot} transition-[flex-grow] duration-300 motion-reduce:transition-none`}
            style={{ flexGrow: now.by[s.key], flexBasis: 0 }}
          />
        ))}
      </div>
      <ul className="mt-2 flex flex-wrap gap-x-3 gap-y-1 sm:gap-x-5 text-base text-cream/85">
        {JOB_STATUS.map((s) => (
          <li key={s.key} className="flex items-center gap-1.5 sm:gap-2">
            <span className={`h-2.5 w-2.5 rounded-full ${s.dot}`} aria-hidden="true" />
            <span className="font-label font-semibold tabular-nums text-cream">{now.by[s.key]}</span> {s.label}
          </li>
        ))}
      </ul>
      <p className="mt-3 text-pretty text-base leading-snug text-cream">
        {raise === 0
          ? `These jobs keep $${start.kept} of every $100 sold.`
          : `They keep $${now.kept} of every $100 sold, up from $${start.kept}.`}
      </p>
      <p className="mt-1 text-sm leading-snug text-cream/70">
        Per 100 example jobs, if each one still sells and costs the same.
      </p>
    </div>
  );
}
