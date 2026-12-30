import type { Metadata } from "next";
import Link from "next/link";
import { OperatingChart } from "@/components/portal/briefing/operating-chart";
import { ScoreTiles } from "@/components/portal/score-tiles";
import { EmptyState, NoClientState, PortalHeader, PortalShell } from "@/components/portal/ui";
import { getActiveClient, requireCapability, sessionCan } from "@/lib/auth";
import { CRM_NOTICES } from "@/lib/operating/crm-notices";
import { pipelineView } from "@/lib/operating/pipeline-view";
import { listOperating } from "@/lib/operating/service";
import { phoenixMonth } from "@/lib/operating/snapshots";
import { qboConfigured } from "@/lib/vantage/qbo/config";
import { getConnectionSummary } from "@/lib/vantage/service";

export const metadata: Metadata = { title: "Pipeline" };

/** What a connected CRM says: opportunities in, won, and still open. Then the books. */
export default async function PipelinePage({ searchParams }: { searchParams: Promise<{ client?: string; crm?: string }> }) {
  const sp = await searchParams;
  const client = await getActiveClient(sp.client);
  if (!client) return <PortalShell><NoClientState isAdmin={false} /></PortalShell>;
  // Pipeline value is money, so it takes the same permission as the financials.
  const session = await requireCapability(client.id, "financials");
  const canConnect = sessionCan(session, client.id, "manage_users");

  const [systems, qbo] = await Promise.all([listOperating(client.id), getConnectionSummary(client.id)]);
  const crm = systems?.find((s) => s.provider === "gohighlevel");
  const view = crm?.read?.kind === "leads" && crm.readAt ? pipelineView(crm.read, phoenixMonth(crm.readAt)) : null;
  const q = `?client=${encodeURIComponent(client.id)}`;
  const notice = sp.crm === "connected" && crm ? CRM_NOTICES.connected : null;
  const readAt = crm?.readAt ? new Date(crm.readAt).toLocaleString("en-US", { timeZone: "America/Phoenix", dateStyle: "medium", timeStyle: "short" }) : null;

  return (
    <PortalShell>
      <PortalHeader
        title="Pipeline"
        subtitle={crm ? `${crm.accountName ?? client.name}, from your CRM${readAt ? `. Last read ${readAt} Arizona time` : ""}.` : client.name}
        actions={crm && canConnect ? <Link href={`/portal/vantage${q}`} className="btn btn-secondary">Manage connection</Link> : null}
      />
      <div className="mt-6 space-y-6">
        {notice && !crm?.lastError ? <p role="status" className="rounded-xl border border-profit/30 bg-profit-tint px-4 py-3 text-sm text-profit">{notice.text}</p> : null}
        {crm?.lastError ? (
          <p role="status" className="rounded-xl border border-watch/30 bg-watch-tint px-4 py-3 text-sm text-watch">
            {crm.readAt ? "The last refresh failed, so these are the last good numbers. " : "Your CRM is connected, but the first read failed. We'll try again tonight. "}{crm.lastError}
          </p>
        ) : null}

        {!crm ? (
          <EmptyState title="No CRM connected" body={canConnect ? "Connect your CRM in Vantage settings to see opportunities, win rate and open pipeline." : "Ask your company's admin to connect your CRM in Vantage settings."} />
        ) : view ? (
          <>
            <ScoreTiles tiles={view.tiles} columns={3} />
            {view.note ? <p className="text-sm text-muted">{view.note}</p> : null}
            <OperatingChart chart={view.chart} />
          </>
        ) : crm.read ? (
          <EmptyState title="Connected, and nothing in the pipeline yet" body="This account has no opportunities from the last 13 months. They'll show here the night after the first one is added." />
        ) : null}

        {crm ? (
          <section aria-labelledby="next" className="rounded-2xl border border-line bg-white p-5 ring-soft sm:flex sm:items-center sm:justify-between sm:gap-6">
            <div>
              <h2 id="next" className="text-base font-bold text-ink">{qbo?.connected ? "Your books are connected too" : "Now see it beside your books"}</h2>
              <p className="mt-1 max-w-2xl text-sm text-muted">
                {qbo?.connected
                  ? "The CFO Briefing reads your pipeline and your financials together."
                  : canConnect
                    ? "Connect QuickBooks to see whether the work you win makes money. Access is read only: we can't change anything."
                    : "Ask your company's admin to connect QuickBooks, and you'll see whether the work you win makes money."}
              </p>
            </div>
            {qbo?.connected ? (
              <Link href={`/portal/briefing${q}`} className="btn btn-primary mt-4 shrink-0 sm:mt-0">Open the briefing</Link>
            ) : canConnect && qboConfigured() ? (
              <a href={`/api/vantage/qbo/connect${q}`} className="btn btn-primary mt-4 shrink-0 sm:mt-0">Connect QuickBooks</a>
            ) : null}
          </section>
        ) : null}
      </div>
    </PortalShell>
  );
}
