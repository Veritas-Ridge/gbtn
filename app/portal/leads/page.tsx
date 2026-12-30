import type { Metadata } from "next";
import Link from "next/link";
import { ListTable } from "@/components/portal/list-table";
import { ScoreTiles } from "@/components/portal/score-tiles";
import { EmptyState, NoClientState, PortalHeader, PortalShell } from "@/components/portal/ui";
import { getActiveClient, requireCapability, sessionCan } from "@/lib/auth";
import { percent } from "@/lib/financials/metrics";
import { leadTiles, QUIET_DAYS, type LeadLists } from "@/lib/operating/lead-lists";
import { listsState, readLists } from "@/lib/operating/lists";
import { fmtDate, money } from "@/lib/ops/format";

export const metadata: Metadata = { title: "Leads" };

/** How a CRM's leads are handled, and which became Jobber quotes. Only for a client whose admin turned the lists on. */
export default async function LeadsPage({ searchParams }: { searchParams: Promise<{ client?: string }> }) {
  const client = await getActiveClient((await searchParams).client);
  if (!client) return <PortalShell><NoClientState isAdmin={false} /></PortalShell>;
  // Names and money, so it takes the same permission as the financials.
  const session = await requireCapability(client.id, "financials");
  const canManage = sessionCan(session, client.id, "manage_users");

  const state = await listsState(client.id, "gohighlevel");
  const lists = state?.on ? await readLists(client.id, "gohighlevel") : null;
  const readAt = state?.readAt ? new Date(state.readAt).toLocaleString("en-US", { timeZone: "America/Phoenix", dateStyle: "medium", timeStyle: "short" }) : null;

  return (
    <PortalShell>
      <PortalHeader
        title="Leads"
        subtitle={`${client.name}, from your CRM${readAt ? `. Last read ${readAt} Arizona time` : ""}.`}
        actions={canManage ? <Link href={`/portal/vantage?client=${encodeURIComponent(client.id)}`} className="btn btn-secondary">Manage connection</Link> : null}
      />
      <div className="mt-6 space-y-6">
        {state?.lastError ? (
          <p role="status" className="rounded-xl border border-watch/30 bg-watch-tint px-4 py-3 text-sm text-watch">
            {lists ? "The last refresh failed, so these are the last good lists. " : "The lists are on, but the last read failed. "}{state.lastError}
          </p>
        ) : null}
        {!state?.on ? (
          <EmptyState title="Lead lists are off" body={canManage ? "Turn them on under your CRM in Vantage settings." : "Ask your company's admin to turn them on in Vantage settings."} />
        ) : lists ? (
          <Lists l={lists} />
        ) : !state.lastError ? (
          <EmptyState title="Not read yet" body="The lists are on. Use Refresh now under your CRM in Vantage settings, or they'll fill in tonight." />
        ) : null}
      </div>
    </PortalShell>
  );
}

function Lists({ l }: { l: LeadLists }) {
  const b = l.bridge;
  const n = (v: number) => v.toLocaleString("en-US");
  const shown = (count: number, total: number) => (total > count ? ` Showing ${n(count)} of ${n(total)}.` : "");
  return (
    <>
      <ScoreTiles tiles={leadTiles(l)} />
      <div className="space-y-1 text-sm text-muted">
        <p>
          {n(l.won)} leads are marked won and {n(l.lost)} lost. The other {n(l.open.count)} are still open
          {l.open.neverMoved === null ? "" : `, and ${n(l.open.neverMoved)} of those never left their first stage`}. {n(l.open.noValue)} open leads have no value.
        </p>
        {b ? (
          <p>
            {n(b.matched)} of {n(b.quotes)} Jobber quotes match a lead: {n(b.by.email)} by email, {n(b.by.phone)} by phone and {n(b.by.name)} by name.
            {" "}Jobber&apos;s quotes start {fmtDate(b.from)}.
          </p>
        ) : l.bridgeNote ? <p>{l.bridgeNote}</p> : null}
        {l.missing.length ? <p>Not shared: {l.missing.join("; ")}.</p> : null}
      </div>

      {b ? (
        <ListTable
          title="Won in Jobber, still open in the CRM"
          note={`Mark these won so the CRM shows what is really selling. ${money(b.stillOpenValue)} in all.${shown(b.stillOpen.length, b.stillOpenTotal)}`}
          head={["Quote", "Customer", "CRM stage", "Value"]}
          right={1}
          empty="Every matched win is closed in the CRM."
          rows={b.stillOpen.map((w) => [`#${w.quote}`, w.name ?? "—", w.stage ?? "—", money(w.total)])}
        />
      ) : null}
      <ListTable
        title="By source"
        note={b ? `Leads since ${fmtDate(l.since)}. "Got a quote" counts only leads since ${fmtDate(b.from)}, when Jobber's quotes start.` : `Leads since ${fmtDate(l.since)}.`}
        head={b ? ["Source", "Leads", "Got a quote", "Quotes", "Won", "Won value"] : ["Source", "Leads"]}
        right={b ? 5 : 1}
        empty="No leads in this period."
        rows={l.sources.map((s) => (b ? [s.name, n(s.leads), s.recent ? `${n(s.recentQuoted)} of ${n(s.recent)} (${percent((s.recentQuoted / s.recent) * 100, 0)})` : "—", n(s.quotes), n(s.won), money(s.wonValue)] : [s.name, n(s.leads)]))}
      />
      <ListTable
        title="Where open leads sit"
        note={`Quiet means the CRM recorded no action, stage or status change in ${QUIET_DAYS} days. Calls made outside the CRM won't show.`}
        head={["Pipeline", "Stage", "Open", "Quiet", "Value"]}
        right={3}
        empty="No leads are open."
        rows={l.stages.map((s) => [s.pipeline, s.stage, n(s.open), n(s.quiet), money(s.value)])}
      />
      <ListTable
        title={b ? "Leads to call, no quote yet" : "Leads to call"}
        note={`Open leads from the last 60 days${b ? " with no Jobber quote found" : ""}. Anyone waiting on an appointment, design or price comes first, then the newest.${l.chaseSkipped ? ` Leaves out ${n(l.chaseSkipped)} in a stage that says they're finished, such as not qualified.` : ""}${shown(l.chase.length, l.chaseTotal)}`}
        head={["Lead", "Source", "Stage", "Owner", "Came in", "Last activity"]}
        right={2}
        empty="Nothing to chase."
        rows={l.chase.map((c) => [c.name ?? "—", c.source ?? "—", c.stage ?? "—", c.assigned ? "Assigned" : "No one", fmtDate(c.created), fmtDate(c.active)])}
      />
    </>
  );
}
