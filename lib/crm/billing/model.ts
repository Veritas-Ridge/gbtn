// Client profit, as pure arithmetic. Money is signed throughout: credits and
// refunds arrive negative and are never made positive.

export type BillingDoc = {
  doc_key: string; kind: "invoice" | "sales_receipt" | "credit_memo" | "refund"; customer_id: string;
  doc_number: string | null; txn_date: string; due_date: string | null; total: number; balance: number;
};
export type HoursRow = { user_id: string; company_id: string; month: string; hours: number };

export type ProfitRow = {
  companyId: string; name: string; billed: number; hours: number; cost: number; profit: number;
  /** Null when nothing was billed. */
  margin: number | null;
  /** Billed per hour worked; null with no hours. */
  perHour: number | null;
  owed: number; overdue: number;
  /** Hours whose person has no cost set, so cost reads low. */
  uncostedHours: number;
};

const round = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/** `months` are first-of-month dates, inclusive. Owed and overdue are as of `today`, whatever the period. */
export function profitByCompany(input: {
  companies: { id: string; name: string }[];
  customerCompany: Map<string, string>;
  docs: BillingDoc[]; hours: HoursRow[]; costs: Map<string, number>; months: string[]; today: string;
}): ProfitRow[] {
  const months = new Set(input.months.map((m) => m.slice(0, 7)));
  const rows = new Map(input.companies.map((c) => [c.id, {
    companyId: c.id, name: c.name, billed: 0, hours: 0, cost: 0, profit: 0, margin: null, perHour: null, owed: 0, overdue: 0, uncostedHours: 0,
  } as ProfitRow]));
  for (const d of input.docs) {
    const r = rows.get(input.customerCompany.get(d.customer_id) ?? "");
    if (!r) continue;
    if (months.has(d.txn_date.slice(0, 7))) r.billed += d.total;
    r.owed += d.balance;
    if (isOverdue(d, input.today)) r.overdue += d.balance;
  }
  for (const h of input.hours) {
    const r = rows.get(h.company_id);
    if (!r || !months.has(h.month.slice(0, 7))) continue;
    r.hours += h.hours;
    const rate = input.costs.get(h.user_id);
    if (rate === undefined) r.uncostedHours += h.hours;
    else r.cost += h.hours * rate;
  }
  return [...rows.values()]
    .map((r) => {
      const billed = round(r.billed), cost = round(r.cost), profit = round(billed - cost);
      return {
        ...r, billed, cost, profit, owed: round(r.owed), overdue: round(r.overdue), hours: round(r.hours), uncostedHours: round(r.uncostedHours),
        margin: billed > 0 ? profit / billed : null, perHour: r.hours > 0 ? round(billed / r.hours) : null,
      };
    })
    .filter((r) => r.billed !== 0 || r.hours !== 0 || r.owed !== 0)
    .sort((a, b) => b.billed - a.billed || a.name.localeCompare(b.name));
}

/** Only invoices go overdue; an unused credit is never a late payment. */
export function isOverdue(d: Pick<BillingDoc, "kind" | "due_date" | "balance">, today: string): boolean {
  return d.kind === "invoice" && d.balance > 0 && d.due_date !== null && d.due_date < today;
}

/** The last `n` months ending with `today`'s, oldest first, as first-of-month dates. */
export function lastMonths(today: string, n: number): string[] {
  const y = Number(today.slice(0, 4)), m = Number(today.slice(5, 7)) - 1;
  return Array.from({ length: n }, (_, i) => {
    const k = y * 12 + m - (n - 1 - i);
    return `${Math.floor(k / 12)}-${String((k % 12) + 1).padStart(2, "0")}-01`;
  });
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
export const monthLabel = (iso: string) => `${MONTHS[Number(iso.slice(5, 7)) - 1] ?? ""} ${iso.slice(0, 4)}`;

/** "Acme, LLC" and "ACME LLC" are the same name; "Acme Holdings LLC" isn't. */
export const nameKey = (s: string | null | undefined) =>
  (s ?? "").toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9]+/g, " ").replace(/\b(llc|inc|corp|co|ltd|pllc|pc|the)\b/g, " ").replace(/\s+/g, " ").trim();
