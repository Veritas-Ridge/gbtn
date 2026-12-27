import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { AgreementBuilder } from "@/components/portal/crm/agreement-builder";
import { Badge } from "@/components/portal/crm/ui";
import { PortalHeader, PortalShell } from "@/components/portal/ui";
import { requireStaff } from "@/lib/auth";
import { loaded } from "@/lib/supabase/read";
import { KIND_LABEL, STATUS_LABEL } from "@/lib/crm/agreements/model";
import { currentTemplate, getAgreementForDeal, getEnvelopeView, loadCheckBase, loadOptions, toContent } from "@/lib/crm/agreements/service";
import { listLinkableClients } from "@/lib/crm/engagements";
import { createAdminClient } from "@/lib/supabase/admin";

// Sending builds, stores and emails the packet inside one server action.
export const maxDuration = 300;

export default async function AgreementPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await requireStaff();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const db = createAdminClient();
  const a = await getAgreementForDeal(db, id);
  if (!a) redirect(`/portal/crm/deals/${id}`);

  const [base, envelope, sowT, companyRes, clients, linkedRes, dealRes, options] = await Promise.all([
    loadCheckBase(db, a),
    getEnvelopeView(db, a.envelope_id),
    currentTemplate(db, "sow"),
    db.from("crm_companies").select("name, client_id").eq("id", a.company_id).maybeSingle(),
    session.isAdmin ? listLinkableClients(db) : Promise.resolve([]),
    db.from("crm_companies").select("client_id").not("client_id", "is", null),
    db.from("crm_deals").select("title").eq("id", id).maybeSingle(),
    loadOptions(db, a),
  ]);
  for (const r of [companyRes, linkedRes, dealRes]) loaded("the agreement's deal and company", r);
  const linked = new Set((linkedRes.data ?? []).map((r) => r.client_id as string));
  const companyName = (companyRes.data?.name as string | undefined) ?? "Company";
  const workspace = clients.find((c) => c.id === companyRes.data?.client_id) ?? null;

  return (
    <PortalShell wide>
      <Link href={`/portal/crm/deals/${id}`} className="text-sm text-muted hover:text-ink">← {(dealRes.data?.title as string | undefined) ?? "Deal"}</Link>
      <div className="mt-4">
        <PortalHeader
          title={KIND_LABEL[a.kind]}
          subtitle={companyName}
          actions={<Badge tone={a.status === "signed" ? "green" : a.status === "sent" ? "blue" : "neutral"}>{STATUS_LABEL[a.status]}</Badge>}
        />
      </div>
      <AgreementBuilder
        id={a.id}
        dealId={id}
        status={a.status}
        revision={a.revision}
        content={toContent(a)}
        base={base}
        library={sowT?.body.workstreams ?? []}
        isAdmin={session.isAdmin}
        envelope={envelope}
        workspace={workspace}
        workspaces={clients.filter((c) => !linked.has(c.id))}
        companyName={companyName}
        options={options}
      />
    </PortalShell>
  );
}
