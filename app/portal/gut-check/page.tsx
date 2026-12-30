import Link from "next/link";
import { getActiveClient, getSession, requireCapability } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { EmptyState, NoClientState, PortalHeader, PortalShell } from "@/components/portal/ui";
import { GutCheckEditor, type EditorStart } from "@/components/portal/gut-check/editor";
import { GutCheckReportView } from "@/components/portal/gut-check/report";
import { buildReport } from "@/lib/gut-check-report/model";
import { getDraft, getPublished, NOT_READY, suggestInputs } from "@/lib/gut-check-report/service";

/**
 * The client's Gut Check. Same gate as Financials: gate first, fetch second.
 * A client sees only what GBTN published. GBTN admins get the editor, and the
 * draft is never read for anyone else.
 */
export default async function GutCheckReportPage({ searchParams }: { searchParams: Promise<{ client?: string }> }) {
  const client = await getActiveClient((await searchParams).client);
  if (!client) {
    const session = await getSession();
    return (
      <PortalShell>
        <PortalHeader title="Gut Check" />
        <div className="mt-8"><NoClientState isAdmin={Boolean(session?.isAdmin)} /></div>
      </PortalShell>
    );
  }
  const session = await requireCapability(client.id, "financials");
  const [published, draft] = await Promise.all([getPublished(client.id), session.isAdmin ? getDraft(client.id) : Promise.resolve(null)]);
  const day = published ? new Date(published.publishedAt).toLocaleDateString("en-US", { timeZone: "America/Phoenix", dateStyle: "long" }) : null;

  let body;
  if (draft) {
    const s = draft.inputs ? null : await suggestInputs(await createClient(), client.id);
    const initial: EditorStart = draft.inputs
      ? { to: draft.inputs.to, numbers: draft.inputs, told: draft.inputs.told, start: draft.inputs.start }
      : { to: s!.to, numbers: s!.values, told: { closeRate: s!.closeRate }, start: "" };
    body = (
      <>
        {draft.ready ? null : <p className="rounded-xl border border-watch/30 bg-watch-tint px-4 py-3 text-sm text-watch">{NOT_READY} You can try the numbers, but saving won&apos;t work.</p>}
        {/* Keyed so switching client never carries one client's numbers to another. */}
        <GutCheckEditor
          key={client.id}
          clientId={client.id}
          clientName={client.name}
          initial={initial}
          notes={s?.notes ?? []}
          hasDraft={Boolean(draft.inputs)}
          published={published && day ? { at: day, inputs: published.inputs } : null}
        />
      </>
    );
  } else if (published) {
    body = <GutCheckReportView report={buildReport(published.inputs)} clientName={client.name} />;
  } else {
    body = <EmptyState title="Your Gut Check isn't ready yet" body="It shows what happens between your pillars, from first call to finished work. It appears here once GBTN has gone over your numbers." />;
  }

  return (
    <PortalShell>
      <PortalHeader
        title="Gut Check"
        subtitle={published ? `${client.name}, prepared ${day}` : client.name}
        actions={published ? <Link href={`/portal/gut-check/print?client=${client.id}`} className="btn btn-secondary">Print or save PDF</Link> : undefined}
      />
      <div className="mt-6 space-y-6">{body}</div>
    </PortalShell>
  );
}
