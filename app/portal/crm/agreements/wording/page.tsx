import Link from "next/link";
import { WordingEditor } from "@/components/portal/crm/wording-editor";
import { PortalHeader, PortalShell } from "@/components/portal/ui";
import { requireAdmin } from "@/lib/auth";
import { currentTemplate } from "@/lib/crm/agreements/service";
import { createAdminClient } from "@/lib/supabase/admin";

export default async function WordingPage() {
  await requireAdmin();
  const db = createAdminClient();
  const [msa, sow] = await Promise.all([currentTemplate(db, "msa"), currentTemplate(db, "sow")]);
  return (
    <PortalShell wide>
      <Link href="/portal/crm/agreements" className="text-sm text-muted hover:text-ink">← Agreements</Link>
      <div className="mt-4">
        <PortalHeader title="Standard wording" subtitle="What every new MSA and SOW starts from. Agreements already started keep the wording they have." />
      </div>
      <WordingEditor
        key={`${msa?.version ?? 0}:${sow?.version ?? 0}`}
        msa={msa ? { version: msa.version, body: msa.body, savedAt: msa.created_at } : null}
        sow={sow ? { version: sow.version, body: sow.body, savedAt: sow.created_at } : null}
      />
    </PortalShell>
  );
}
