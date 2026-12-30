import { getActiveClient, requireCapability } from "@/lib/auth";
import { PortalHeader, PortalShell, NoClientState } from "@/components/portal/ui";
import { ConnectionPanel } from "@/components/portal/vantage/connection-panel";
import { MappingQueue } from "@/components/portal/vantage/mapping-queue";
import { HistoryPanel } from "@/components/portal/vantage/history-panel";
import { ReadoutView } from "@/components/portal/vantage/readout";
import { PublishPanel } from "@/components/portal/vantage/publish-panel";
import { OperatingPanel } from "@/components/portal/vantage/operating-panel";
import { crmAppReady } from "@/lib/operating/crm-app";
import { CRM_NOTICES } from "@/lib/operating/crm-notices";
import { listsState } from "@/lib/operating/lists";
import { listOperating } from "@/lib/operating/service";
import { getPublication } from "@/lib/vantage/publish";
import { findingKey } from "@/lib/vantage/analysis";
import { qboConfigured } from "@/lib/vantage/qbo/config";
import { getConnectionSummary, getReadout, listMappings } from "@/lib/vantage/service";

// The history pull (a server action posted from this page) makes up to six
// QuickBooks report calls, and Intuit can be slow: MarcorSEN's first 36 month
// pull hit a 60 second limit on 2026-11-24. Same ceiling as the nightly cron.
export const maxDuration = 300;

/**
 * Vantage settings: connect a client's QuickBooks (read only) and map its chart of
 * accounts onto the GBTN standard.
 *
 * Gate first, fetch second. The page is open to GBTN admins and to the
 * client's own admins (manage_users), who can connect and disconnect. The
 * mapping queue is GBTN-internal analyst work: rendered only for platform
 * admins, and every mapping action re-asserts assertAdmin.
 */

const NOTICES: Record<string, { tone: "ok" | "warn"; text: string }> = {
  connected: { tone: "ok", text: "QuickBooks connected. The chart of accounts is synced and mapping suggestions are ready." },
  cancelled: { tone: "warn", text: "QuickBooks sign-in was cancelled. Nothing changed." },
  expired: { tone: "warn", text: "That QuickBooks sign-in expired or didn't start here. Try Connect again." },
  not_configured: { tone: "warn", text: "QuickBooks isn't configured on this deployment yet." },
  error: { tone: "warn", text: "QuickBooks connection failed." },
};

const JOBBER_NOTICES: Record<string, { tone: "ok" | "warn"; text: string }> = {
  connected: { tone: "ok", text: "Jobber connected. The CFO Briefing now reads it." },
  connected_no_read: { tone: "warn", text: "Jobber connected, but the first read failed. The reason is below." },
  cancelled: { tone: "warn", text: "Jobber sign-in was cancelled. Nothing changed." },
  expired: { tone: "warn", text: "That Jobber sign-in expired or didn't start here. Try Connect again." },
  not_configured: { tone: "warn", text: "GBTN hasn't added its Jobber app yet." },
  not_ready: { tone: "warn", text: "Jobber isn't switched on for the portal yet." },
  error: { tone: "warn", text: "Jobber connection failed. Try Connect again." },
};

export default async function VantagePage({
  searchParams,
}: {
  searchParams: Promise<{ client?: string; qbo?: string; jobber?: string; crm?: string; message?: string }>;
}) {
  const sp = await searchParams;
  // getActiveClient falls back to the first accessible client when ?client=
  // isn't one this user can see, so everything below uses client.id, never sp.client.
  const client = await getActiveClient(sp.client);
  if (!client) {
    return (
      <PortalShell>
        <NoClientState isAdmin={false} />
      </PortalShell>
    );
  }
  const session = await requireCapability(client.id, "manage_users");

  const [connection, rows, readout, publication, operating, crmApp, jobLists, leadLists] = await Promise.all([
    getConnectionSummary(client.id),
    session.isAdmin ? listMappings(client.id) : Promise.resolve([]),
    session.isAdmin ? getReadout(client.id) : Promise.resolve(null),
    session.isAdmin ? getPublication(client.id) : Promise.resolve(null),
    listOperating(client.id, true),
    crmAppReady(),
    listsState(client.id, "jobber"),
    listsState(client.id, "gohighlevel"),
  ]);
  const awaitingApproval = rows.filter((r) => r.status !== "approved").length;
  const crm = sp.crm ? CRM_NOTICES[sp.crm] : undefined;
  const notice = sp.qbo ? NOTICES[sp.qbo] : sp.jobber ? JOBBER_NOTICES[sp.jobber] : crm ? { tone: crm.ok ? ("ok" as const) : ("warn" as const), text: crm.text } : undefined;

  return (
    <PortalShell>
      <PortalHeader
        title="Vantage settings"
        subtitle={`${client.name}: connections${session.isAdmin ? " and account mapping" : ""}.`}
      />
      <div className="mt-6 space-y-6">
        {notice ? (
          <p
            className={`rounded-xl border px-4 py-3 text-sm ${
              notice.tone === "ok" ? "border-profit/30 bg-profit-tint text-profit" : "border-watch/30 bg-watch-tint text-watch"
            }`}
          >
            {notice.text}
            {sp.qbo === "error" && sp.message ? ` ${sp.message.slice(0, 200)}` : ""}
          </p>
        ) : null}

        <ConnectionPanel
          clientId={client.id}
          clientName={client.name}
          configured={qboConfigured()}
          connection={
            connection
              ? {
                  companyName: connection.companyName,
                  realmId: connection.realmId,
                  environment: connection.environment,
                  connected: connection.connected,
                  lastSyncedAt: connection.lastSyncedAt,
                  disconnectedAt: connection.disconnectedAt,
                }
              : null
          }
        />

        {/* Null until migration 0049 has been run. */}
        {operating ? (
          <OperatingPanel
            clientId={client.id}
            clientName={client.name}
            crmApp={crmApp}
            lists={jobLists && leadLists ? { jobber: { on: jobLists.on, lastError: jobLists.lastError }, gohighlevel: { on: leadLists.on, lastError: leadLists.lastError } } : null}
            connections={operating.map((o) => ({
              provider: o.provider,
              accountName: o.accountName,
              readAt: o.readAt
                ? new Date(o.readAt).toLocaleString("en-US", { timeZone: "America/Phoenix", dateStyle: "medium", timeStyle: "short" })
                : null,
              lastError: o.lastError,
              via: o.via,
              disconnected: Boolean(o.disconnectedAt),
            }))}
          />
        ) : null}

        {session.isAdmin && connection?.connected ? (
          <HistoryPanel clientId={client.id} syncedAt={connection.historySyncedAt} pending={awaitingApproval} />
        ) : null}
        {session.isAdmin && connection && readout ? (
          <ReadoutView readout={readout} historyFrom={connection.historyFrom} historyTo={connection.historyTo} />
        ) : null}
        {session.isAdmin && connection && readout ? (
          <PublishPanel
            clientId={client.id}
            clientName={client.name}
            findings={readout.findings.map((f) => ({ key: findingKey(f), title: f.title, severity: f.severity }))}
            current={
              publication ? { count: publication.findings.length, publishedAt: publication.publishedAt, note: publication.note } : null
            }
          />
        ) : null}

        {session.isAdmin && connection ? <MappingQueue clientId={client.id} rows={rows} /> : null}
      </div>
    </PortalShell>
  );
}
