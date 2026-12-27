// The portal home scoreboard: which number leads, how it reads against target,
// and the chart behind it. Pure (no server imports, no React) so every rule can
// be checked offline. Thresholds come from BENCHMARKS, the same ones analyze()
// uses, so Home can never call a number healthy that Financials flags.

import { BENCHMARKS } from "./analysis";
import { money, percent, ratio, type Period, type PLMetrics } from "./metrics";

/** good = healthy, watch = needs attention, bad = losing money or can't cover bills. */
export type Tone = "good" | "watch" | "bad" | "plain";

export type Tile = { label: string; value: string; note: string | null; tone: Tone; sub: string | null };

export type MarginBar = {
  label: string;
  short: string;
  value: number | null;
  tone: Tone;
  /** Percent of the plot height, measured from the bottom. */
  bottom: number;
  height: number;
  /** The bar is cut at the edge of the chart, so its value is always printed. */
  clipped: boolean;
};

export type Scoreboard = {
  period: string;
  comparedWith: string | null;
  margin: { value: string; tone: Tone; headline: string; detail: string };
  chart: { bars: MarginBar[]; targetAt: number; zeroAt: number; summary: string } | null;
  tiles: Tile[];
};

const CHART_MONTHS = 12;
/** One odd month (a refund, almost no revenue) must not flatten every other bar. */
const CLIP = 40;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const { ebitdaMargin: EM, grossMargin: GM, currentRatio: CR } = BENCHMARKS;

export function marginTone(m: number | null): Tone {
  if (m === null) return "plain";
  return m < EM.critical ? "bad" : m < EM.target ? "watch" : "good";
}

/** The month's margin, or null with no revenue. Rounded so floating point noise
 *  (11.9999999) can't put a month that hit the target below it. */
function marginOf(pl: PLMetrics | null): number | null {
  if (!pl || pl.revenue <= 0 || pl.ebitdaMargin === null) return null;
  return Math.round(pl.ebitdaMargin * 1e4) / 1e4;
}

/** Month from the date-only period end by string, never Date (Arizona shifts a day). */
function shortLabel(p: Period): string {
  const month = p.periodEnd ? MONTHS[Number(p.periodEnd.slice(5, 7)) - 1] : undefined;
  return month ?? p.label.slice(0, 3);
}

/** "4" or "3.6", so a sentence never says "4.0 points". */
const plain = (n: number) => n.toFixed(1).replace(/\.0$/, "");

export function change(delta: number | null, flatBelow: number, text: (abs: number) => string): { note: string | null; tone: Tone } {
  if (delta === null || !Number.isFinite(delta)) return { note: null, tone: "plain" };
  if (Math.abs(delta) < flatBelow) return { note: "No change", tone: "plain" };
  return delta > 0
    ? { note: `Up ${text(Math.abs(delta))}`, tone: "good" }
    : { note: `Down ${text(Math.abs(delta))}`, tone: "watch" };
}

export const diff = (a: number | null | undefined, b: number | null | undefined) => (a == null || b == null ? null : a - b);

function marginBlock(pl: PLMetrics, period: string): Scoreboard["margin"] {
  const m = marginOf(pl);
  if (m === null) {
    return {
      value: "No margin yet",
      tone: "plain",
      headline: `EBITDA was ${money(pl.ebitda)}`,
      detail: `There's no revenue recorded for ${period}, so there's no margin to show.`,
    };
  }
  const tone = marginTone(m);
  const value = percent(m);
  if (m >= EM.target) {
    return {
      value,
      tone,
      headline: m > EM.high ? `Above the ${EM.target}% to ${EM.high}% target` : `On target, ${EM.target}% to ${EM.high}%`,
      detail: `You kept ${money(pl.ebitda)} of ${money(pl.revenue)} in revenue.`,
    };
  }
  const gap = EM.target - m;
  const points = plain(gap);
  return {
    value,
    tone,
    headline: points === "0" ? "Just below target" : `${points} ${points === "1" ? "point" : "points"} below target`,
    detail: `Reaching ${EM.target}% would have added about ${money((gap / 100) * pl.revenue)} that month.`,
  };
}

