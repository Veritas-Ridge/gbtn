// Cash checks for the Vantage readout: how many weeks of fixed cost the cash
// on hand covers, whether that cash is shrinking, and whether bills are being
// paid slower to make up for it.
//
// The levels and definitions are the ones in the vantage-decisions skill
// (.claude/skills/vantage-decisions/reference/decision-rules.md). Change both
// together. One difference: the skill asks how much direct cost would hold in
// a slow month; the books don't record that, so all direct labor counts here
// and the figure without it is reported beside it.
//
// Pure: no server imports, no I/O. Balances stay signed.

import { standardAccount } from "@/lib/financials/standard-coa";
import type { ApprovedMapping, Finding, HistoryAmount, MonthPoint } from "./analysis";
import { monthLabel, rangeLabel, usd } from "./format";

export type CashLevel = "healthy" | "watch" | "act" | "stop";
export const CASH_LEVELS: readonly { key: CashLevel; label: string; minWeeks: number }[] = [
  { key: "healthy", label: "Healthy", minWeeks: 12 },
  { key: "watch", label: "Watch", minWeeks: 8 },
  { key: "act", label: "Act", minWeeks: 4 },
  { key: "stop", label: "Stop", minWeeks: -Infinity },
];

/** Above this share of unmapped activity (percent) the cushion could be badly wrong, so it isn't shown. */
const MAX_UNMAPPED = 5;

export type CashPosition = {
  month: string;
  cash: number;
  /** Cash less money already owed to customers, staff and tax agencies. */
  usable: number;
  heldForOthers: number;
  /** Loans are on the books but no balance falls month to month, so payments are probably posted elsewhere. */
  loansNotMoving: boolean;
  fixedMonthly: { overhead: number; directLabor: number; debt: number; draws: number; total: number };
  weeks: number;
  /** The same cushion if crew pay stopped with the work. Null when nothing else is fixed. */
  weeksWithoutLabor: number | null;
  level: CashLevel;
};

type Flows = { usable: number; draws: number; principal: number };
export type CashAnalysis = {
  position: CashPosition | null;
  /** Why there is no position, in words for the readout. */
  limit: string | null;
  flows: Map<string, Flows>;
};

const sum = (xs: number[]) => xs.reduce((t, x) => t + x, 0);
const mean = (xs: number[]) => (xs.length ? sum(xs) / xs.length : 0);
const median = (xs: number[]) => {
  if (xs.length === 0) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
};

