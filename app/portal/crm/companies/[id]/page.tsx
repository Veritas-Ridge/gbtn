import Link from "next/link";
import { notFound } from "next/navigation";
import { requireStaff } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { AgreementList } from "@/components/portal/crm/agreement-list";
import { ClientAccess } from "@/components/portal/crm/client-access";
import { ArchiveButton, CompanyDetailsForm } from "@/components/portal/crm/company-client";
import { Badge } from "@/components/portal/crm/ui";
import { ActivityPanel } from "@/components/portal/crm/deal-detail";
import { StaffOnboarding } from "@/components/portal/onboarding-list";
import { PortalShell } from "@/components/portal/ui";
import { addressLine, listAgreements } from "@/lib/crm/agreements/service";
import { getActivities, getCompany, getCompanyContacts, getCompanyDeals } from "@/lib/crm/service";
import { isOverdue } from "@/lib/crm/billing/model";
import { companyBilling } from "@/lib/crm/billing/service";
import { listOnboarding, onboardingView } from "@/lib/engagements/onboarding";
import { arizonaToday, fmtDay } from "@/lib/engagements/portal-model";
import { listPortalAccess } from "@/lib/portal-invites/service";
import { formatCurrency } from "@/lib/format";
import { contactName, contactInitials, LIFECYCLE_LABEL } from "@/lib/crm/types";

const DOC_LABEL = { invoice: "Invoice", sales_receipt: "Receipt", credit_memo: "Credit", refund: "Refund" } as const;

