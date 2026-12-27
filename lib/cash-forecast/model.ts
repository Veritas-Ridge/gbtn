// The 13 week cash forecast: what's in the bank, plus money due in, less
// money due out, week by week.
//
// Two kinds of money go in:
//   Open documents  invoices and bills already in QuickBooks, by due date.
//   Plan items      everything not on paper yet: new sales, payroll, rent,
//                   loans, taxes. Amounts are always positive; `direction`
//                   says which way the money moves.
//
// Week 1 runs from the day of the pull to that Sunday, so nothing that already
// cleared this week is counted again. Weeks 2 to 13 run Monday to Sunday.
//
// Pure: no server imports, no I/O. The editor ("use client") imports it.

export const WEEKS = 13;
/** Overdue money with no date is spread over this many days from the pull. */
export const CATCH_UP_DAYS = 28;
/** Invoices further past due than this aren't counted until someone gives them a date. */
export const STALE_DAYS = 90;

export type Direction = "in" | "out";
export const CADENCES = ["spread", "weekly", "biweekly", "semimonthly", "monthly", "quarterly", "once"] as const;
export type Cadence = (typeof CADENCES)[number];
export const CADENCE_LABEL: Record<Cadence, string> = {
  spread: "Every week, spread evenly",
  weekly: "Weekly, on a set day",
  biweekly: "Every two weeks",
  semimonthly: "Twice a month",
  monthly: "Monthly",
  quarterly: "Every three months",
  once: "Once",
};

export type PlanItem = {
  id: string;
  direction: Direction;
  label: string;
  /** Per occurrence, always positive. For "spread", per week. */
  amount: number;
  cadence: Cadence;
  /** First (or any past) date it happens. Null only for "spread". */
  date: string | null;
  /**
   * Weeks after the pull before this starts counting, because open invoices or
   * bills already cover that stretch. Relative to the pull, not a fixed date:
   * each refresh brings new documents in and moves the line forward with them.
   */
  coveredWeeks: number;
};

export type CashAccount = { id: string; name: string; balance: number; kind: "bank" | "undeposited" };
export type OpenDoc = { id: string; party: string; number: string | null; due: string; balance: number };

/** One read of QuickBooks. */
export type CashPull = {
  asOf: string;
  accounts: CashAccount[];
  invoices: OpenDoc[];
  bills: OpenDoc[];
  /** Ledger balances, to spot credits that were never applied. */
  arLedger: number;
  apLedger: number;
  cards: number;
};

export type ForecastSettings = {
  minCash: number | null;
  /** How many days after the due date customers usually pay. */
  lateDays: number;
  /** Which accounts count. Unlisted: bank accounts yes, undeposited funds no. */
  accounts: Record<string, boolean>;
  /** Per document ("invoice:12", "bill:9"): an expected date, or "skip". */
  dates: Record<string, string>;
};
export const DEFAULT_SETTINGS: ForecastSettings = { minCash: null, lateDays: 0, accounts: {}, dates: {} };

export type WeekStatus = "ok" | "low" | "out";
export type ForecastWeek = { start: string; end: string; cashIn: number; cashOut: number; ending: number; status: WeekStatus };
export type ForecastLine = { key: string; label: string; direction: Direction; weeks: number[]; total: number };
export type Forecast = {
  asOf: string;
  opening: number;
  minCash: number | null;
  weeks: ForecastWeek[];
  lines: ForecastLine[];
  /** Index of the week with the least cash. */
  lowest: number;
  /** Weeks under the minimum, or under zero when no minimum is set. */
  weeksBelow: number;
  notes: string[];
};

// ── Days, as whole numbers since 1970 (no time zones to get wrong) ──────────

const DAY = 86_400_000;
export const toDay = (iso: string) => Math.round(Date.parse(`${iso}T00:00:00Z`) / DAY);
export const toIso = (day: number) => new Date(day * DAY).toISOString().slice(0, 10);
export function isIsoDate(v: unknown): v is string {
  return typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(toDay(v)) && toIso(toDay(v)) === v;
}
/** Monday of the week a day falls in. 1970-01-01 was a Thursday. */
export const mondayOf = (day: number) => day - ((((day + 3) % 7) + 7) % 7);

const monthDay = (y: number, m: number, d: number) => {
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return Date.UTC(y, m, Math.min(d, last)) / DAY;
};

