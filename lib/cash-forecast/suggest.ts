// A starting plan from the client's own books, for an analyst to correct.
//
// Averages the last three complete months of approved, mapped history. The
// books hold amounts but not pay dates, so every dated item gets a likely date
// that a person has to confirm.
//
// Pure: no server imports, no I/O.

import { standardAccount } from "@/lib/financials/standard-coa";
import type { ApprovedMapping, HistoryAmount } from "@/lib/vantage/analysis";
import type { CashPosition } from "@/lib/vantage/cash";
import { collectibleShare, mondayOf, STALE_DAYS, toDay, toIso, type CashPull, type PlanItem } from "./model";

const MONTHS_USED = 3;
const MIN_MONTHLY = 50;

const PAYROLL = new Set([
  "direct_labor", "direct_labor_burden", "marketing_payroll", "booking_payroll", "sales_payroll",
  "sales_commissions", "operations_payroll", "owner_compensation", "admin_payroll",
]);
/** Running costs that arrive as bills or card charges, grouped as in the GBTN template. */
const RUNNING: { label: string; keys: string[] }[] = [
  { label: "Equipment and materials", keys: ["materials", "other_direct", "warranty_callbacks"] },
  { label: "Subcontractors", keys: ["subcontractors"] },
  { label: "Trucks, fuel and tools", keys: ["vehicles_fuel", "tools_equipment"] },
  { label: "Marketing", keys: ["paid_media", "lead_purchase", "marketing_services", "brand_events"] },
];
const RENT = ["facilities_operations", "office_occupancy"];

const nextDayOfMonth = (from: number, dom: number) => {
  const d = new Date(from * 86_400_000);
  const m = d.getUTCDate() <= dom ? d.getUTCMonth() : d.getUTCMonth() + 1;
  return new Date(Date.UTC(d.getUTCFullYear(), m, dom)).toISOString().slice(0, 10);
};
const half = (n: number) => Math.round(n * 2) / 2;
/** Whole dollars under 1,000, then to the nearest 100: these are estimates. */
const tidy = (n: number) => (n < 1000 ? Math.round(n) : Math.round(n / 100) * 100);

export type Suggestion = { items: PlanItem[]; minCash: number | null; months: string[] };

export function suggestPlan(
  pull: CashPull,
  history: HistoryAmount[],
  mappings: Map<string, ApprovedMapping>,
  position: CashPosition | null
): Suggestion {
  const months = [...new Set(history.filter((h) => h.statement === "pl").map((h) => h.month))].sort().slice(-MONTHS_USED);
  if (months.length === 0) return { items: [], minCash: null, months };
  const monthly = new Map<string, number>();
  for (const h of history) {
    const key = mappings.get(h.qboAccountId)?.account;
    if (h.statement !== "pl" || !key || !months.includes(h.month)) continue;
    monthly.set(key, (monthly.get(key) ?? 0) + h.amount / months.length);
  }
  const avg = (keys: Iterable<string>) => [...keys].reduce((t, k) => t + (monthly.get(k) ?? 0), 0);
  const byRole = (role: string) => [...monthly.keys()].filter((k) => standardAccount(k)?.role === role);
  const weekly = (perMonth: number) => (perMonth * 12) / 52;

  const asOf = toDay(pull.asOf);
  const items: PlanItem[] = [];
  const add = (it: Omit<PlanItem, "id" | "coveredWeeks"> & { coveredWeeks?: number }) => {
    if (it.amount > 0) items.push({ coveredWeeks: 0, ...it, amount: tidy(it.amount), id: `s${items.length + 1}` });
  };

  // New sales start once today's open invoices would have been collected.
  const revenue = avg(byRole("revenue"));
  if (revenue > MIN_MONTHLY) {
    const open = pull.invoices.filter((d) => asOf - toDay(d.due) <= STALE_DAYS).reduce((t, d) => t + d.balance, 0) * collectibleShare(pull);
    add({ direction: "in", label: "New sales", amount: weekly(revenue), cadence: "spread", date: null, coveredWeeks: Math.min(13, half(open / weekly(revenue))) });
  }

  const payroll = avg(PAYROLL);
  // Friday of next week: a guess at the pay date, never this week's.
  if (payroll > MIN_MONTHLY) add({ direction: "out", label: "Payroll and payroll taxes", amount: (payroll * 12) / 26, cadence: "biweekly", date: toIso(mondayOf(asOf) + 11) });

  // Running costs likewise start once open bills and the card balance are paid.
  const named = new Set([...PAYROLL, ...RENT, "insurance", ...RUNNING.flatMap((g) => g.keys)]);
  const rest = [...byRole("direct_cost"), ...byRole("overhead"), "other_operating_expense"].filter((k) => !named.has(k));
  const running = [...RUNNING, { label: "Software, office and other", keys: rest }]
    .map((g) => ({ label: g.label, perMonth: avg(g.keys) }))
    .filter((g) => g.perMonth > MIN_MONTHLY);
  const perWeek = weekly(running.reduce((t, g) => t + g.perMonth, 0));
  const owed = pull.bills.reduce((t, d) => t + d.balance, 0) + Math.max(0, pull.cards);
  const covered = perWeek > 0 ? Math.min(8, half(owed / perWeek)) : 0;
  for (const g of running) add({ direction: "out", label: g.label, amount: weekly(g.perMonth), cadence: "spread", date: null, coveredWeeks: covered });

  const rent = avg(RENT);
  if (rent > MIN_MONTHLY) add({ direction: "out", label: "Rent and utilities", amount: rent, cadence: "monthly", date: nextDayOfMonth(asOf, 1) });
  const insurance = avg(["insurance"]);
  if (insurance > MIN_MONTHLY) add({ direction: "out", label: "Insurance", amount: insurance, cadence: "monthly", date: nextDayOfMonth(asOf, 15) });
  if (pull.cards > MIN_MONTHLY) add({ direction: "out", label: "Credit card balance", amount: pull.cards, cadence: "once", date: nextDayOfMonth(asOf, 15) });

  const debt = position?.fixedMonthly.debt ?? 0;
  if (debt > MIN_MONTHLY) add({ direction: "out", label: "Loan payments", amount: debt, cadence: "monthly", date: nextDayOfMonth(asOf, 15) });

  // Sales tax already collected and still owed, from the last month end.
  const lastMonth = history.reduce((m, h) => (h.statement === "bs" && h.month > m ? h.month : m), "");
  const tax = history
    .filter((h) => h.statement === "bs" && h.month === lastMonth && mappings.get(h.qboAccountId)?.account === "sales_tax_payable")
    .reduce((t, h) => t + h.amount, 0);
  if (tax > MIN_MONTHLY) add({ direction: "out", label: "Sales tax owed", amount: tax, cadence: "once", date: nextDayOfMonth(asOf, 20) });

  const draws = position?.fixedMonthly.draws ?? 0;
  if (draws > MIN_MONTHLY) add({ direction: "out", label: "Owner draws", amount: draws, cadence: "monthly", date: nextDayOfMonth(asOf, 15) });

  // Four weeks of fixed cost: below that is "Stop" on the GBTN cash levels.
  const fixed = position?.fixedMonthly.total ?? 0;
  return { items, minCash: fixed > 0 ? Math.round((fixed * 48) / 52 / 1000) * 1000 : null, months };
}
