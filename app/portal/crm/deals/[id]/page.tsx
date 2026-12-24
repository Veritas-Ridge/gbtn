import Link from "next/link";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { ActivityPanel, DealTasks, DealTerms, StageSelect, StartAgreementButton } from "@/components/portal/crm/deal-detail";
import { Badge } from "@/components/portal/crm/ui";
import { PortalHeader, PortalShell } from "@/components/portal/ui";
import { requireStaff } from "@/lib/auth";
import { KIND_LABEL, STATUS_LABEL } from "@/lib/crm/agreements/model";
import { getAgreementForDeal, getEnvelopeView, runChecks, type AgreementRow, type EnvelopeView } from "@/lib/crm/agreements/service";
import { getEngagementsByDeal } from "@/lib/crm/engagements";
import { getActivities, getDeal, getDealTasks, getStages, listCompanies, listContacts } from "@/lib/crm/service";
import { contactName, RUNG_LABEL } from "@/lib/crm/types";
import { envelopeStatusLabel } from "@/lib/esign/types";
import { formatCurrency } from "@/lib/format";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

const PER: Record<string, string> = { monthly: " a month", annual: " a year", one_time: "" };

export default async function DealPage({ params }: { params: Promise<{ id: string }> }) {
  await requireStaff();
  const { id } = await params;
  const db = await createClient();
  const deal = await getDeal(db, id);
  if (!deal) notFound();
  const admin = createAdminClient();
  const [stages, contacts, companies, activities, tasks, engagements, agreement] = await Promise.all([
    getStages(db),
    listContacts(db, { limit: 500 }),
    listCompanies(db),
    getActivities(db, { dealId: id }),
    getDealTasks(db, id),
    getEngagementsByDeal(admin, [id]),
    loadAgreement(id),
  ]);
  const engagement = engagements.get(id) ?? null;

  return (
    <PortalShell wide>
      <Link href="/portal/crm/deals" className="text-sm text-muted hover:text-ink">← All deals</Link>
      <div className="mt-4">
        <PortalHeader
          title={deal.title}
          subtitle={`${formatCurrency(Number(deal.value) || 0)}${PER[deal.value_type] ?? ""}`}
          actions={<StageSelect dealId={id} stageId={deal.stage_id} stages={stages} />}
        />
      </div>
      <p className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-sm">
        {deal.company ? <Link className="font-semibold text-brand-700 hover:underline" href={`/portal/crm/companies/${deal.company.id}`}>{deal.company.name}</Link> : null}
        {deal.contact ? <Link className="font-semibold text-brand-700 hover:underline" href={`/portal/crm/contacts/${deal.contact.id}`}>{contactName(deal.contact)}</Link> : null}
        {deal.status === "lost" && deal.lost_reason ? <span className="text-muted">Lost: {deal.lost_reason}</span> : null}
      </p>

      <div className="mt-6 grid gap-5 lg:grid-cols-2">
        <div className="flex min-w-0 flex-col gap-5">
          <Card title="Agreement">
            {agreement.error ? <p className="text-sm text-muted">{agreement.error}</p> : null}
            {!agreement.error && !agreement.row ? (
              <>
                <p className="mb-3 text-sm text-muted">Write the MSA and SOW from your standard wording, then send both for signature together.</p>
                <StartAgreementButton dealId={id} hasCompany={!!deal.company_id} />
              </>
            ) : null}
            {agreement.row ? <AgreementSummary dealId={id} row={agreement.row} envelope={agreement.envelope} toFix={agreement.toFix} /> : null}
          </Card>
          {engagement ? (
            <Card title="Engagement">
              <p className="text-sm font-semibold text-ink">{engagement.name}</p>
              {engagement.offer_rung ? <p className="mt-0.5 text-xs text-muted">{RUNG_LABEL[engagement.offer_rung]}</p> : null}
              <Link className="mt-3 inline-block text-sm font-semibold text-brand-700 hover:underline" href={`/portal?client=${engagement.client_id}`}>Open the client workspace</Link>
            </Card>
          ) : null}
          <Card title="Deal details">
            <DealTerms
              key={deal.updated_at}
              deal={deal}
              contacts={contacts.rows.map((c) => ({ id: c.id, first_name: c.first_name, last_name: c.last_name, email: c.email }))}
              companies={companies.map((c) => ({ id: c.id, name: c.name }))}
              companyLocked={!!agreement.row}
            />
          </Card>
        </div>
        <div className="flex min-w-0 flex-col gap-5">
          <Card title="Next steps"><DealTasks tasks={tasks} /></Card>
          <Card title="History">
            <ActivityPanel activities={activities} link={{ deal_id: id, company_id: deal.company_id, contact_id: deal.contact_id }} />
          </Card>
        </div>
      </div>
    </PortalShell>
  );
}

type Loaded = { row: AgreementRow | null; envelope: EnvelopeView | null; toFix: number; error: string | null };

// The deal page still has to work if agreements can't be read.
async function loadAgreement(dealId: string): Promise<Loaded> {
  try {
    const db = createAdminClient();
    const row = await getAgreementForDeal(db, dealId);
    if (!row) return { row: null, envelope: null, toFix: 0, error: null };
    const editing = row.status === "draft" || row.status === "review";
    const [envelope, checks] = await Promise.all([getEnvelopeView(db, row.envelope_id), editing ? runChecks(db, row) : Promise.resolve([])]);
    return { row, envelope, toFix: checks.filter((c) => c.level === "block").length, error: null };
  } catch (e) {
    return { row: null, envelope: null, toFix: 0, error: e instanceof Error ? e.message : "Couldn't load the agreement." };
  }
}

function AgreementSummary({ dealId, row, envelope, toFix }: { dealId: string; row: AgreementRow; envelope: EnvelopeView | null; toFix: number }) {
  const waiting = envelope?.status === "in_progress" ? envelope.recipients.find((r) => r.status !== "signed") : null;
  const status = envelope && row.status === "sent" ? envelopeStatusLabel(envelope.status) : STATUS_LABEL[row.status];
  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-semibold text-ink">{KIND_LABEL[row.kind]}</span>
        <Badge tone={row.status === "signed" ? "green" : row.status === "sent" ? "blue" : "neutral"}>{status}</Badge>
      </div>
      {waiting ? <p className="mt-1.5 text-sm text-muted">Waiting on {waiting.name}.</p> : null}
      {toFix ? <p className="mt-1.5 text-sm text-muted">{toFix} {toFix === 1 ? "thing" : "things"} left before it can be sent.</p> : null}
      <Link href={`/portal/crm/deals/${dealId}/agreement`} className="mt-3 inline-flex rounded-xl bg-ink px-4 py-2 text-sm font-semibold text-white hover:bg-ink/90">
        {row.status === "draft" ? "Keep writing" : row.status === "review" ? "Review" : "Open"}
      </Link>
    </>
  );
}

function Card({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="rounded-2xl border border-line bg-white p-5 ring-soft">
      <h2 className="mb-3 text-sm font-bold text-ink">{title}</h2>
      {children}
    </section>
  );
}