function marginChart(periods: Period[]): Scoreboard["chart"] {
  const shown = periods.filter((p) => p.pl).slice(-CHART_MONTHS);
  const values = shown.map((p) => marginOf(p.pl));
  const known = values.filter((v): v is number => v !== null);
  if (known.length < 2) return null;

  const clip = (v: number) => Math.max(-CLIP, Math.min(CLIP, v));
  // Headroom above and below is for the printed values.
  const hi = Math.max(EM.target, ...known.map(clip)) * 1.2;
  const lo = Math.min(0, ...known.map(clip)) * 1.3;
  const at = (v: number) => ((v - lo) / (hi - lo)) * 100;
  const zeroAt = at(0);

  const bars = shown.map((p, i): MarginBar => {
    const v = values[i];
    const top = v === null ? zeroAt : at(clip(v));
    return {
      label: p.label,
      short: shortLabel(p),
      value: v,
      tone: marginTone(v),
      bottom: Math.min(zeroAt, top),
      height: Math.abs(top - zeroAt),
      clipped: v !== null && clip(v) !== v,
    };
  });

  const onTarget = known.filter((v) => v >= EM.target).length;
  return {
    bars,
    targetAt: at(EM.target),
    zeroAt,
    summary: `EBITDA margin by month, ${shown[0].label} to ${shown[shown.length - 1].label}. ${onTarget} of ${known.length} months reached the ${EM.target}% target.`,
  };
}

/** Null when the latest month has no P&L, so there is nothing to lead with. */
export function buildScoreboard(periods: Period[]): Scoreboard | null {
  const latest = periods[periods.length - 1];
  const pl = latest?.pl;
  if (!latest || !pl) return null;
  const prev = periods.length > 1 ? periods[periods.length - 2] : null;
  const bs = latest.bs;

  const year = latest.periodEnd?.slice(0, 4) ?? null;
  const ytd = year
    ? periods.filter((p) => p.periodEnd?.slice(0, 4) === year).reduce((t, p) => t + (p.pl?.revenue ?? 0), 0)
    : null;

  const prevRevenue = prev?.pl && prev.pl.revenue > 0 ? prev.pl.revenue : null;
  const revenue = change(prevRevenue === null ? null : ((pl.revenue - prevRevenue) / prevRevenue) * 100, 0.05, (n) => `${n.toFixed(1)}%`);
  const gross = change(diff(pl.grossMargin, prev?.pl?.grossMargin), 0.05, (n) => `${n.toFixed(1)} pts`);

  const tiles: Tile[] = [
    { label: "Revenue", value: money(pl.revenue), ...revenue, sub: ytd === null ? null : `${money(ytd)} so far in ${year}` },
    {
      label: "Gross margin",
      value: pl.grossMargin === null ? "Not available" : percent(pl.grossMargin),
      ...gross,
      sub: `Target is ${GM.target}% or more`,
    },
  ];

  if (bs) {
    const cash = change(diff(bs.cash, prev?.bs?.cash), 1, money);
    const cr = bs.currentLiabilities > 0 ? bs.currentRatio : null;
    tiles.push(
      { label: "Cash", value: money(bs.cash), ...cash, sub: "At month end" },
      cr === null
        ? { label: "Current ratio", value: "Not available", note: null, tone: "plain", sub: "No short term bills on the balance sheet" }
        : {
            label: "Current ratio",
            value: ratio(cr),
            note: cr < CR.critical ? "Can't cover bills due" : cr < CR.target ? "Thin cushion" : "Healthy",
            tone: cr < CR.critical ? "bad" : cr < CR.target ? "watch" : "good",
            sub: `Target is ${CR.target} or more`,
          }
    );
  } else {
    tiles.push(
      { label: "EBITDA", value: money(pl.ebitda), ...change(diff(pl.ebitda, prev?.pl?.ebitda), 1, money), sub: null },
      { label: "Net income", value: money(pl.netIncome), ...change(diff(pl.netIncome, prev?.pl?.netIncome), 1, money), sub: null }
    );
  }

  return {
    period: latest.label,
    comparedWith: prev?.label ?? null,
    margin: marginBlock(pl, latest.label),
    chart: marginChart(periods),
    tiles,
  };
}
