import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { ScoreTiles } from "@/components/portal/score-tiles";
import { EmptyState, NoClientState, PortalHeader, PortalShell } from "@/components/portal/ui";
import { getActiveClient, requireCapability, sessionCan } from "@/lib/auth";
import { percent } from "@/lib/financials/metrics";
import { ageDays, jobListsView } from "@/lib/operating/job-lists";
import { listsState, readLists } from "@/lib/operating/lists";
import { phoenixDate } from "@/lib/operating/snapshots";
import { fmtDate, money } from "@/lib/ops/format";

export const metadata: Metadata = { title: "Quotes and jobs" };

/** Jobber's quotes and jobs as lists to work from. Only for a client whose admin turned them on. */
export default async function JobsPage({ searchParams }: { searchParams: Promise<{ client?: string }> }) {
  const client = await getActiveClient((await searchParams).client);
  if (!client) return <PortalShell><NoClientState isAdmin={false} /></PortalShell>;
  // Names and money, so it takes the same permission as the financials.
  const session = await requireCapability(client.id, "financials");
  const canManage = sessionCan(session, client.id, "manage_users");

  const state = await listsState(client.id);
  const lists = state?.on ? await readLists(client.id) : null;
  const view = lists ? jobListsView(lists) : null;
  const today = phoenixDate(Date.now());
  const readAt = state?.readAt ? new Date(state.readAt).toLocaleString("en-US", { timeZone: "America/Phoenix", dateStyle: "medium", timeStyle: "short" }) : null;

  return (
    <PortalShell>
      <PortalHeader
        title="Quotes and jobs"
        subtitle={`${client.name}, from Jobber${readAt ? `. Last read ${readAt} Arizona time` : ""}.`}
        actions={canManage ? <Link href={`/portal/vantage?client=${encodeURIComponent(client.id)}`} className="btn btn-secondary">Manage connection</Link> : null}
      />
      <div className="mt-6 space-y-6">
        {state?.lastError ? (
          <p role="status" className="rounded-xl border border-watch/30 bg-watch-tint px-4 py-3 text-sm text-watch">
            {lists ? "The last refresh failed, so these are the last good lists. " : "The lists are on, but the first read failed. "}{state.lastError}
          </p>
        ) : null}

        {!state?.on ? (
          <EmptyState title="Quote and job lists are off" body={canManage ? "Turn them on under Jobber on the Vantage page." : "Ask your company's admin to turn them on in Vantage."} />
        ) : lists && view ? (
          <>
            <ScoreTiles tiles={view.tiles} />
            {lists.missing.length ? <p className="text-sm text-muted">Jobber didn&apos;t share: {lists.missing.join(", ")}.</p> : null}

            <List
              title="Quotes to chase"
              note="Sent and not answered, or sent back for changes. Biggest first."
              head={["Quote", "Customer", "Salesperson", "Status", "Age", "Value"]}
              right={2}
              empty="No quotes are waiting."
              rows={view.chase.map((q) => [<Ref key="n" n={q.number} url={q.url} />, <Who key="c" name={q.customer} title={q.title} />, q.salesperson ?? "—", q.status === "changes" ? "Changes requested" : "Waiting", `${ageDays(q.created, today)} days`, money(q.total)])}
            />
            <List
              title="Won, no job yet"
              note="Approved in Jobber but not turned into a job. Schedule these, or archive the ones that aren't happening."
              head={["Quote", "Customer", "Salesperson", "Age", "Value"]}
              right={2}
              empty="Every approved quote has a job."
              rows={view.unscheduled.map((q) => [<Ref key="n" n={q.number} url={q.url} />, <Who key="c" name={q.customer} title={q.title} />, q.salesperson ?? "—", `${ageDays(q.created, today)} days`, money(q.total)])}
            />
            {lists.billing ? (
              <List
                title="Finished, left to bill"
                note="Marked complete in Jobber with part not invoiced there. Work billed straight in QuickBooks will still show here."
                head={["Job", "Customer", "Salesperson", "Finished", "Job value", "Left to bill"]}
                right={2}
                empty="Every finished job is fully billed."
                rows={view.toBill.map((j) => [<Ref key="n" n={j.number} url={j.url} />, <Who key="c" name={j.customer} title={j.title} />, j.salesperson ?? "—", fmtDate(j.finished), money(j.total), money(j.unbilled ?? 0)])}
              />
            ) : null}
            <List
              title="Open jobs"
              note="Not marked complete in Jobber. A start date well in the past often means the work is done and nobody closed the job."
              head={["Job", "Customer", "Salesperson", "Start", "Job value", "Left to bill"]}
              right={2}
              empty="No jobs are open."
              rows={view.open.map((j) => [<Ref key="n" n={j.number} url={j.url} />, <Who key="c" name={j.customer} title={j.title} />, j.salesperson ?? "—", fmtDate(j.start), money(j.total), j.unbilled === null ? "—" : money(j.unbilled)])}
            />
            <List
              title="By salesperson"
              note={`Quotes written since ${fmtDate(lists.since)}. Win rate counts only quotes that were won or lost.`}
              head={["Salesperson", "Quotes", "Quoted", "Waiting", "Won", "Won value", "Win rate"]}
              right={6}
              empty="No quotes in this period."
              rows={view.bySalesperson.map((r) => [r.name, r.quotes, money(r.quoted), r.waiting, r.won, money(r.wonValue), r.winRate === null ? "—" : percent(r.winRate, 0)])}
            />
          </>
        ) : !state.lastError ? (
          <EmptyState title="Not read yet" body="The lists are on. Use Refresh now on the Vantage page, or they'll fill in tonight." />
        ) : null}
      </div>
    </PortalShell>
  );
}

function Ref({ n, url }: { n: string; url: string | null }) {
  return url ? <a href={url} target="_blank" rel="noopener noreferrer" className="font-semibold text-ink underline underline-offset-2">#{n}</a> : <>#{n}</>;
}

function Who({ name, title }: { name: string | null; title: string | null }) {
  return (
    <>
      <span className="block text-ink">{name ?? "—"}</span>
      {title ? <span className="block text-xs text-caption">{title}</span> : null}
    </>
  );
}

/** `right` is how many columns at the end hold numbers. */
function List({ title, note, head, rows, right, empty }: { title: string; note: string; head: string[]; rows: ReactNode[][]; right: number; empty: string }) {
  const side = (i: number) => (i >= head.length - right ? "text-right tabular-nums" : "text-left");
  return (
    <section aria-label={title} className="rounded-2xl border border-line bg-white p-5 ring-soft">
      <h2 className="text-base font-bold text-ink">{title}</h2>
      <p className="mt-1 max-w-2xl text-sm text-muted">{note}</p>
      {rows.length ? (
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[44rem] text-sm">
            <thead>
              <tr className="text-2xs font-semibold uppercase tracking-[0.12em] text-caption">
                {head.map((h, i) => <th key={h} scope="col" className={`pb-2 pr-4 last:pr-0 ${side(i)}`}>{h}</th>)}
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={i} className="border-t border-line align-top text-ink">
                  {r.map((c, j) => <td key={j} className={`py-2 pr-4 last:pr-0 ${side(j)}`}>{c}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="mt-4 text-sm text-muted">{empty}</p>
      )}
    </section>
  );
}
