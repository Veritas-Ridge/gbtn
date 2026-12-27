import Link from "next/link";
import { requireStaff } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { PortalHeader, PortalShell, EmptyState } from "@/components/portal/ui";
import { CrmNav } from "@/components/portal/crm/crm-nav";
import { NewCompanyButton } from "@/components/portal/crm/company-client";
import { listCompanies } from "@/lib/crm/service";

export default async function CompaniesPage({ searchParams }: { searchParams: Promise<{ archived?: string }> }) {
  // Every page checks for itself. Layouts don't run on every request.
  await requireStaff();
  const archived = (await searchParams).archived === "1";
  const db = await createClient();
  const companies = await listCompanies(db, undefined, { archived });

  return (
    <PortalShell wide>
      <PortalHeader
        title={archived ? "Archived companies" : "Companies"}
        subtitle={`${companies.length} compan${companies.length === 1 ? "y" : "ies"}.`}
        actions={<NewCompanyButton />}
      />
      <CrmNav />
      <Link href={archived ? "/portal/crm/companies" : "/portal/crm/companies?archived=1"} className="mt-4 inline-block text-sm font-semibold text-brand-700 hover:underline">
        {archived ? "Back to live companies" : "Show archived"}
      </Link>

      {companies.length === 0 ? (
        <div className="mt-6">
          <EmptyState title={archived ? "Nothing archived" : "No companies yet"} body={archived ? "Junk leads and companies you put away show here." : "Add a company or they'll be created automatically when you import contacts."} />
        </div>
      ) : (
        <div className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {companies.map((c) => (
            <Link
              key={c.id}
              href={`/portal/crm/companies/${c.id}`}
              className="rounded-2xl border border-line bg-white p-5 ring-soft transition-colors hover:border-brand-700"
            >
              <p className="text-base font-bold text-ink">{c.name}</p>
              <p className="mt-1 text-sm text-muted">{c.industry || c.domain || (c.client_id ? "Client" : "")}</p>
              {c.phone ? <p className="mt-2 text-xs text-caption">{c.phone}</p> : null}
            </Link>
          ))}
        </div>
      )}
    </PortalShell>
  );
}
