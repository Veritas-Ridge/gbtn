// The Vantage board: one month of a business as a flow. Leads, booked, sold,
// finished, with what each pillar did and what it cost. Laid out after the
// Pillars page in Razzle, Floor Daddy's own app.
//
// Pure (no server imports): the levers run the same math in the browser.
//
// A number nobody measures stays null and the board says so. It never becomes a
// zero. There are no goals here, because the portal doesn't hold a budget by
// month, so nothing is called ahead or behind.

import type { PillarsReport } from "@/lib/financials/pillars";
import { n0, periodLabel, usd, type GutCheckInputs } from "@/lib/gut-check-report/model";
import type { Snapshot } from "@/lib/operating/snapshots";
import type { FunnelRow } from "@/lib/ops/levers";

type N = number | null;

export type FlowMonth = {
  /** "2026-11", or "year" for a Gut Check's twelve months. */
  ym: string;
  leads: N;
  booked: N;
  sold: N;
  done: N;
  /** Dollars sold. */
  sales: N;
  doneValue: N;
  marketing: N;
  /** Shares, 0 to 1. */
  bookRate: N;
  closeRate: N;
  /** From the books. */
  revenue: N;
  deliverCost: N;
  bookCost: N;
  convertCost: N;
  margin: N;
};

/** What the second pillar counts, in the client's own terms. */
export type Words = { booked: string; rate: string; one: string };
const BOOKED: Words = { booked: "Booked", rate: "booked", one: "booked appointment" };
const QUOTED: Words = { booked: "Quotes written", rate: "quoted", one: "quote" };

export type Flow = {
  /** Newest first. */
  months: FlowMonth[];
  words: Words;
  /** True when leads or jobs are counted somewhere, not only dollars in the books. */
  counted: boolean;
  /** How each number is counted, for the person reading it. */
  notes: string[];
};

export const NO_MONTH: Omit<FlowMonth, "ym"> = {
  leads: null, booked: null, sold: null, done: null, sales: null, doneValue: null, marketing: null,
  bookRate: null, closeRate: null, revenue: null, deliverCost: null, bookCost: null, convertCost: null, margin: null,
};

const over = (a: N, b: N): N => (a != null && b ? a / b : null);
/** A rate above 100% means the two counts don't cover the same people, so there is no rate. */
const rate = (a: N, b: N): N => {
  const r = over(a, b);
  return r != null && r <= 1 ? r : null;
};
const above0 = (v: number | null | undefined): N => (v != null && v > 0 ? v : null);

export function buildFlow(src: {
  books: PillarsReport | null;
  systems: { name: string; read: Snapshot | null }[];
  /** Floor Daddy's monthly scorecard from Razzle. It counts every stage itself. */
  funnel: FunnelRow[] | null;
}): Flow {
  const by = new Map<string, FlowMonth>();
  const at = (ym: string) => {
    const m = by.get(ym) ?? { ym, ...NO_MONTH };
    by.set(ym, m);
    return m;
  };
  const notes: string[] = [];
  let words = BOOKED;
  let counted = false;

  for (const b of src.books?.months ?? []) {
    const m = at(b.end.slice(0, 7));
    m.revenue = b.revenue;
    m.marketing = above0(b.cost.attract);
    m.bookCost = above0(b.cost.book);
    m.convertCost = above0(b.cost.convert);
    m.deliverCost = above0(b.cost.deliver);
    m.margin = b.grossMargin == null ? null : b.grossMargin / 100;
  }

  const funnel = src.funnel ?? [];
  if (funnel.length) {
    counted = true;
    for (const r of funnel) {
      const v = r.value == null || r.value === "" ? NaN : Number(r.value);
      if (!Number.isFinite(v)) continue;
      const m = at(r.month.slice(0, 7));
      if (r.slug === "leads") m.leads = v;
      else if (r.slug === "appointments_booked") m.booked = v;
      else if (r.slug === "jobs_sold") m.sold = v;
      else if (r.slug === "jobs_completed") m.done = v;
      else if (r.slug === "marketing_spend") m.marketing = above0(v);
      else if (r.slug === "book_rate") m.bookRate = v / 100;
      else if (r.slug === "booked_close_rate") m.closeRate = v / 100;
      else if (r.slug === "sold_gm_pct") m.margin = v / 100;
    }
    for (const r of funnel) {
      const m = by.get(r.month.slice(0, 7));
      if (r.slug === "avg_ticket" && r.value != null && m?.sold != null) m.sales = m.sold * Number(r.value);
    }
    notes.push(
      "Leads, appointments, jobs, marketing spend, margin and both rates come from Razzle. Sales is jobs sold times the average ticket.",
      "Razzle measures its rates on their own terms, so they are close to the numbers beside them, not an exact match."
    );
  } else {
    // A system counts from its first month with anything in it. Before that the
    // client wasn't using it yet, which isn't the same as having no leads.
    const crm = src.systems.find((s) => s.read?.kind === "leads");
    const jobs = src.systems.find((s) => s.read?.kind === "jobs");
    if (crm?.read?.kind === "leads") {
      const from = crm.read.months.findIndex((m) => m.leads > 0);
      for (const x of from < 0 ? [] : crm.read.months.slice(from)) {
        counted = true;
        const m = at(x.ym);
        m.leads = x.leads;
        if (!jobs) {
          m.sold = x.won;
          m.sales = x.wonValue;
        }
      }
      notes.push(`Leads are new opportunities in the ${crm.name}, by the month they came in.`);
      if (!jobs) notes.push(`Jobs sold are those same leads, marked won in the ${crm.name} so far.`);
    }
    if (jobs?.read?.kind === "jobs") {
      words = QUOTED;
      const quotesFrom = jobs.read.months.findIndex((m) => m.quotes > 0);
      const doneFrom = jobs.read.months.findIndex((m) => m.completed > 0);
      jobs.read.months.forEach((x, i) => {
        if (quotesFrom >= 0 && i >= quotesFrom) {
          counted = true;
          const m = at(x.ym);
          m.booked = x.quotes;
          m.sold = x.won;
          m.sales = x.wonValue;
        }
        if (doneFrom >= 0 && i >= doneFrom) {
          counted = true;
          const m = at(x.ym);
          m.done = x.completed;
          m.doneValue = x.completedValue;
        }
      });
      notes.push(
        `Quotes are counted in ${jobs.name} by the month they were written. Jobs sold and sales are those same quotes, won so far, so a recent month keeps growing.`,
        `Jobs finished are the ones marked complete in ${jobs.name} that month, whenever they were sold.`
      );
      if (crm) notes.push(`Leads and quotes come from two systems, so the share quoted is close, not exact.`);
    }
    for (const m of by.values()) {
      m.bookRate = rate(m.booked, m.leads);
      m.closeRate = rate(m.sold, m.booked);
    }
  }
  if (src.books) {
    notes.push(
      funnel.length
        ? "Revenue and the cost of each pillar come from QuickBooks."
        : "Marketing spend is everything the books put under Attract, marketing pay included. Revenue, margin and the cost of each pillar come from QuickBooks."
    );
  }
  return { months: [...by.values()].sort((a, b) => (a.ym < b.ym ? 1 : -1)), words, counted, notes };
}

