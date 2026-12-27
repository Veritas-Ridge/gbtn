// What a Financials range is measured against, and the tiles that show it. Pure
// (no server imports, no React) so the rules can be checked offline.
//
// The rule is like with like. One month compares with the month before, the same
// as Home. A longer range compares with the same months a year earlier, or with
// the full stretch right before it. When neither is fully loaded there is no
// comparison: eleven months against one reads as growth that never happened.

import { BENCHMARKS } from "./analysis";
import { aggregatePL, money, percent, ratio, type Period, type PLMetrics } from "./metrics";
import { change, diff, marginTone, type Tile } from "./scoreboard";

/** Months since year 0, from the date-only string. Never Date, which shifts a day in Arizona. */
function monthNo(p: Period | undefined): number | null {
  const m = p?.periodEnd?.match(/^(\d{4})-(\d{2})/);
  return m ? Number(m[1]) * 12 + Number(m[2]) - 1 : null;
}

const active = (p: Period) => Boolean(p.pl && (p.pl.revenue || p.pl.cogs || p.pl.opex));

export function rangeLabel(slice: Period[]): string {
  if (slice.length === 0) return "";
  const last = slice[slice.length - 1].label;
  return slice.length === 1 ? last : `${slice[0].label} to ${last}`;
}

/** One Period over several months: P&L lines add up, the balance sheet is the last one in range. */
export function combine(slice: Period[]): Period {
  return {
    label: rangeLabel(slice),
    periodEnd: slice[slice.length - 1]?.periodEnd ?? null,
    pl: aggregatePL(slice.flatMap((p) => (p.pl ? [p.pl] : []))),
    bs: slice.findLast((p) => p.bs)?.bs ?? null,
  };
}

/** The months to compare [start..end] with, or null when no fair match is loaded. */
export function baselineFor(periods: Period[], start: number, end: number): Period[] | null {
  const now = periods.slice(start, end + 1);
  if (now.length === 0) return null;
  if (now.length === 1) return start > 0 ? [periods[start - 1]] : null;
  const months = now.map(monthNo);
  if (months.some((m) => m === null) || now.some((p) => !p.pl)) return null;

  const fair = (list: (Period | undefined)[]): Period[] | null => {
    const found = list.filter((p): p is Period => Boolean(p?.pl));
    // The first month must have activity, or a business that opened partway
    // through the earlier stretch would look like it grew.
    return found.length === list.length && active(found[0]) ? found : null;
  };
  const at = (m: number) => periods.find((p) => monthNo(p) === m);
  const first = months[0]!;
  const last = months[months.length - 1]!;

  const yearAgo = last - first < 12 ? fair(months.map((m) => at(m! - 12))) : null;
  if (yearAgo) return yearAgo;
  const unbroken = last - first === now.length - 1;
  return unbroken ? fair(months.map((m) => at(m! - now.length))) : null;
}

const NA = "Not available";
const pts = (n: number) => `${n.toFixed(1)} pts`;

/** Better than before isn't healthy: no green on a number that is still in trouble. */
const temper = (c: ReturnType<typeof change>, trouble: boolean): ReturnType<typeof change> =>
  trouble && c.tone === "good" ? { ...c, tone: "plain" } : c;

const marginOf = (pl: PLMetrics | null | undefined, key: "grossMargin" | "ebitdaMargin") =>
  pl && pl.revenue > 0 ? pl[key] : null;

export type RangeSummary = {
  label: string;
  comparedWith: string | null;
  tiles: Tile[];
  /** The month the balance sheet numbers are from. */
  balanceAsOf: string | null;
  current: Period;
  baseline: Period | null;
};

export function summarizeRange(periods: Period[], start: number, end: number): RangeSummary {
  const now = periods.slice(start, end + 1);
  const base = baselineFor(periods, start, end);
  const current = combine(now);
  const baseline = base ? combine(base) : null;
  const pl = current.pl;
  const was = baseline?.pl ?? null;
  const tiles: Tile[] = [];

  if (pl) {
    const before = was && was.revenue > 0 ? was.revenue : null;
    const gm = marginOf(pl, "grossMargin");
    const em = marginOf(pl, "ebitdaMargin");
    tiles.push(
      {
        label: "Revenue",
        value: money(pl.revenue),
        ...change(before === null ? null : ((pl.revenue - before) / before) * 100, 0.05, (n) => `${n.toFixed(1)}%`),
        sub: before === null ? null : `Was ${money(before)}`,
      },
      {
        label: "Gross margin",
        value: gm === null ? NA : percent(gm),
        ...temper(change(diff(gm, marginOf(was, "grossMargin")), 0.05, pts), gm !== null && gm < BENCHMARKS.grossMargin.critical),
        sub: `Gross profit ${money(pl.grossProfit)}`,
      },
      {
        label: "EBITDA margin",
        value: em === null ? NA : percent(em),
        ...temper(change(diff(em, marginOf(was, "ebitdaMargin")), 0.05, pts), marginTone(em) === "bad"),
        sub: `EBITDA ${money(pl.ebitda)}`,
      }
    );
  }

  // The balance sheet is a snapshot, so it compares with the matching month of
  // the earlier stretch and not with whichever month happens to have one.
  const at = now.findLastIndex((p) => p.bs);
  const bs = at < 0 ? null : now[at].bs;
  if (bs) {
    const then = base?.[at]?.bs ?? null;
    const cr = bs.currentLiabilities > 0 ? bs.currentRatio : null;
    const crThen = then && then.currentLiabilities > 0 ? then.currentRatio : null;
    tiles.push(
      {
        label: "Cash",
        value: money(bs.cash),
        ...temper(change(diff(bs.cash, then?.cash), 1, money), bs.cash < 0),
        sub: cr === null ? null : `Quick ratio ${ratio(bs.quickRatio)}`,
      },
      {
        label: "Current ratio",
        value: cr === null ? NA : ratio(cr),
        ...temper(change(diff(cr, crThen), 0.005, (n) => n.toFixed(2)), cr !== null && cr < BENCHMARKS.currentRatio.critical),
        sub: `Working capital ${money(bs.workingCapital)}`,
      },
      {
        label: "Equity",
        value: money(bs.equity),
        ...temper(change(diff(bs.equity, then?.equity), 1, money), bs.equity < 0),
        sub: bs.equity > 0 ? `Debt to equity ${ratio(bs.debtToEquity)}` : null,
      }
    );
  }

  const compared = tiles.some((t) => t.note !== null);
  return {
    label: current.label,
    comparedWith: compared && base ? rangeLabel(base) : null,
    tiles,
    balanceAsOf: bs ? now[at].label : null,
    current,
    baseline,
  };
}
