import { getSession, getActiveClient, requireCapability, sessionCan } from "@/lib/auth";
import {
  PortalHeader,
  PortalShell,
  EmptyState,
  NoClientState,
} from "@/components/portal/ui";
import { OperatingModel } from "@/components/portal/levers/operating-model";
import { getFeed, phoenixToday } from "@/lib/ops/feed";
import { leversFromFunnel } from "@/lib/ops/levers";

// Client-specific interactive tool. Currently scoped to Floor Daddy.
const ENABLED_SLUGS = new Set(["floor-daddy"]);

export default async function OperationalLeversPage({
  searchParams,
}: {
  searchParams: Promise<{ client?: string }>;
}) {
  const { client: clientParam } = await searchParams;
  const session = await getSession();
  const activeClient = await getActiveClient(clientParam);
  // Gate before any data fetch: dashboards read via the service role,
  // which bypasses RLS, so this is the real enforcement point.
  if (activeClient) await requireCapability(activeClient.id, "ops");

  if (!activeClient) {
    return (
      <PortalShell>
        <PortalHeader title="Operational Levers" />
        <div className="mt-8">
          <NoClientState isAdmin={Boolean(session?.isAdmin)} />
        </div>
      </PortalShell>
    );
  }

  if (!ENABLED_SLUGS.has(activeClient.slug)) {
    return (
      <PortalShell>
        <PortalHeader title="Operational Levers" subtitle={activeClient.name} />
        <div className="mt-8">
          <EmptyState
            title="Not set up for this client"
            body="This interactive operating model is tailored per client. Ask Tyler to build one for your business."
          />
        </div>
      </PortalShell>
    );
  }

  // The model works without the feed, so a feed that can't be read costs the
  // real starting points and nothing else.
  const feed = await getFeed(activeClient.id).catch((e) => {
    console.error("levers feed:", e);
    return null;
  });
  const start = leversFromFunnel(feed?.funnel ?? null, phoenixToday(), {
    marketing: Boolean(session && sessionCan(session, activeClient.id, "marketing")),
    financials: Boolean(session && sessionCan(session, activeClient.id, "financials")),
  });

  return (
    <PortalShell>
      <PortalHeader
        title="Operational Levers"
        subtitle={`${activeClient.name} · daily operating model`}
      />
      <div className="mt-8">
        <OperatingModel start={start} />
      </div>
    </PortalShell>
  );
}