export default async function CompanyDetail({ params }: { params: Promise<{ id: string }> }) {
  const session = await requireStaff();
  const { id } = await params;
  const db = await createClient();
  const company = await getCompany(db, id);
  if (!company) notFound();
  const [contacts, deals, activities, agreements] = await Promise.all([
    getCompanyContacts(db, id),
    getCompanyDeals(db, id),
    getActivities(db, { companyId: id }),
    // The company page still has to work if agreements can't be read.
    listAgreements(createAdminClient(), { companyId: id }).catch(() => null),
  ]);
  // Logins, onboarding items and billing are for platform admins; employees never get them.
  // Each is null when it can't be read, so one failure doesn't take the page down.
  const admin = session.isAdmin ? createAdminClient() : null;
  const [access, onboarding, billing] = await Promise.all([
    admin && company.client_id ? listPortalAccess(admin, company.client_id).catch(() => null) : null,
    admin && company.client_id ? listOnboarding(admin, company.client_id).catch(() => null) : null,
    admin ? companyBilling(admin, id).catch(() => null) : null,
  ]);
  const today = arizonaToday();

  return (
    <PortalShell wide>
      <Link href="/portal/crm/companies" className="text-sm text-muted hover:text-ink">
        ← All companies
      </Link>
      <div className="mt-3">
        <h1 className="text-[26px] font-bold leading-tight tracking-tight text-ink">{company.name}</h1>
        <p className="mt-1 text-sm text-muted">
          {[company.legal_name, company.industry, company.domain, company.phone].filter(Boolean).join(", ") || "Add the details on this page."}
        </p>
        {company.website ? (
          <a href={company.website} target="_blank" rel="noopener noreferrer" className="mt-1 inline-block text-sm text-brand-700 hover:underline">
            {company.website}
          </a>
        ) : null}
        {company.client_id ? (
          <Link href={`/portal?client=${company.client_id}`} className="btn btn-sm btn-secondary mt-3">
            Open the client workspace
          </Link>
        ) : null}
      </div>

      <div className="mt-5 grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="flex min-w-0 flex-col gap-5">
        <div className="rounded-2xl border border-line bg-white ring-soft">
          <div className="border-b border-line px-5 py-3">
            <h2 className="text-sm font-bold text-ink">
              Deals <span className="font-normal text-caption">({deals.length})</span>
            </h2>
          </div>
          {deals.length === 0 ? (
            <p className="px-5 py-8 text-center text-sm text-muted">No deals yet. Add one with New at the top.</p>
          ) : (
            <ul className="divide-y divide-line">
              {deals.map((d) => (
                <li key={d.id}>
                  <Link href={`/portal/crm/deals/${d.id}`} className="flex items-center gap-3 px-5 py-3 text-sm hover:bg-paper-soft">
                    <span className="min-w-0 flex-1 font-semibold text-ink">{d.title}</span>
                    <span className="text-xs text-muted">{d.stage?.name ?? d.status}</span>
                    <span className="font-semibold text-ink">{formatCurrency(Number(d.value) || 0)}<span className="font-normal text-muted">{d.value_type === "monthly" ? "/mo" : d.value_type === "annual" ? "/yr" : ""}</span></span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
        {agreements === null ? (
          <section className="rounded-2xl border border-line bg-white px-5 py-4 ring-soft">
            <h2 className="text-sm font-bold text-ink">Agreements</h2>
            <p className="mt-1 text-sm text-muted">This couldn&apos;t load. Refresh to try again.</p>
          </section>
        ) : agreements.length ? (
          <section>
            <h2 className="mb-2 text-sm font-bold text-ink">Agreements</h2>
            <AgreementList rows={agreements} empty="" hideCompany />
          </section>
        ) : null}
        {admin && company.client_id ? (
          <section id="onboarding" className="scroll-mt-6 rounded-2xl border border-line bg-white ring-soft">
            <div className="border-b border-line px-5 py-3">
              <h2 className="text-sm font-bold text-ink">Onboarding</h2>
              <p className="mt-0.5 text-xs text-muted">The client sees this list in their portal.</p>
            </div>
            {onboarding ? <StaffOnboarding clientId={company.client_id} items={onboardingView(onboarding, session.user.id)} /> : <p className="px-5 py-4 text-sm text-muted">This couldn&apos;t load. Refresh to try again.</p>}
          </section>
        ) : null}
        {admin && !billing ? (
          <section className="rounded-2xl border border-line bg-white px-5 py-4 ring-soft">
            <h2 className="text-sm font-bold text-ink">Billing</h2>
            <p className="mt-1 text-sm text-muted">This couldn&apos;t load. Refresh to try again.</p>
          </section>
        ) : null}
        {billing?.length ? (
          <section className="rounded-2xl border border-line bg-white ring-soft">
            <div className="flex items-baseline justify-between border-b border-line px-5 py-3">
              <h2 className="text-sm font-bold text-ink">Billing</h2>
              <span className="text-xs text-muted">{formatCurrency(billing.reduce((n, d) => n + d.balance, 0))} owed. From QuickBooks.</span>
            </div>
            <ul className="divide-y divide-line">
              {billing.slice(0, 12).map((d) => (
                <li key={d.doc_key} className="flex items-center gap-3 px-5 py-3 text-sm">
                  <span className="min-w-0 flex-1">
                    <span className="font-semibold text-ink">{DOC_LABEL[d.kind]} {d.doc_number ?? ""}</span>
                    <span className="block text-xs text-muted">{fmtDay(d.txn_date)}</span>
                  </span>
                  {d.kind === "invoice" ? (
                    <Badge tone={d.balance === 0 ? "green" : isOverdue(d, today) ? "red" : "amber"}>
                      {d.balance === 0 ? "Paid" : isOverdue(d, today) ? `${formatCurrency(d.balance)} late` : `${formatCurrency(d.balance)} open`}
                    </Badge>
                  ) : null}
                  <span className="font-semibold tabular-nums text-ink">{formatCurrency(d.total)}</span>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
        <div className="rounded-2xl border border-line bg-white ring-soft">
          <div className="border-b border-line px-5 py-3">
            <h2 className="text-sm font-bold text-ink">
              People <span className="font-normal text-caption">({contacts.length})</span>
            </h2>
          </div>
          {contacts.length === 0 ? (
            <p className="px-5 py-8 text-center text-sm text-muted">No contacts linked to this company.</p>
          ) : (
            <ul className="divide-y divide-line">
              {contacts.map((c) => (
                <li key={c.id}>
                  <Link href={`/portal/crm/contacts/${c.id}`} className="flex items-center gap-3 px-5 py-3 hover:bg-paper-soft">
                    <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-gradient-brand text-2xs font-bold text-white">
                      {contactInitials(c)}
                    </span>
                    <span className="min-w-0">
                      <span className="block text-sm font-semibold text-ink">{contactName(c)}</span>
                      <span className="block text-xs text-caption">{c.title || c.email || ""}</span>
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

        <div className="flex flex-col gap-5">
        {admin && company.client_id ? (
          <section id="portal" className="scroll-mt-6 rounded-2xl border border-line bg-white p-5 ring-soft">
            <h2 className="mb-3 text-sm font-bold text-ink">Client portal</h2>
            {access ? (
              <ClientAccess
                companyId={id} logins={access.logins} invites={access.invites}
                people={contacts.filter((c) => c.email).map((c) => ({ id: c.id, name: contactName(c), email: c.email! }))}
              />
            ) : <p className="text-sm text-muted">This couldn&apos;t load. Refresh to try again.</p>}
          </section>
        ) : null}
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
        {company.client_id && !company.archived_at ? null : <ArchiveButton id={id} archived={Boolean(company.archived_at)} />}
        </div>
      </div>
    </PortalShell>
  );
}
