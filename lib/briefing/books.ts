// The half of the CFO Briefing every client gets: what the books alone say. Pure,
// and built on the Home scoreboard and FP&A so the three pages always agree.

import { buildScoreboard, type Scoreboard } from "@/lib/financials/scoreboard";
import { buildFpaReport, type FpaRawItem, type FpaReport } from "@/lib/financials/fpa";
import { money, type Period } from "@/lib/financials/metrics";

const CHART_MONTHS = 12;

export type BooksRead = {
  scoreboard: Scoreboard;
  fpa: FpaReport;
  /** Up to the last twelve months, oldest first. */
  months: { label: string; revenue: number; grossMargin: number | null; ebitdaMargin: number | null }[];
  /** The latest month's balance sheet, when there is one. */
  cash: { cash: number; owedToYou: number; youOwe: number; collectDays: number | null } | null;
  reads: string[];
};

/** Null when there is no month with a P&L, so there is nothing to brief on. */
export function buildBooksRead(items: FpaRawItem[], periods: Period[]): BooksRead | null {
  // A balance sheet can land before its P&L. The briefing is about the last month with both sides.
  const lastPl = periods.findLastIndex((p) => p.pl);
  if (lastPl < 0) return null;
  const closed = periods.slice(0, lastPl + 1);
  const scoreboard = buildScoreboard(closed);
  if (!scoreboard) return null;
  const labels = new Set(closed.map((p) => p.label));
  const fpa = buildFpaReport(items.filter((i) => labels.has(i.periodLabel)));

  const withPl = closed.filter((p) => p.pl);
  const revenueOf = (ps: Period[]) => ps.reduce((t, p) => t + (p.pl?.revenue ?? 0), 0);
  const last3 = revenueOf(withPl.slice(-3));
  const prev3 = withPl.length >= 6 ? revenueOf(withPl.slice(-6, -3)) : 0;

  const bs = closed[closed.length - 1].bs;
  // Under a day means the client doesn't invoice through these books, and a negative
  // balance is credits or prepayments, so neither says how fast customers pay.
  const days = bs && withPl.length >= 3 && last3 > 0 ? (bs.accountsReceivable / last3) * 91 : 0;
  const collectDays = days >= 1 ? days : null;

  const { value, headline, detail } = scoreboard.margin;
  const hasMargin = scoreboard.margin.tone !== "plain";
  const reads = [
    hasMargin
      ? `EBITDA margin was ${value} in ${scoreboard.period}, ${headline[0].toLowerCase()}${headline.slice(1)}. ${detail}`
      : `${headline} in ${scoreboard.period}. ${detail}`,
  ];
  if (prev3 > 0 && last3 > 0) {
    const g = ((last3 - prev3) / prev3) * 100;
    reads.push(
      Math.abs(g) < 1
        ? `Revenue for the last three months was ${money(last3)}, level with the three before.`
        : `Revenue for the last three months was ${money(last3)}, ${g > 0 ? "up" : "down"} ${Math.abs(g).toFixed(0)}% on the three before.`
    );
  }
  const mover = fpa.movers[0];
  if (mover && Math.abs(mover.deltaDollars) >= 1) {
    reads.push(
      `The biggest change in spending was ${mover.label}, ${mover.deltaDollars > 0 ? "up" : "down"} ${money(Math.abs(mover.deltaDollars))} on the month before.`
    );
  }
  if (collectDays != null) reads.push(`Customers owe you ${money(bs!.accountsReceivable)}, about ${Math.round(collectDays)} days of revenue.`);

  return {
    scoreboard,
    fpa,
    months: withPl.slice(-CHART_MONTHS).map((p) => ({
      label: p.label,
      revenue: p.pl!.revenue,
      grossMargin: p.pl!.revenue > 0 ? p.pl!.grossMargin : null,
      ebitdaMargin: p.pl!.revenue > 0 ? p.pl!.ebitdaMargin : null,
    })),
    cash: bs ? { cash: bs.cash, owedToYou: bs.accountsReceivable, youOwe: bs.accountsPayable, collectDays } : null,
    reads,
  };
}