export function analyzeCash(
  history: HistoryAmount[],
  mappings: Map<string, ApprovedMapping>,
  points: MonthPoint[],
  coverage: { plShareUnmapped: number | null; bsShareUnmapped: number | null }
): CashAnalysis {
  const none = (limit: string | null): CashAnalysis => ({ position: null, limit, flows: new Map() });
  if (points.length === 0) return none(null);

  // Zero balances aren't stored, so a missing account reads as zero, but only
  // in a month whose balance sheet was pulled at all.
  const pulled = new Set<string>();
  const byAccount = new Map<string, Map<string, number>>();
  for (const h of history) {
    if (h.statement !== "bs") continue;
    pulled.add(h.month);
    const m = byAccount.get(h.qboAccountId) ?? new Map<string, number>();
    m.set(h.month, (m.get(h.month) ?? 0) + h.amount);
    byAccount.set(h.qboAccountId, m);
  }
  const accountsOn = (key: string) => [...byAccount.keys()].filter((id) => mappings.get(id)?.account === key);
  const hasCash = [...byAccount.keys()].some((id) => {
    const a = standardAccount(mappings.get(id)?.account ?? "");
    return a?.legacyCategory === "cash";
  });
  if (!hasCash) return none("The cash cushion needs at least one bank account mapped to cash.");
  if ((coverage.bsShareUnmapped ?? 0) > MAX_UNMAPPED || (coverage.plShareUnmapped ?? 0) > MAX_UNMAPPED) {
    return none("The cash cushion is held back until more accounts are mapped, because a missing balance would change it.");
  }

  const months = points.map((p) => p.month);
  const at = (id: string, month: string) => byAccount.get(id)?.get(month) ?? 0;
  const total = (ids: string[], month: string) => sum(ids.map((id) => at(id, month)));

  // Each liability is floored at zero: a debit balance (overpaid tax, a
  // misposted deposit) is not cash the business can spend.
  const heldKeys = ["customer_deposits", "accrued_payroll", "sales_tax_payable"].map(accountsOn);
  const heldAt = (month: string) => sum(heldKeys.map((ids) => Math.max(0, total(ids, month))));

  const drawIds = accountsOn("owner_distributions");
  const loanIds = accountsOn("long_term_debt");
  // How far one account's balance fell in a month. Rises are a year end
  // close-out (draws) or new borrowing (loans), not a negative payment.
  const fell = (id: string, i: number) => Math.max(0, at(id, months[i - 1]) - at(id, months[i]));

  const flows = new Map<string, Flows>();
  points.forEach((p, i) => {
    if (p.cash == null || !pulled.has(p.month)) return;
    const prior = i > 0 && pulled.has(months[i - 1]);
    flows.set(p.month, {
      usable: p.cash - heldAt(p.month),
      draws: prior ? sum(drawIds.map((id) => fell(id, i))) : 0,
      principal: prior ? sum(loanIds.map((id) => fell(id, i))) : 0,
    });
  });

  const lastIdx = points.length - 1;
  const last = points[lastIdx];
  const now = flows.get(last.month);
  if (!now || last.cash == null) return { position: null, limit: `There is no balance sheet for ${monthLabel(last.month)}, so the cash cushion can't be worked out.`, flows };
  if (points.length < 3) return { position: null, limit: "The cash cushion needs three months of books.", flows };

  const window = points.slice(-12);
  const steps = window.map((_, k) => points.length - window.length + k).filter((i) => i > 0 && pulled.has(months[i]) && pulled.has(months[i - 1]));
  const overhead = mean(window.map((p) => p.overhead));
  const directLabor = mean(window.map((p) => p.directByType.labor));
  const interest = Math.max(0, mean(window.map((p) => p.interest)));
  // The usual month, per loan still open: a refinance, payoff or reclass to
  // current debt is one odd month, and the median ignores it.
  const principal = sum(loanIds.filter((id) => at(id, last.month) > 0).map((id) => median(steps.map((i) => fell(id, i)))));
  // Averaged, since draws are lumpy, over the months the balance didn't rise:
  // a rise is the year end close-out, which hides that month's draw.
  const draws = sum(drawIds.map((id) => mean(steps.filter((i) => at(id, months[i]) <= at(id, months[i - 1])).map((i) => fell(id, i)))));
  const debt = interest + principal;
  const fixed = overhead + directLabor + debt + draws;
  if (fixed <= 0) return { position: null, limit: "The books show no fixed costs, so the cash cushion can't be worked out.", flows };

  const weeksOf = (monthly: number) => now.usable / ((monthly * 12) / 52);
  const weeks = weeksOf(fixed);
  const flexible = fixed - directLabor;
  return {
    position: {
      month: last.month,
      cash: last.cash,
      usable: now.usable,
      heldForOthers: last.cash - now.usable,
      loansNotMoving: principal === 0 && total(loanIds, last.month) > 0,
      fixedMonthly: { overhead, directLabor, debt, draws, total: fixed },
      weeks,
      weeksWithoutLabor: directLabor > 0 && flexible > 0 ? weeksOf(flexible) : null,
      level: CASH_LEVELS.find((l) => weeks >= l.minWeeks)!.key,
    },
    limit: null,
    flows,
  };
}

const wk = (n: number) => `${n.toFixed(1)} weeks`;

/** The cushion itself, once it is under the 12 week healthy level. */
export function cashCushion(pos: CashPosition | null): Finding | null {
  if (!pos || pos.level === "healthy") return null;
  const f = pos.fixedMonthly;
  const parts = [
    `overhead ${usd(f.overhead)}`,
    f.directLabor > 0 ? `direct labor ${usd(f.directLabor)}` : null,
    f.debt > 0 ? `loan payments ${usd(f.debt)}` : null,
    f.draws > 0 ? `owner draws ${usd(f.draws)}` : null,
  ].filter(Boolean);
  const others = `${usd(pos.heldForOthers)} for customer deposits, payroll and sales tax`;
  const noCrew = pos.usable > 0 && pos.weeksWithoutLabor != null ? ` Without direct labor it would be ${wk(pos.weeksWithoutLabor)}.` : "";
  const loans = pos.loansNotMoving ? " Loan balances haven't moved, so loan payments may be missing here." : "";
  const short = pos.usable <= 0;
  const opening = short
    ? `At the end of ${monthLabel(pos.month)} the bank balance was ${usd(pos.cash)}${pos.heldForOthers > 0 ? ` against ${others}` : ""}.`
    : `At the end of ${monthLabel(pos.month)} there was ${usd(pos.usable)} free to use${pos.heldForOthers > 0 ? `, after setting aside ${others}` : ""}.`;
  return {
    kind: "cash_cushion",
    severity: pos.level === "watch" ? "medium" : "high",
    title: short ? "Cash on hand is already spoken for" : `Cash covers ${wk(pos.weeks)} of fixed costs`,
    detail:
      `${opening} Fixed costs average ${usd(f.total)} a month: ${parts.join(", ")}.${noCrew}${loans} The healthy level is 12 weeks.`,
    question:
      pos.level === "watch"
        ? "If work slowed for a month, which spending would pause first, and who makes that call?"
        : "What money is due in over the next four weeks, what has to go out, and which costs can wait?",
    from: pos.month,
    to: pos.month,
  };
}

