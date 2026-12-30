import { redirect } from "next/navigation";
import { getActiveClient, requireCapability } from "@/lib/auth";
import { StartFiles, StartFinish } from "@/components/portal/get-started";
import { Pill } from "@/components/portal/home/section";
import { PortalHeader, PortalShell } from "@/components/portal/ui";
import { OperatingPanel } from "@/components/portal/vantage/operating-panel";
import { GUT_CHECK } from "@/lib/gut-check";
import { callTime, FILE_KINDS } from "@/lib/gut-check-intake/model";
import { openIntake } from "@/lib/gut-check-intake/service";
import { crmAppReady } from "@/lib/operating/crm-app";
import { CRM_NOTICES } from "@/lib/operating/crm-notices";
import { listOperating } from "@/lib/operating/service";
import { createAdminClient } from "@/lib/supabase/admin";
import { loaded } from "@/lib/supabase/read";
import { qboConfigured } from "@/lib/vantage/qbo/config";
import { getConnectionSummary } from "@/lib/vantage/service";

// Connecting a system does its first read before it answers.
export const maxDuration = 300;

/**
 * Where a Gut Check prospect gets ready for their review: connect, upload, done.
 * Only shows while the intake is open. It never shows the assessment, which is a
 * staff draft.
 */

const NOTICES: Record<string, { ok: boolean; text: string }> = {
  "qbo:connected": { ok: true, text: "QuickBooks is connected." },
  "qbo:cancelled": { ok: false, text: "QuickBooks sign in was cancelled. Nothing changed." },
  "qbo:expired": { ok: false, text: "That QuickBooks sign in expired. Try Connect again." },
  "qbo:not_configured": { ok: false, text: "QuickBooks can't be connected right now. Upload your statements below instead." },
  "qbo:error": { ok: false, text: "QuickBooks didn't connect. Try again, or upload your statements below." },
  "jobber:connected": { ok: true, text: "Jobber is connected." },
  "jobber:connected_no_read": { ok: false, text: "Jobber is connected, but the first read failed. We'll try again." },
  "jobber:cancelled": { ok: false, text: "Jobber sign in was cancelled. Nothing changed." },
  "jobber:expired": { ok: false, text: "That Jobber sign in expired. Try Connect again." },
  "jobber:not_configured": { ok: false, text: "Jobber can't be connected right now. Upload a report below instead." },
  "jobber:not_ready": { ok: false, text: "Jobber can't be connected right now. Upload a report below instead." },
  "jobber:error": { ok: false, text: "Jobber didn't connect. Try again." },
};

export default async function GetStartedPage({ searchParams }: { searchParams: Promise<{ client?: string; qbo?: string; jobber?: string; crm?: string }> }) {
  const sp = await searchParams;
  const client = await getActiveClient(sp.client);
  if (!client) redirect("/portal");
  await requireCapability(client.id, "manage_users");
  const intake = await openIntake(client.id);
  if (!intake) redirect(`/portal?client=${client.id}`);

  const [qbo, operating, files, crmApp] = await Promise.all([
    getConnectionSummary(client.id),
    listOperating(client.id),
    createAdminClient().from("documents").select("id, file_name, title").eq("client_id", client.id).order("created_at", { ascending: false }).limit(50),
    crmAppReady(),
  ]);
  const uploads = (loaded("files", files).data ?? []) as { id: string; file_name: string; title: string | null }[];
  const notice = sp.crm ? CRM_NOTICES[sp.crm] : NOTICES[sp.qbo ? `qbo:${sp.qbo}` : `jobber:${sp.jobber}`];
  const anything = Boolean(qbo?.connected || operating?.length || uploads.length);

  return (
    <PortalShell>
      <PortalHeader
        title={`Get ready for your ${GUT_CHECK.name}`}
        subtitle={
          intake.call_at && intake.call_status === "scheduled"
            ? `Your review is ${callTime(intake.call_at)}. Share what you can before then.`
            : "Share what you can and we'll have your numbers ready when we talk."
        }
      />
      <div className="mt-6 space-y-6">
        {notice ? (
          <p role="status" className={`rounded-xl border px-4 py-3 text-sm ${notice.ok ? "border-profit/30 bg-profit-tint text-profit" : "border-watch/30 bg-watch-tint text-watch"}`}>
            {notice.text}
          </p>
        ) : null}

        <section aria-labelledby="start-books" className="rounded-2xl border border-line bg-white p-5 ring-soft">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <h2 id="start-books" className="text-sm font-semibold text-ink">1. Your books</h2>
              <p className="mt-1 max-w-2xl text-sm text-muted">
                QuickBooks Online is the most useful thing you can connect. Access is read only: we can&apos;t change
                anything. No QuickBooks? Upload your statements in step 3.
              </p>
            </div>
            {qbo?.connected ? (
              <Pill tone="live">Connected{qbo.companyName ? `: ${qbo.companyName}` : ""}</Pill>
            ) : qboConfigured() ? (
              <a href={`/api/vantage/qbo/connect?client=${encodeURIComponent(client.id)}`} className="btn btn-primary shrink-0">Connect QuickBooks</a>
            ) : null}
          </div>
        </section>

        {operating ? (
          <div>
            <h2 className="mb-3 text-sm font-semibold text-ink">2. Your job system and CRM</h2>
            <OperatingPanel
              clientId={client.id}
              clientName={client.name}
              crmApp={crmApp}
              jobLists={null}
              connections={operating.map((o) => ({
                provider: o.provider,
                accountName: o.accountName,
                readAt: o.readAt ? new Date(o.readAt).toLocaleString("en-US", { timeZone: "America/Phoenix", dateStyle: "medium", timeStyle: "short" }) : null,
                lastError: o.lastError,
                via: o.via,
                disconnected: Boolean(o.disconnectedAt),
              }))}
            />
            <p className="mt-2 text-sm text-muted">On ServiceTitan or something else? Export a job or sales report and upload it below.</p>
          </div>
        ) : null}

        <StartFiles
          clientId={client.id}
          uploads={uploads.map((u) => ({ id: u.id, name: u.file_name, kind: FILE_KINDS.find((k) => k.label === u.title)?.label ?? "File" }))}
        />
        <StartFinish clientId={client.id} done={Boolean(intake.owner_done_at)} anything={anything} />
      </div>
    </PortalShell>
  );
}
