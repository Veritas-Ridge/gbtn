import Link from "next/link";
import { redirect } from "next/navigation";
import { getActiveClient, requireCapability } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { ClientOnboarding } from "@/components/portal/onboarding-list";
import { EmptyState, PortalHeader, PortalShell } from "@/components/portal/ui";
import { listOnboarding, onboardingView } from "@/lib/engagements/onboarding";

export default async function OnboardingPage({ searchParams }: { searchParams: Promise<{ client?: string }> }) {
  const client = await getActiveClient((await searchParams).client);
  if (!client) redirect("/portal");
  // Items can mention accounts and records, so they follow the financials capability.
  const session = await requireCapability(client.id, "financials");
  const items = onboardingView(await listOnboarding(createAdminClient(), client.id), session.user.id);
  const mine = items.filter((i) => i.owner === "client" && i.status === "requested").length;

  return (
    <PortalShell>
      <PortalHeader
        title="Getting started"
        subtitle={items.length === 0 ? client.name : mine === 0 ? "Nothing left on your side. Thank you." : `${mine} item${mine === 1 ? "" : "s"} left on your side. Check each one off when it's done.`}
        actions={
          <Link href={`/portal/documents?client=${client.id}`} className="rounded-xl bg-ink px-4 py-2 text-sm font-semibold text-white hover:bg-ink/90">Share files</Link>
        }
      />
      {items.length ? <ClientOnboarding items={items} canMark={!session.isAdmin} /> : (
        <div className="mt-6"><EmptyState title="Nothing here yet" body="When GBTN needs something from you to get started, it shows here." /></div>
      )}
    </PortalShell>
  );
}
