// The Gut Check report: what happens between a client's four pillars, what small
// improvements could be worth, and what to ask next.
//
// Pure (no server imports): the editor works the same math out as you type.
// No targets and no red, yellow or green, on purpose. Every market is different,
// so the report shows the owner their own numbers and what a small step is worth.

/** What the owner believed before seeing the report. Null: they didn't know. */
export type Told = {
  costPerLead: number | null;
  bookingRate: number | null;
  closeRate: number | null;
  costPerCustomer: number | null;
  averageJob: number | null;
  grossMargin: number | null;
};

/** Everything covers the twelve months ending with `to`. */
export type GutCheckInputs = {
  v: 1;
  /** The last month covered, "2026-11". */
  to: string;
  leads: number;
  booked: number;
  jobs: number;
  marketing: number;
  sales: number;
  /** Labor, materials and anything else spent doing the work. */
  directCost: number;
  told: Told;
  /** Where GBTN would start, in its own words. */
  start: string;
};

export const TOLD_FIELDS: { key: keyof Told; label: string; unit: "$" | "%" }[] = [
  { key: "costPerLead", label: "Cost per lead", unit: "$" },
  { key: "bookingRate", label: "Booking rate", unit: "%" },
  { key: "closeRate", label: "Close rate", unit: "%" },
  { key: "costPerCustomer", label: "Cost to win a customer", unit: "$" },
  { key: "averageJob", label: "Average job", unit: "$" },
  { key: "grossMargin", label: "Gross margin", unit: "%" },
];

export const EMPTY_TOLD: Told = { costPerLead: null, bookingRate: null, closeRate: null, costPerCustomer: null, averageJob: null, grossMargin: null };

/** The step each pillar takes in "small improvements". */
export const STEP = { leads: 0.05, booking: 0.05, close: 0.03, margin: 0.01 } as const;

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const YM = /^20\d{2}-(0[1-9]|1[0-2])$/;
const label = (ym: string) => `${MONTHS[Number(ym.slice(5)) - 1]} ${ym.slice(0, 4)}`;

/** The twelve months ending with `to`, oldest first. */
export function monthsCovered(to: string): string[] {
  const [y, m] = to.split("-").map(Number);
  return Array.from({ length: 12 }, (_, i) => new Date(Date.UTC(y, m - 12 + i, 1)).toISOString().slice(0, 7));
}
export const periodLabel = (to: string) => `${label(monthsCovered(to)[0])} to ${label(to)}`;

export const n0 = (v: number) => Math.round(v).toLocaleString("en-US");
export const usd = (v: number) => (Math.round(v) < 0 ? `-$${n0(-v)}` : `$${n0(v)}`);
export const pct = (share: number, digits = 0) => `${(share * 100).toFixed(digits)}%`;
/** An estimate, so it's never shown to the dollar. */
export const about = (v: number) => {
  const to = Math.abs(v) >= 10_000 ? 1_000 : 100;
  return usd(Math.round(v / to) * to);
};

/** Checks what came from a browser or the database. Says what to fix in plain words. */
export function parseInputs(raw: unknown): { ok: true; inputs: GutCheckInputs } | { ok: false; error: string } {
  const r = (raw ?? {}) as Record<string, unknown>;
  const no = (error: string) => ({ ok: false as const, error });
  if (typeof r.to !== "string" || !YM.test(r.to)) return no("Pick the last month the numbers cover.");
  const num = (k: string) => (typeof r[k] === "number" && Number.isFinite(r[k]) ? (r[k] as number) : null);
  const leads = num("leads"), booked = num("booked"), jobs = num("jobs");
  const marketing = num("marketing"), sales = num("sales"), directCost = num("directCost");
  if (leads == null || booked == null || jobs == null || marketing == null || sales == null || directCost == null) return no("Fill in all six numbers.");
  if (![leads, booked, jobs].every((v) => Number.isInteger(v) && v > 0)) return no("Leads, booked and jobs sold have to be whole numbers above zero.");
  if (booked > leads) return no("Booked can't be more than leads.");
  if (jobs > booked) return no("Jobs sold can't be more than booked. Count only jobs that came from a booked lead.");
  if (sales <= 0) return no("Sales have to be above zero.");
  if (marketing < 0) return no("Marketing spend can't be below zero.");
  if (directCost < 0) return no("Cost of doing the work can't be below zero.");
  if (Math.max(leads, sales, marketing, directCost) > 1e10) return no("One of those numbers is too big. Check for an extra digit.");

  const t = (r.told ?? {}) as Record<string, unknown>;
  const told = { ...EMPTY_TOLD };
  for (const f of TOLD_FIELDS) {
    const v = t[f.key];
    if (v == null) continue;
    if (typeof v !== "number" || !Number.isFinite(v) || Math.abs(v) > 1e10) return no(`Check what they told you for ${f.label.toLowerCase()}.`);
    if (f.unit === "%" && Math.abs(v) > 100) return no(`${f.label} has to be a percent, 100 or less.`);
    told[f.key] = v;
  }
  const start = typeof r.start === "string" ? r.start.trim().slice(0, 600) : "";
  return { ok: true, inputs: { v: 1, to: r.to, leads, booked, jobs, marketing, sales, directCost, told, start } };
}