/**
 * Usable cash down by a quarter or more, and by at least two weeks of fixed
 * cost. Three month averages against the same months a year earlier, or the
 * three before with less history, so one payroll date or a slow season
 * doesn't read as a trend.
 */
export function cashDecline(points: MonthPoint[], cash: CashAnalysis): Finding | null {
  const pos = cash.position;
  if (!pos) return null;
  const lag = points.length >= 15 ? 12 : 3;
  if (points.length < 3 + lag) return null;
  const end = points.length;
  const usableOver = (from: number, to: number) => {
    const xs = points.slice(from, to).map((p) => cash.flows.get(p.month)?.usable);
    return xs.every((x): x is number => x != null) ? mean(xs) : null;
  };
  const now = usableOver(end - 3, end);
  const then = usableOver(end - 3 - lag, end - lag);
  if (now == null || then == null || then <= 0) return null;
  const drop = then - now;
  if (drop / then < 0.25 || drop < (pos.fixedMonthly.total * 24) / 52) return null;

  // Where it went, over the months between the two averages.
  const span = points.slice(end - lag);
  const ebitda = sum(span.map((p) => p.ebitda));
  const before = points[end - lag - 1];
  const last = points[end - 1];
  const flow = (k: "draws" | "principal") => sum(span.map((p) => cash.flows.get(p.month)?.[k] ?? 0));
  const uses = [
    { label: "money customers still owe", amount: (last.ar ?? 0) - (before.ar ?? 0) },
    { label: "owner draws", amount: flow("draws") },
    { label: "loan paydown", amount: flow("principal") },
  ].sort((a, b) => b.amount - a.amount);
  const top = uses[0].amount >= drop * 0.2 ? uses[0] : null;
  const versus = lag === 12 ? "the same months a year earlier" : "the three months before";
  return {
    kind: "cash_decline",
    severity: drop / then >= 0.5 ? "high" : "medium",
    title: `Usable cash is down ${usd(drop)}`,
    detail:
      `It averaged ${usd(now)} in ${rangeLabel(points[end - 3].month, last.month)} against ${usd(then)} in ${versus}. ` +
      `EBITDA over the last ${lag} months was ${usd(ebitda)}.` +
      (top ? ` The largest use we can see is ${top.label}, ${usd(top.amount)}.` : ""),
    question:
      ebitda > 0
        ? "The business made money while cash fell. Where did it go, and was that the plan?"
        : "Cash fell along with profit. What has to change first to stop the drop?",
    from: points[end - 3].month,
    to: last.month,
  };
}

/** Unpaid bills measured in days of cost, now against a year ago (or six or more months back). */
export function payablesStretch(points: MonthPoint[]): Finding | null {
  const days = points.map((p, i) => {
    if (i < 2 || p.ap == null) return null;
    const cost = sum(points.slice(i - 2, i + 1).map((q) => q.directByType.materials + q.directByType.subcontractors + q.directByType.other_direct + q.overhead));
    return cost > 0 ? (p.ap / cost) * 91 : null;
  });
  const end = points.length - 1;
  const b = days[end];
  if (b == null) return null;
  const start = days.findIndex((d, i) => d != null && i >= end - 12 && end - i >= 6);
  if (start < 0) return null;
  const a = days[start]!;
  const then = points[start];
  const now = points[end];
  const grew = (now.ap ?? 0) - (then.ap ?? 0);
  const recentRevenue = mean(points.slice(-12).map((p) => p.revenue));
  if (b - a < 10 || (a > 0 && b / a < 1.2) || grew < 0.1 * recentRevenue) return null;
  return {
    kind: "ap_stretch",
    severity: b - a >= 20 ? "high" : "medium",
    title: `Unpaid bills are up ${usd(grew)}`,
    detail: `Bills waiting to be paid went from about ${Math.round(a)} days of costs in ${monthLabel(then.month)} to ${Math.round(b)} in ${monthLabel(now.month)}. They stand at ${usd(now.ap ?? 0)}.`,
    question: `Bills are sitting longer than in ${monthLabel(then.month)}. Is that agreed with vendors, or is cash setting the pace?`,
    from: then.month,
    to: now.month,
  };
}
