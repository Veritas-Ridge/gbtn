// Small working pictures of what each seat produces. The figures are made up to
// show the shape of the tool, and each one says so on screen.

const cash = [62, 54, 58, 41, 33, 24, 9, -14, -8, 17, 36, 49, 66];

function CashForecast() {
  return (
    <figure className="bars">
      <figcaption className="text-lg font-semibold text-cream">Cash, 13 weeks out</figcaption>
      <div className="mt-6 grid h-56 grid-cols-[repeat(13,minmax(0,1fr))] gap-1.5 sm:h-64 sm:gap-2.5" aria-hidden="true">
        {cash.map((v, i) => (
          <div key={i} className="grid grid-rows-[78%_22%]" style={{ "--i": i } as React.CSSProperties}>
            <div className="flex items-end border-b border-cream/40">
              {v > 0 ? (
                <div className="bar w-full rounded-t-[2px] bg-profit-bright" style={{ height: `${(v / 66) * 100}%` }} />
              ) : null}
            </div>
            <div>
              {v < 0 ? (
                <div className="bar bar-down w-full rounded-b-[2px] bg-loss-bright" style={{ height: `${(-v / 18) * 100}%` }} />
              ) : null}
            </div>
          </div>
        ))}
      </div>
      <p className="mt-4 text-base leading-relaxed text-cream/80">
        Week 8 dips below zero. You see it in week 1, while there&apos;s time to move a payment.
      </p>
    </figure>
  );
}

const plan = [
  { task: "Quotes sent within one day", owner: "Sales", done: 0.92 },
  { task: "Jobs started on schedule", owner: "Operations", done: 0.78 },
  { task: "Work billed the week it's done", owner: "Office", done: 0.46, late: true },
  { task: "Written process for handoffs", owner: "Operations", done: 0.64 },
];

function Scorecard() {
  return (
    <figure className="bars">
      <figcaption className="text-lg font-semibold text-cream">This week&apos;s plan</figcaption>
      <ul className="mt-5 divide-y divide-cream/15 border-y border-cream/15">
        {plan.map((r, i) => (
          <li key={r.task} className="py-4" style={{ "--i": i * 3 } as React.CSSProperties}>
            <div className="flex items-baseline justify-between gap-4">
              <span className="text-base text-cream">{r.task}</span>
              <span className="shrink-0 text-sm text-cream/70">{r.owner}</span>
            </div>
            <div className="mt-3 h-1.5 rounded-full bg-cream/15" aria-hidden="true">
              <div
                className={`bar bar-across h-full rounded-full ${r.late ? "bg-loss-bright" : "bg-profit-bright"}`}
                style={{ width: `${r.done * 100}%` }}
              />
            </div>
          </li>
        ))}
      </ul>
      <p className="mt-4 text-base leading-relaxed text-cream/80">
        One line is behind, and it has a name next to it.
      </p>
    </figure>
  );
}

const steps = [
  { name: "Lead", note: "Call summarized" },
  { name: "Quote", note: "Follow-up drafted" },
  { name: "Job", note: "Margin tracked" },
  { name: "Payment", note: "Books updated" },
];

function Pipeline() {
  return (
    <figure>
      <figcaption className="text-lg font-semibold text-cream">One system, lead to payment</figcaption>
      <div className="mt-12 px-6 sm:px-10" aria-hidden="true">
        <div className="relative h-px bg-cream/40">
          <span className="token absolute top-0 h-9 w-9 -translate-x-1/2 -translate-y-1/2 rounded-md bg-cream shadow-[0_10px_30px_rgba(0,0,0,0.45)]" />
          {steps.map((s, i) => (
            <span
              key={s.name}
              className="absolute top-0 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-cream bg-navy"
              style={{ left: `${(i / (steps.length - 1)) * 100}%` }}
            />
          ))}
        </div>
      </div>
      <ol className="mt-10 grid grid-cols-2 gap-x-6 gap-y-5 sm:grid-cols-4">
        {steps.map((s) => (
          <li key={s.name}>
            <p className="font-label text-lg font-medium text-cream">{s.name}</p>
            <p className="mt-0.5 text-base leading-snug text-cream/75">{s.note}</p>
          </li>
        ))}
      </ol>
      <p className="mt-6 text-base leading-relaxed text-cream/80">
        Type it once. Sales, operations and the books all see it.
      </p>
    </figure>
  );
}

export function SeatVisual({ id }: { id: "cfo" | "coo" | "software" }) {
  return (
    <>
      {id === "cfo" ? <CashForecast /> : id === "coo" ? <Scorecard /> : <Pipeline />}
      <p className="mt-4 text-sm text-cream/60">Example, not client data.</p>
    </>
  );
}
