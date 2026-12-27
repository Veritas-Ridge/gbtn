import "server-only";
import type { QboClient, QboRecord } from "@/lib/vantage/qbo/client";
import { accountsByMonth, type ByMonthReport } from "@/lib/vantage/qbo/reports";
import { isIsoDate, type CashPull, type OpenDoc } from "./model";

/**
 * One read of QuickBooks for the forecast: bank balances, and every invoice
 * and bill still open. Four GET requests for most clients. READ ONLY.
 *
 * Balances come from the balance sheet report as of today, not from
 * Account.CurrentBalance: that field carries liabilities with the opposite
 * sign and includes entries dated in the future.
 */
export async function pullCash(client: QboClient, asOf: string): Promise<CashPull> {
  const [accounts, sheet, invoices, bills] = [
    await client.all("Account"),
    await client.get<ByMonthReport>("reports/BalanceSheet", {
      start_date: `${asOf.slice(0, 7)}-01`,
      end_date: asOf,
      summarize_column_by: "Month",
      accounting_method: "Accrual",
    }),
    await client.all("Invoice", "Balance > '0'"),
    await client.all("Bill", "Balance > '0'"),
  ];
  const month = asOf.slice(0, 7);
  const balances = accountsByMonth(sheet);
  const balance = (id: string) => (balances.get(id)?.cents.get(month) ?? 0) / 100;
  const total = (type: string) => accounts.filter((a) => a.AccountType === type).reduce((t, a) => t + balance(a.Id), 0);

  // Dated after today: open, but not in today's ledger yet.
  const later = (rows: QboRecord[]) => rows.filter((r) => String(r.TxnDate ?? "") > asOf).reduce((t, r) => t + (Number(r.Balance) || 0), 0);

  return {
    asOf,
    accounts: accounts
      .filter((a) => a.AccountType === "Bank" || a.AccountSubType === "UndepositedFunds")
      .map((a) => ({
        id: a.Id,
        name: String(a.FullyQualifiedName ?? a.Name ?? "Bank account"),
        balance: balance(a.Id),
        kind: a.AccountType === "Bank" ? ("bank" as const) : ("undeposited" as const),
      }))
      .sort((a, b) => b.balance - a.balance),
    invoices: openDocs(invoices, "CustomerRef"),
    bills: openDocs(bills, "VendorRef"),
    arLedger: total("Accounts Receivable") + later(invoices),
    apLedger: total("Accounts Payable") + later(bills),
    cards: total("Credit Card"),
  };
}

function openDocs(rows: QboRecord[], ref: "CustomerRef" | "VendorRef"): OpenDoc[] {
  const out: OpenDoc[] = [];
  for (const r of rows) {
    // Paid and voided records keep a zero balance, so the filter is repeated here.
    const balance = Number(r.Balance);
    const due = [r.DueDate, r.TxnDate].find(isIsoDate);
    if (!(balance > 0) || !due) continue;
    out.push({
      id: r.Id,
      party: String((r[ref] as { name?: string } | undefined)?.name ?? "No name"),
      number: r.DocNumber ? String(r.DocNumber) : null,
      due,
      balance,
    });
  }
  return out.sort((a, b) => b.balance - a.balance);
}
