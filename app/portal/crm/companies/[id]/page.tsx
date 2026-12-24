import Link from "next/link";
import { notFound } from "next/navigation";
import { requireStaff } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { AgreementList } from "@/components/portal/crm/agreement-list";
import { CompanyDetailsForm } from "@/components/portal/crm/company-client";
import { ActivityPanel } from "@/components/portal/crm/deal-detail";
import { PortalShell } from "@/components/portal/ui";
import { addressLine, listAgreements } from "@/lib/crm/agreements/service";
import { getActivities, getCompany, getCompanyContacts, getCompanyDeals } from "@/lib/crm/service";
import { formatCurrency } from "@/lib/format";
import { contactName, contactInitials, LIFECYCLE_LABEL } from "@/lib/crm/types";

export default async function CompanyDetail({ params }: { params: Promise<{ id: string }> }) {
  await requireStaff();
  const { id } = await params;
  const db = await createClient();
  const company = await getCompany(db, id);
  if (!company) notFound();
  const [contacts, deals, activities, agreements] = await Promise.all([
    getCompanyContacts(db, id),
    getCompanyDeals(db, id),
    getActivities(db, { companyId: id }),
    // The company page still has to work if agreements can't be read.
    listAgreements(createAdminClient(), { companyId: id }).catch(() => []),
  ]);

  return (
    <PortalShell wide>
      <Link href="/portal/crm/companies" className="text-sm text-muted hover:text-ink">
        ← All companies
      </Link>
      <div className="mt-4 border-b border-line pb-6">
        <h1 className="text-2xl font-bold tracking-tight text-ink">{company.name}</h1>
        <p className="mt-1 text-sm text-muted">
          {[company.legal_name, company.industry, company.domain, company.phone].filter(Boolean).join(" · ") || "Add the details on this page."}
        </p>
        {company.website ? (
          <a href={company.website} target="_blank" rel="noopener noreferrer" className="mt-1 inline-block text-sm text-brand-700 hover:underline">
            {company.website}
          </a>
        ) : null}
        {company.client_id ? (
          <Link href={`/portal?client=${company.client_id}`} className="mt-3 block text-sm font-semibold text-brand-700 hover:underline">
            Open the client workspace
          </Link>
        ) : null}
      </div>

      <div className="mt-6 grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="flex min-w-0 flex-col gap-5">
        <div className="rounded-2xl border border-line bg-white ring-soft">
          <div className="border-b border-line px-5 py-3">
            <h2 className="text-sm font-bold text-ink">
              Deals <span className="font-normal text-muted-soft">({deals.length})</span>
            </h2>
          </div>
          {deals.length === 0 ? (
            <p className="px-5 py-8 text-center text-sm text-muted">No deals yet. Add one from the Deals board.</p>
          ) : (
            <ul className="divide-y divide-line">
              {deals.map((d) => (
                <li key={d.id}>
                  <Link href={`/portal/crm/deals/${d.id}`} className="flex items-center gap-3 px-5 py-3 text-sm hover:bg-paper-soft">
                    <span className="min-w-0 flex-1 font-semibold text-ink">{d.title}</span>
                    <span className="text-xs text-muted">{d.stage?.name ?? d.status}</span>
                    <span className="font-semibold text-ink">{formatCurrency(Number(d.value) || 0)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
        {agreements.length ? (
          <section>
            <h2 className="mb-2 text-sm font-bold text-ink">Agreements</h2>
            <AgreementList rows={agreements} empty="" hideCompany />
          </section>
        ) : null}
        <div className="rounded-2xl border border-line bg-white ring-soft">
          <div className="border-b border-line px-5 py-3">
            <h2 className="text-sm font-bold text-ink">
              People <span className="font-normal text-muted-soft">({contacts.length})</span>
            </h2>
          </div>
          {contacts.length === 0 ? (
            <p className="px-5 py-8 text-center text-sm text-muted">No contacts linked to this company.</p>
          ) : (
            <ul className="divide-y divide-line">
              {contacts.map((c) => (
                <li key={c.id}>
                  <Link href={`/portal/crm/contacts/${c.id}`} className="flex items-center gap-3 px-5 py-3 hover:bg-paper-soft">
                    <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-gradient-brand text-[11px] font-bold text-white">
                      {contactInitials(c)}
                    </span>
                    <span className="min-w-0">
                      <span className="block text-sm font-semibold text-ink">{contactName(c)}</span>
                      <span className="block text-xs text-muted-soft">{c.title || c.email || ""}</span>
                    </span>
                    <span className="ml-auto rounded-full bg-paper-soft px-2.5 py-0.5 text-xs font-medium text-muted">
                      {LIFECYCLE_LABEL[c.lifecycle_stage] ?? c.lifecycle_stage}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>

        <section className="rounded-2xl border border-line bg-white p-5 ring-soft">
          <h2 className="mb-3 text-sm font-bold text-ink">History</h2>
          <ActivityPanel activities={activities} link={{ company_id: id }} />
        </section>
        </div>

        <section className="rounded-2xl border border-line bg-white p-5 ring-soft">
          <h2 className="mb-3 text-sm font-bold text-ink">Company details</h2>
          <CompanyDetailsForm
            key={company.updated_at}
            id={id}
            initial={{
              name: company.name,
              legal_name: company.legal_name ?? "",
              entity_type: company.entity_type ?? "",
              address: addressLine(company.address),
              phone: company.phone ?? "",
              website: company.website ?? "",
              notes: company.notes ?? "",
            }}
          />
        </section>
      </div>
    </PortalShell>
  );
}