export type Lever = {
  key: "attract" | "book" | "convert" | "deliver";
  name: string;
  /** Like "Book 5 more of every 100 leads" */
  step: string;
  change: string;
  moreJobs: number;
  moreProfit: number;
};

export type GutCheckReport = {
  period: string;
  headline: string;
  pillars: { key: Lever["key"]; name: string; value: string; label: string; cost: string; costLabel: string }[];
  /** What carries over from each pillar to the next. */
  between: { value: string; label: string }[];
  numbers: { label: string; told: string; found: string; means: string }[];
  /** False when nobody recorded what the owner thought, so the column is left out. */
  asked: boolean;
  unknown: number;
  levers: Lever[];
  /** The one worth the most on its own. */
  biggest: Lever;
  together: { moreJobs: number; moreProfit: number; jobs: string; summary: string };
  questions: { key: Lever["key"]; name: string; see: string; ask: string }[];
  start: string;
};

export function buildReport(i: GutCheckInputs): GutCheckReport {
  const booking = i.booked / i.leads;
  const close = i.jobs / i.booked;
  const profit = i.sales - i.directCost;
  const margin = profit / i.sales;
  const avg = i.sales / i.jobs;
  const perLead = i.marketing / i.leads;
  const perCustomer = i.marketing / i.jobs;
  const perJobAfter = (profit - i.marketing) / i.jobs;
  const of100 = (v: number) => Math.round(v * 100);

  // Small steps. Rates stop at 100%.
  const leads2 = i.leads * (1 + STEP.leads);
  const booking2 = Math.min(1, booking + STEP.booking);
  const close2 = Math.min(1, close + STEP.close);
  const margin2 = Math.min(1, margin + STEP.margin);
  const jobsAt = (l: number, b: number, c: number) => l * b * c;
  const lever = (key: Lever["key"], name: string, step: string, change: string, jobs: number, m: number): Lever => ({
    key, name, step, change, moreJobs: jobs - i.jobs, moreProfit: jobs * avg * m - profit,
  });
  const levers = [
    lever("attract", "Attract", "Get 5% more leads from the same budget", `${n0(i.leads)} to ${n0(leads2)} leads`, jobsAt(leads2, booking, close), margin),
    lever("book", "Book", booking < 1 ? "Book 5 more of every 100 leads" : "You already book every lead", `${pct(booking)} to ${pct(booking2)} booked`, jobsAt(i.leads, booking2, close), margin),
    lever("convert", "Convert", close < 1 ? "Close 3 more of every 100 booked" : "You already close everyone booked", `${pct(close)} to ${pct(close2)} closed`, jobsAt(i.leads, booking, close2), margin),
    lever("deliver", "Deliver", "Keep 1 more point of margin", `${pct(margin, 1)} to ${pct(margin2, 1)} margin`, i.jobs, margin2),
  ];
  const allJobs = jobsAt(leads2, booking2, close2);
  const allProfit = allJobs * avg * margin2 - profit;

  const told = (key: keyof Told, unit: "$" | "%") => {
    const v = i.told[key];
    return v == null ? "Didn't know" : unit === "$" ? usd(v) : `${Number(v.toFixed(1))}%`;
  };
  const perHundred = Math.round((perCustomer / avg) * 100);
  const missed = i.leads - i.booked;
  const lost = i.booked - i.jobs;
  const keep = of100(margin);
  const kept = keep >= 0 ? `You keep $${keep} of every $100 before overhead.` : `The work costs $${-keep} more than every $100 you charge.`;
  const unknown = Object.values(i.told).filter((v) => v == null).length;

  return {
    period: periodLabel(i.to),
    headline: `${i.marketing > 0 ? `You pay ${usd(perLead)} for a lead, but ${usd(perCustomer)} to win a customer. ` : ""}Out of every 100 leads, ${of100(booking)} get booked and ${of100(i.jobs / i.leads)} buy.`,
    pillars: [
      { key: "attract", name: "Attract", value: n0(i.leads), label: "leads came in", cost: usd(perLead), costLabel: "for each lead" },
      { key: "book", name: "Book", value: n0(i.booked), label: "got booked", cost: usd(i.marketing / i.booked), costLabel: "for each one booked" },
      { key: "convert", name: "Convert", value: n0(i.jobs), label: "jobs sold", cost: usd(perCustomer), costLabel: "to win each customer" },
      { key: "deliver", name: "Deliver", value: usd(profit), label: "gross profit", cost: usd(Math.abs(perJobAfter)), costLabel: perJobAfter < 0 ? "lost on each job" : "left on each job" },
    ],
    between: [
      { value: pct(booking), label: "booked" },
      { value: pct(close), label: "closed" },
      { value: pct(margin), label: "margin" },
    ],
    numbers: [
      { label: "Cost per lead", told: told("costPerLead", "$"), found: usd(perLead), means: "What you pay to make the phone ring." },
      { label: "Booking rate", told: told("bookingRate", "%"), found: pct(booking), means: `For every 100 leads, ${100 - of100(booking)} never make it to the calendar.` },
      { label: "Close rate", told: told("closeRate", "%"), found: pct(close), means: `For every 100 booked, ${100 - of100(close)} don't buy.` },
      { label: "Cost to win a customer", told: told("costPerCustomer", "$"), found: usd(perCustomer), means: `That's $${perHundred} of every $100 you sell, before you do the work.` },
      { label: "Average job", told: told("averageJob", "$"), found: usd(avg), means: "What each customer is worth on day one." },
      { label: "Gross margin", told: told("grossMargin", "%"), found: pct(margin), means: kept },
    ],
    asked: unknown < TOLD_FIELDS.length,
    unknown,
    levers,
    biggest: levers.reduce((a, b) => (b.moreProfit > a.moreProfit ? b : a)),
    together: {
      moreJobs: allJobs - i.jobs,
      moreProfit: allProfit,
      jobs: `${n0(i.jobs)} to ${n0(allJobs)} jobs`,
      summary:
        allProfit > 0
          ? `Same marketing budget. A small step in each pillar. About ${about(allProfit)} more gross profit a year${i.marketing > 0 ? `, and the cost to win a customer goes from ${usd(perCustomer)} to ${usd(i.marketing / allJobs)}` : ""}.`
          : "Right now the work costs more than it brings in, so selling more of it loses more. Margin comes first.",
    },
    questions: [
      { key: "attract", name: "Attract", see: i.marketing > 0 ? `You pay ${usd(perLead)} for each lead.` : `${n0(i.leads)} leads came in with no marketing spend.`, ask: "Which lead sources turn into jobs, and which just ring the phone?" },
      {
        key: "book", name: "Book",
        see: missed === 0 ? "Every lead got booked." : `${n0(missed)} leads never got booked.${i.marketing > 0 ? ` You paid about ${about(missed * perLead)} for them.` : ""}`,
        ask: "Who answers, who calls back, and what happens after hours?",
      },
      {
        key: "convert", name: "Convert",
        see: `${lost === 0 ? "Everyone booked bought." : `${n0(lost)} of the people booked didn't buy.`} Your average job is ${usd(avg)}.`,
        ask: "Does anyone follow up on open quotes? Does everyone who sells close at the same rate?",
      },
      { key: "deliver", name: "Deliver", see: kept, ask: "Which jobs make money and which ones don't? When did you last change your prices?" },
    ],
    start: i.start,
  };
}
