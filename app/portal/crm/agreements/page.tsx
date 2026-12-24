import Link from "next/link";
import { CrmNav } from "@/components/portal/crm/crm-nav";
import { AgreementList } from "@/components/portal/crm/agreement-list";
import { PortalHeader, PortalShell } from "@/components/portal/ui";
import { requireStaff } from "@/lib/auth";
import { currentTemplate, listAgreements, type AgreementListRow } from "@/lib/crm/agreements/service";
import { createAdminClient } from "@/lib/supabase/admin";

export default async function AgreementsPage() {
  const session = await requireStaff();
  let rows: AgreementListRow[] = [];
  let needsWording = false;
  let error: string | null = null;
  try {
    const db = createAdminClient();
    const [list, msa, sow] = await Promise.all([listAgreements(db), currentTemplate(db, "msa"), currentTemplate(db, "sow")]);
    rows = list;
    needsWording = !msa || !sow;
  } catch (e) {
    error = e instanceof Error ? e.message : "Couldn't load agreements.";
  }
  return (
    <PortalShell wide>
      <PortalHeader
        title="Agreements"
        subtitle="Every MSA and SOW, from first draft to signed. Start one from its deal."
        actions={session.isAdmin && !error ? (
          <Link href="/portal/crm/agreements/wording" className="rounded-xl border border-line bg-white px-4 py-2 text-sm font-semibold text-ink hover:bg-paper-soft">Standard wording</Link>
        ) : null}
      />
      <CrmNav />
      <div className="mt-6">
        {error ? <p className="text-sm text-muted">{error}</p> : null}
        {needsWording ? <p className="mb-4 rounded-xl bg-paper-soft p-4 text-sm text-ink">Add your standard MSA and SOW wording before writing the first agreement.</p> : null}
        {!error ? <AgreementList rows={rows} empty="No agreements yet. Open a deal and choose Write the agreement." /> : null}
      </div>
    </PortalShell>
  );
}
