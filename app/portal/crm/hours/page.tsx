import Link from "next/link";
import { requireStaff } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { CrmNav } from "@/components/portal/crm/crm-nav";
import { HoursGrid } from "@/components/portal/crm/hours-grid";
import { EmptyState, PortalHeader, PortalShell } from "@/components/portal/ui";
import { lastMonths, monthLabel } from "@/lib/crm/billing/model";
import { listHours } from "@/lib/crm/billing/service";
import { listCompanies } from "@/lib/crm/service";
import { arizonaToday } from "@/lib/engagements/portal-model";

export default async function HoursPage({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  const session = await requireStaff();
  const months = lastMonths(arizonaToday(), 6).reverse();
  const asked = (await searchParams).month;
  const month = months.find((m) => m.slice(0, 7) === asked) ?? months[0]!;
  const [companies, hours] = await Promise.all([
    listCompanies(await createClient()),
    listHours(createAdminClient(), { from: month, to: month, userId: session.user.id }),
  ]);
  const mine = new Map(hours.map((h) => [h.company_id, h.hours]));
  // Clients, plus anything this person already logged time against.
  const rows = companies.filter((c) => c.client_id || mine.has(c.id)).map((c) => ({ id: c.id, name: c.name, hours: mine.get(c.id) ?? 0 }));

  return (
    <PortalShell wide>
      <PortalHeader title="Hours" subtitle="A rough monthly estimate of your time per client. It's only for GBTN's own profit view, never for billing." />
      <CrmNav />
      <nav className="mt-6 flex flex-wrap gap-2" aria-label="Month">
        {months.map((m) => (
          <Link
            key={m} href={`/portal/crm/hours?month=${m.slice(0, 7)}`} aria-current={m === month ? "page" : undefined}
            className={`rounded-full px-3.5 py-1.5 text-sm font-medium ${m === month ? "bg-ink text-white" : "border border-line bg-white text-muted hover:text-ink"}`}
          >{monthLabel(m)}</Link>
        ))}
      </nav>
      {rows.length ? <HoursGrid key={month} month={month} companies={rows} /> : (
        <div className="mt-6"><EmptyState title="No clients yet" body="Companies with a client workspace show here." /></div>
      )}
    </PortalShell>
  );
}
