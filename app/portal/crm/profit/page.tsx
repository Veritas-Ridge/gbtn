import Link from "next/link";
import { requireAdmin } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { CrmNav } from "@/components/portal/crm/crm-nav";
import { CustomerLink, QuickBooksButtons, StaffCost } from "@/components/portal/crm/profit-client";
import { PortalHeader, PortalShell } from "@/components/portal/ui";
import { lastMonths, profitByCompany } from "@/lib/crm/billing/model";
import { getFirmConnection, listBilling, listHours, listQboCustomers, listStaffCosts } from "@/lib/crm/billing/service";
import { arizonaToday } from "@/lib/engagements/portal-model";
import { formatCurrency, relativeTime } from "@/lib/format";

const PERIODS = [
  { key: "month", label: "This month" },
  { key: "quarter", label: "Last 3 months" },
  { key: "year", label: "Last 12 months" },
] as const;

export default async function ProfitPage({ searchParams }: { searchParams: Promise<{ period?: string; qbo?: string; message?: string }> }) {
  // Billing and what people cost. Employees never see this page.
  await requireAdmin();
  const sp = await searchParams;
  const period = PERIODS.find((p) => p.key === sp.period)?.key ?? "quarter";
  const today = arizonaToday();
  const months = lastMonths(today, period === "month" ? 1 : period === "quarter" ? 3 : 12);
  const db = createAdminClient();
  const [firm, customers, docs, hours, staff, companiesRes] = await Promise.all([
    getFirmConnection(db), listQboCustomers(db), listBilling(db, months[0]!),
    listHours(db, { from: months[0]!, to: months[months.length - 1]! }), listStaffCosts(db),
    db.from("crm_companies").select("id, name, archived_at").order("name").limit(1000),
  ]);
  if (companiesRes.error) throw new Error("Couldn't load companies.");
  const companies = (companiesRes.data ?? []) as { id: string; name: string; archived_at: string | null }[];
  const rows = profitByCompany({
    companies, docs, hours, months, today,
    customerCompany: new Map(customers.filter((c) => c.company_id && !c.ignored).map((c) => [c.customer_id, c.company_id!])),
    costs: new Map(staff.filter((s) => s.hourlyCost !== null).map((s) => [s.id, s.hourlyCost!])),
  });
  const sum = (k: "billed" | "cost" | "profit" | "owed" | "overdue" | "hours" | "uncostedHours") => rows.reduce((n, r) => n + r[k], 0);
  const unmatched = customers.filter((c) => !c.company_id && !c.ignored);
  const matched = customers.filter((c) => c.company_id || c.ignored);
  const live = companies.filter((c) => !c.archived_at || matched.some((m) => m.company_id === c.id));
  const pct = (n: number | null) => (n === null ? "" : `${Math.round(n * 100)}%`);

  const stats = [
    { label: "Billed", value: formatCurrency(sum("billed")) },
    { label: "Cost of time", value: formatCurrency(sum("cost")) },
    { label: "Profit", value: formatCurrency(sum("profit")), sub: sum("billed") > 0 ? `${pct(sum("profit") / sum("billed"))} margin` : "" },
    { label: "Owed to GBTN", value: formatCurrency(sum("owed")), sub: sum("overdue") > 0 ? `${formatCurrency(sum("overdue"))} is late` : "Nothing late" },
  ];

  return (
    <PortalShell wide>
      <PortalHeader title="Profit" subtitle="What each client brings in, what our time on it costs, and what's still owed. Only GBTN admins see this." />
      <CrmNav />
      {sp.qbo ? (
        <p className="mt-5 rounded-xl border border-line bg-white px-4 py-3 text-sm text-ink" role="status">
          {sp.qbo === "connected" ? "QuickBooks is connected." : sp.qbo === "not_configured" ? "QuickBooks isn't configured on this site." : sp.message || "QuickBooks didn't connect. Try again."}
        </p>
      ) : null}

      <nav className="mt-6 flex flex-wrap gap-2" aria-label="Period">
        {PERIODS.map((p) => (
          <Link key={p.key} href={`/portal/crm/profit?period=${p.key}`} aria-current={p.key === period ? "page" : undefined}
            className={`rounded-full px-3.5 py-1.5 text-sm font-medium ${p.key === period ? "bg-ink text-white" : "border border-line bg-white text-muted hover:text-ink"}`}>{p.label}</Link>
        ))}
      </nav>
      <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {stats.map((s) => (
          <div key={s.label} className="rounded-2xl border border-line bg-white p-5 ring-soft">
            <p className="text-sm text-muted">{s.label}</p>
            <p className="mt-1 text-2xl font-bold tabular-nums text-ink">{s.value}</p>
            {s.sub ? <p className="mt-0.5 text-xs text-muted">{s.sub}</p> : null}
          </div>
        ))}
      </div>

      <div className="mt-5 grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="flex min-w-0 flex-col gap-5">
          <section className="rounded-2xl border border-line bg-white ring-soft">
            {rows.length === 0 ? (
              <p className="px-5 py-10 text-center text-sm text-muted">
                {firm?.connected ? "Nothing billed or logged in this period." : "Connect GBTN's QuickBooks to see what's been billed."}
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[640px] text-sm">
                  <thead>
                    <tr className="border-b border-line text-right text-xs text-muted">
                      <th className="px-5 py-3 text-left font-semibold">Client</th>
                      {["Billed", "Hours", "Cost of time", "Profit", "Margin", "Per hour", "Owed"].map((h) => <th key={h} className="px-3 py-3 font-semibold last:pr-5">{h}</th>)}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line text-right tabular-nums">
                    {rows.map((r) => (
                      <tr key={r.companyId}>
                        <td className="px-5 py-3 text-left"><Link href={`/portal/crm/companies/${r.companyId}`} className="font-semibold text-ink hover:text-brand-700">{r.name}</Link></td>
                        <td className="px-3 py-3">{formatCurrency(r.billed)}</td>
                        <td className="px-3 py-3">{r.hours || ""}</td>
                        <td className="px-3 py-3">{formatCurrency(r.cost)}{r.uncostedHours ? " *" : ""}</td>
                        <td className={`px-3 py-3 font-semibold ${r.profit < 0 ? "text-red-700" : "text-ink"}`}>{formatCurrency(r.profit)}</td>
                        <td className="px-3 py-3">{pct(r.margin)}</td>
                        <td className="px-3 py-3">{r.perHour === null ? "" : formatCurrency(r.perHour)}</td>
                        <td className="px-3 py-3 pr-5">{formatCurrency(r.owed)}{r.overdue > 0 ? <span className="block text-xs text-red-700">{formatCurrency(r.overdue)} late</span> : null}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {sum("uncostedHours") > 0 ? <p className="border-t border-line px-5 py-3 text-xs text-muted">* Some hours have no cost per hour set, so the cost shown is too low.</p> : null}
          </section>

          {unmatched.length ? (
            <section className="rounded-2xl border border-line bg-white ring-soft">
              <div className="border-b border-line px-5 py-3">
                <h2 className="text-sm font-bold text-ink">Match QuickBooks customers ({unmatched.length})</h2>
                <p className="mt-0.5 text-xs text-muted">Their invoices aren&apos;t counted above until you match them.</p>
              </div>
              <ul className="divide-y divide-line">{unmatched.map((c) => <CustomerLink key={c.customer_id} customer={c} companies={live} />)}</ul>
            </section>
          ) : null}
          {matched.length ? (
            <details className="rounded-2xl border border-line bg-white ring-soft">
              <summary className="cursor-pointer px-5 py-3 text-sm font-bold text-ink">Matched customers ({matched.length})</summary>
              <ul className="divide-y divide-line border-t border-line">
                {matched.map((c) => <CustomerLink key={`${c.customer_id}:${c.company_id}:${c.ignored}`} customer={c} companies={live} />)}
              </ul>
            </details>
          ) : null}
        </div>

        <div className="flex flex-col gap-5">
          <section className="rounded-2xl border border-line bg-white p-5 ring-soft">
            <h2 className="text-sm font-bold text-ink">GBTN&apos;s QuickBooks</h2>
            {firm?.connected ? (
              <>
                <p className="mt-1 text-sm text-muted">{firm.companyName ?? "Connected"}</p>
                <p className="mb-3 mt-0.5 text-xs text-muted">{firm.lastSyncedAt ? `Updated ${relativeTime(firm.lastSyncedAt)}` : "Not read yet"}{firm.environment === "sandbox" ? ". Test company." : ""}</p>
                {firm.lastError ? <p className="mb-3 rounded-lg bg-red-50 px-3 py-2 text-xs font-medium text-red-700">{firm.lastError}</p> : null}
                <QuickBooksButtons />
              </>
            ) : (
              <>
                <p className="mb-3 mt-1 text-sm text-muted">Sign in and pick GBTN&apos;s own company, not a client&apos;s. Read only: Acquire never changes anything there.</p>
                <a href="/api/vantage/qbo/connect?client=firm" className="inline-flex rounded-xl bg-ink px-3 py-1.5 text-xs font-semibold text-white hover:bg-ink/90">Connect QuickBooks</a>
              </>
            )}
          </section>
          <section className="rounded-2xl border border-line bg-white ring-soft">
            <div className="border-b border-line px-5 py-3">
              <h2 className="text-sm font-bold text-ink">Cost per hour</h2>
              <p className="mt-0.5 text-xs text-muted">What an hour of each person costs GBTN, pay and taxes included.</p>
            </div>
            <ul className="divide-y divide-line">{staff.map((p) => <StaffCost key={p.id} person={p} />)}</ul>
          </section>
        </div>
      </div>
    </PortalShell>
  );
}