/** A published Gut Check as one twelve month period, for a client with no systems connected. */
export function flowFromGutCheck(i: GutCheckInputs): Flow {
  return {
    months: [
      {
        ...NO_MONTH,
        ym: "year",
        leads: i.leads, booked: i.booked, sold: i.jobs, sales: i.sales, marketing: above0(i.marketing), revenue: i.sales,
        bookRate: i.booked / i.leads, closeRate: i.jobs / i.booked, deliverCost: above0(i.directCost), margin: (i.sales - i.directCost) / i.sales,
      },
    ],
    words: BOOKED,
    counted: true,
    notes: [`Every number comes from your Gut Check, ${periodLabel(i.to)}.`],
  };
}

const NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
export const monthName = (ym: string) => `${NAMES[Number(ym.slice(5)) - 1]} ${ym.slice(0, 4)}`;

/** The last month that's over, else the newest there is. A month still running always looks slow. */
export const lastFull = (months: FlowMonth[], thisMonth: string): FlowMonth | null =>
  months.find((m) => m.ym < thisMonth) ?? months[0] ?? null;

type Count = "leads" | "booked" | "sold" | "done";
/** The average of the three full months before this one, or null without all three. Under two a month says nothing. */
export function usual(months: FlowMonth[], of: FlowMonth, key: Count): N {
  const before = months.filter((m) => m.ym < of.ym).slice(0, 3).map((m) => m[key]);
  const known = before.filter((v): v is number => v != null);
  const avg = known.reduce((a, b) => a + b, 0) / 3;
  return known.length === 3 && avg >= 2 ? avg : null;
}

/** Monday to Friday, from the first of the month to its end or to `today` if it's still running. */
export function workingDays(ym: string, today?: string): number {
  const [y, m] = ym.split("-").map(Number);
  const last = today?.startsWith(ym) ? Number(today.slice(8, 10)) : new Date(Date.UTC(y, m, 0)).getUTCDate();
  let n = 0;
  for (let d = 1; d <= last; d++) if (new Date(Date.UTC(y, m - 1, d)).getUTCDay() % 6 !== 0) n++;
  return n;
}

export const share = (v: number) => `${(v * 100).toFixed(1).replace(/\.0$/, "")}%`;

export type PillarCard = {
  key: "attract" | "book" | "convert" | "deliver";
  name: string;
  /** Null: nobody counts it yet, and `label` says what would. */
  value: string | null;
  label: string;
  lines: { label: string; value: string }[];
};