/** Every day an item falls on, from `from` to `to` inclusive. Not for "spread". */
export function occurrences(item: Pick<PlanItem, "cadence" | "date">, from: number, to: number): number[] {
  if (!item.date || item.cadence === "spread") return [];
  const start = toDay(item.date);
  const out: number[] = [];
  const add = (d: number) => {
    if (d >= start && d >= from && d <= to) out.push(d);
  };
  if (item.cadence === "once") add(start);
  else if (item.cadence === "weekly" || item.cadence === "biweekly") {
    const step = item.cadence === "weekly" ? 7 : 14;
    for (let d = start + Math.max(0, Math.ceil((from - start) / step)) * step; d <= to; d += step) add(d);
  } else {
    const s = new Date(start * DAY);
    const dom = s.getUTCDate();
    const step = item.cadence === "quarterly" ? 3 : 1;
    // The second half of a twice a month pair sits 15 days from the first.
    const days = item.cadence === "semimonthly" ? (dom <= 15 ? [dom, dom + 15] : [dom - 15, dom]) : [dom];
    for (let k = 0; ; k += step) {
      const y = s.getUTCFullYear();
      const m = s.getUTCMonth() + k;
      if (monthDay(y, m, 1) > to) break;
      for (const d of days) add(monthDay(y, m, d));
    }
  }
  return out;
}

export const accountCounts = (a: CashAccount, s: ForecastSettings) => s.accounts[a.id] ?? a.kind === "bank";
const sum = (xs: number[]) => xs.reduce((t, x) => t + x, 0);
const money = (n: number) => `${n < 0 ? "-" : ""}$${Math.round(Math.abs(n)).toLocaleString("en-US")}`;
export const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/**
 * The share of open invoices still worth collecting. When the ledger shows
 * less than the invoices add up to, the difference is usually payments and
 * credits not yet matched to an invoice: money already in the bank.
 */
export function collectibleShare(pull: CashPull): number {
  const open = sum(pull.invoices.map((d) => d.balance));
  if (open <= 0) return 1;
  return Math.min(1, Math.max(0, pull.arLedger / open));
}

