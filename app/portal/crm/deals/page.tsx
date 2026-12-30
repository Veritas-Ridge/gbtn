import { requireStaff } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { PortalHeader, PortalShell } from "@/components/portal/ui";
import { dealMoney, moneyText } from "@/lib/crm/deal-money";
import { DealBoard } from "@/components/portal/crm/deal-board";
import { getStages, listDeals } from "@/lib/crm/service";
import { getEngagementsByDeal, listLinkableClients } from "@/lib/crm/engagements";
import type { OfferRung } from "@/lib/crm/types";

export default async function DealsPage() {
  // Every page checks for itself. Layouts don't run on every request.
  await requireStaff();
  const db = await createClient();
  const [stages, deals] = await Promise.all([
    getStages(db),
    listDeals(db, "all"),
  ]);

  // Engagements + client list drive the Advantage OS convert widget. Read via
  // the service role: requireStaff above is the gate, and `clients` has no
  // select policy an employee passes, so an RLS read would come back empty for
  // employees. (`engagements` is readable to staff through
  // engagements_staff_write.)
  const admin = createAdminClient();
  const [engagementsMap, clients] = await Promise.all([
    getEngagementsByDeal(admin, deals.map((d) => d.id)),
    listLinkableClients(admin),
  ]);
  const engagementsByDeal: Record<string, { rung: OfferRung | null; name: string }> = {};
  for (const [dealId, e] of engagementsMap) {
    engagementsByDeal[dealId] = { rung: e.offer_rung, name: e.name };
  }

  const open = deals.filter((d) => d.status === "open");

  return (
    <PortalShell wide>
      <PortalHeader
        title="Deals"
        subtitle={`${open.length} open, ${moneyText(dealMoney(open))} in the pipeline`}
      />
      <DealBoard
        stages={stages}
        deals={deals}
        engagementsByDeal={engagementsByDeal}
        clients={clients}
      />
    </PortalShell>
  );
}