export function pillarCards(m: FlowMonth, w: Words): PillarCard[] {
  const lines = (...rows: [string, N, (v: number) => string][]) =>
    rows.flatMap(([label, v, f]) => (v == null || !Number.isFinite(v) ? [] : [{ label, value: f(v) }]));
  const card = (key: PillarCard["key"], name: string, v: N, label: string, missing: string, rows: PillarCard["lines"]): PillarCard => ({
    key, name, value: v == null ? null : n0(v), label: v == null ? missing : label, lines: rows,
  });
  const lost = m.leads != null && m.booked != null && m.leads >= m.booked ? m.leads - m.booked : null;
  return [
    card("attract", "Attract", m.leads, "leads came in", "Connect a CRM to count leads", lines(
      ["Marketing spend", m.marketing, usd],
      ["Cost per lead", over(m.marketing, m.leads), usd],
      [`Cost per ${w.one}`, over(m.marketing, m.booked), usd],
    )),
    card("book", "Book", m.booked, w === QUOTED ? "quotes written" : "got booked", "Connect a scheduling or job system to count bookings", lines(
      [`Share of leads ${w.rate}`, m.bookRate, share],
      [`Leads not ${w.rate}`, lost, n0],
      ["Cost of booking", m.bookCost, usd],
    )),
    card("convert", "Convert", m.sold, "jobs sold", "Connect a CRM or job system to count jobs sold", lines(
      ["Sales", m.sales, usd],
      ["Close rate", m.closeRate, share],
      ["Average job", over(m.sales, m.sold), usd],
      ["Marketing cost per job sold", over(m.marketing, m.sold), usd],
      ["Cost of selling", m.convertCost, usd],
    )),
    card("deliver", "Deliver", m.done, "jobs finished", "Connect a job system to count jobs finished", lines(
      ["Value finished", m.doneValue, usd],
      ["Revenue in the books", m.revenue, usd],
      ["Cost of doing the work", m.deliverCost, usd],
      ["Gross margin", m.margin, share],
    )),
  ];
}

export type Balance = { state: "even" | "behind" | "room"; diff: number };
/** What gets sold against what gets finished, per working day. */
export function balanceOf(sold: number, finished: number): Balance {
  const diff = sold - finished;
  // Within a tenth of the pace is even: a small shop sells less than one job a day.
  if (Math.abs(diff) <= Math.max(sold, finished) * 0.1) return { state: "even", diff };
  return { state: diff > 0 ? "behind" : "room", diff };
}

// ── The levers ───────────────────────────────────────────────────────────────

export type LeverKey = "goal" | "ticket" | "close" | "book" | "cpl" | "capacity" | "deposit" | "margin";
export type LeverStart = { value: number; min: number; max: number; step: number; measured: boolean };
export type LeverSet = { month: string; days: number; levers: Partial<Record<LeverKey, LeverStart>> };

/** Null when a rate or the average job isn't measured: the chain would rest on a guess. */
export function leverSet(m: FlowMonth | null): LeverSet | null {
  if (!m || m.ym === "year") return null;
  const ticket = above0(over(m.sales, m.sold));
  if (!ticket || !m.sales || !m.sold || !m.bookRate || !m.closeRate) return null;
  const days = workingDays(m.ym);

  /** A dial from a quarter to three times where it starts, in steps that suit its size. */
  const dial = (v: number, measured = true): LeverStart => {
    const step = v >= 500_000 ? 10_000 : v >= 50_000 ? 1_000 : v >= 2_000 ? 100 : v >= 200 ? 5 : v >= 10 ? 1 : 0.1;
    const snap = (x: number) => Number(Math.max(step, Math.round(x / step) * step).toFixed(1));
    return { value: snap(v), min: snap(v / 4), max: snap(v * 3), step, measured };
  };
  const percent = (v: number, min = 1, max = 100): LeverStart => {
    const value = Math.max(0.5, Math.round(v * 200) / 2);
    return { value, min: Math.min(min, value), max: Math.max(max, value), step: 0.5, measured: true };
  };
  const cpl = above0(over(m.marketing, m.leads));
  return {
    month: m.ym,
    days,
    levers: {
      goal: dial(m.sales),
      ticket: dial(ticket),
      close: percent(m.closeRate),
      book: percent(m.bookRate),
      ...(cpl ? { cpl: dial(cpl) } : {}),
      capacity: m.done ? dial(m.done / days) : dial(m.sold / days, false),
      deposit: { value: 50, min: 0, max: 100, step: 5, measured: false },
      ...(m.margin != null && m.margin > 0 ? { margin: percent(m.margin) } : {}),
    },
  };
}

/** What a goal takes, worked backwards: sales, then jobs, bookings, leads and spend. */
export function whatItTakes(v: Partial<Record<LeverKey, number>>, days: number) {
  const jobs = v.goal! / v.ticket!;
  const booked = jobs / (v.close! / 100);
  const leads = booked / (v.book! / 100);
  const spend = v.cpl == null ? null : leads * v.cpl;
  const soldADay = jobs / days;
  const doneADay = Math.min(soldADay, v.capacity!);
  const doneValue = doneADay * days * v.ticket!;
  const deposits = v.goal! * (v.deposit! / 100);
  const balances = doneValue * (1 - v.deposit! / 100);
  return {
    jobs, booked, leads, spend, soldADay,
    done: doneADay * days, doneValue, deposits, balances,
    cash: deposits + balances,
    grossProfit: v.margin == null ? null : doneValue * (v.margin / 100),
    balance: balanceOf(soldADay, v.capacity!),
  };
}