export function buildForecast(pull: CashPull, settings: ForecastSettings, items: PlanItem[]): Forecast {
  const asOf = toDay(pull.asOf);
  const firstMonday = mondayOf(asOf);
  const horizon = firstMonday + WEEKS * 7 - 1;
  const weekOf = (day: number) => Math.floor((day - firstMonday) / 7);
  const notes: string[] = [];

  const blank = () => new Array<number>(WEEKS).fill(0);
  const put = (row: number[], day: number, amount: number) => {
    const d = Math.max(day, asOf);
    if (d <= horizon) row[weekOf(d)] += amount;
  };
  const spread = (row: number[], from: number, days: number, amount: number) => {
    if (amount === 0) return;
    for (let i = 0; i < days; i++) put(row, from + i, amount / days);
  };

  // ── Cash on hand ──
  const counted = pull.accounts.filter((a) => accountCounts(a, settings));
  const opening = sum(counted.map((a) => a.balance));
  const undeposited = sum(pull.accounts.filter((a) => a.kind === "undeposited" && !accountCounts(a, settings)).map((a) => a.balance));
  if (Math.abs(undeposited) >= 1) {
    notes.push(`${money(undeposited)} sits in undeposited funds and isn't counted. Turn it on if it's really on its way to the bank.`);
  }

  // ── Open invoices and bills ──
  const documents = (docs: OpenDoc[], kind: "invoice" | "bill", share: number, late: number) => {
    const row = blank();
    let overdue = 0;
    let stale = 0;
    let staleCount = 0;
    for (const d of docs) {
      const amount = d.balance * share;
      const set = settings.dates[`${kind}:${d.id}`];
      if (set === "skip") continue;
      if (set) {
        put(row, toDay(set), amount);
        continue;
      }
      const due = toDay(d.due);
      if (due + late >= asOf) put(row, due + late, amount);
      else if (kind === "invoice" && asOf - due > STALE_DAYS) {
        stale += amount;
        staleCount++;
      } else overdue += amount;
    }
    spread(row, asOf, CATCH_UP_DAYS, overdue);
    return { row, overdue, stale, staleCount };
  };
  const share = collectibleShare(pull);
  const ar = documents(pull.invoices, "invoice", share, settings.lateDays);
  const ap = documents(pull.bills, "bill", 1, 0);
  if (ar.overdue >= 1) notes.push(`${money(ar.overdue)} of late invoices is spread over the next four weeks. Set a date on the big ones.`);
  if (ar.stale >= 1) notes.push(`${plural(ar.staleCount, "invoice")} more than ${STALE_DAYS} days late (${money(ar.stale)}) ${ar.staleCount === 1 ? "isn't" : "aren't"} counted unless you set a date.`);
  if (ap.overdue >= 1) notes.push(`${money(ap.overdue)} of late bills is spread over the next four weeks.`);
  const openAr = sum(pull.invoices.map((d) => d.balance));
  if (share < 0.99) {
    notes.push(`QuickBooks holds ${money(openAr - Math.max(0, pull.arLedger))} of customer payments or credits not matched to invoices, so open invoices are counted at ${Math.round(share * 100)}%.`);
  }
  const openAp = sum(pull.bills.map((d) => d.balance));
  if (openAp - pull.apLedger > Math.max(500, openAp * 0.01)) {
    notes.push(`QuickBooks holds ${money(openAp - pull.apLedger)} of vendor payments or credits not matched to bills, so bills due may be overstated.`);
  }

  const lines: ForecastLine[] = [];
  const line = (key: string, label: string, direction: Direction, weeks: number[]) => {
    const total = sum(weeks);
    if (total !== 0) lines.push({ key, label, direction, weeks, total });
  };
  line("open_invoices", "Open invoices", "in", ar.row);
  line("open_bills", "Open bills", "out", ap.row);

  // ── Plan items ──
  let missed = 0;
  for (const it of items) {
    const row = blank();
    const from = asOf + Math.round(it.coveredWeeks * 7);
    if (it.cadence === "spread") for (let d = from; d <= horizon; d++) put(row, d, it.amount / 7);
    else for (const d of occurrences(it, from, horizon)) put(row, d, it.amount);
    if (it.cadence === "once" && it.date && toDay(it.date) < asOf) missed++;
    line(it.id, it.label, it.direction, row);
  }
  if (missed) notes.push(`${plural(missed, "one time item")} dated before ${pull.asOf} ${missed === 1 ? "is" : "are"} no longer counted. Change the date if the money hasn't moved.`);
  lines.sort((a, b) => (a.direction === b.direction ? 0 : a.direction === "in" ? -1 : 1));

  // ── Week by week ──
  const weeks: ForecastWeek[] = [];
  let ending = opening;
  for (let i = 0; i < WEEKS; i++) {
    const of = (dir: Direction) => sum(lines.filter((l) => l.direction === dir).map((l) => l.weeks[i]));
    const cashIn = of("in");
    const cashOut = of("out");
    ending += cashIn - cashOut;
    weeks.push({
      start: toIso(i === 0 ? asOf : firstMonday + i * 7),
      end: toIso(firstMonday + i * 7 + 6),
      cashIn,
      cashOut,
      ending,
      status: ending < 0 ? "out" : settings.minCash != null && ending < settings.minCash ? "low" : "ok",
    });
  }
  return {
    asOf: pull.asOf,
    opening,
    minCash: settings.minCash,
    weeks,
    lines,
    lowest: weeks.reduce((best, w, i) => (w.ending < weeks[best].ending ? i : best), 0),
    weeksBelow: weeks.filter((w) => w.status !== "ok").length,
    notes,
  };
}

// ── Weekly check ────────────────────────────────────────────────────────────

/** The forecast as it stood the first time it was refreshed in a given week. */
export type SavedWeek = { weekStart: string; takenOn: string; opening: number; ending: number[] };
export type CheckRow = { weekStart: string; forecast: number; actual: number | null; difference: number | null };

/**
 * Last week's forecast against what QuickBooks held at the start of this one.
 * The actual only counts when it was read by Tuesday; later than that, the new
 * week's money is already mixed in.
 */
export function weeklyCheck(saved: SavedWeek[], limit = 8): CheckRow[] {
  const byWeek = new Map(saved.map((s) => [s.weekStart, s]));
  return [...saved]
    .sort((a, b) => b.weekStart.localeCompare(a.weekStart))
    .map((s) => {
      const nextStart = toDay(s.weekStart) + 7;
      const next = byWeek.get(toIso(nextStart));
      const actual = next && toDay(next.takenOn) <= nextStart + 1 ? next.opening : null;
      return { weekStart: s.weekStart, forecast: s.ending[0], actual, difference: actual == null ? null : actual - s.ending[0] };
    })
    .slice(0, limit);
}
