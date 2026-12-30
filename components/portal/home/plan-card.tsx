import type { ReactNode } from "react";
import { OFFER_RUNGS, RUNG_LABEL, type OfferRung } from "@/lib/crm/types";
import type { Cadence, CadencePhase, PortalHomeEngagement } from "@/lib/engagements/portal-model";
import { RungEditor } from "./rung-editor";
import { Pill, SoftNote, StaffNote } from "./section";

// The plan: which engagement this is, how far along it is, and what comes next.
// Every client-visible field is the same for every viewer. Platform admins get
// muted staff-only lines on top. Nothing from crm_deals or GBTN's own pipeline
// is ever shown to a client.

function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

function Rungs({ rung }: { rung: OfferRung }) {
  const at = OFFER_RUNGS.indexOf(rung);
  return (
    <ol aria-label="Stage" className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
      {OFFER_RUNGS.map((r, i) => (
        <li key={r} aria-current={i === at ? "step" : undefined} className="flex items-center gap-2">
          {i > 0 ? <span aria-hidden="true" className="text-caption">→</span> : null}
          <span className={i === at ? "font-semibold text-ink" : "text-caption"}>{RUNG_LABEL[r]}</span>
        </li>
      ))}
    </ol>
  );
}

function Phase({ label, p, planned }: { label: string; p: CadencePhase; planned: string | null }) {
  return (
    <div className="min-w-0">
      <p className="text-xs font-semibold text-caption">{label}</p>
      <h3 className="mt-1 text-base font-semibold text-ink">{p.name}</h3>
      <p className="mt-0.5 text-sm text-muted">{[p.dateLabel?.replace(" · ", ", "), planned].filter(Boolean).join(". ")}</p>
      {p.purpose ? <p className="mt-2 line-clamp-2 text-sm text-muted">{p.purpose}</p> : null}
    </div>
  );
}

function Phases({ c, staff }: { c: Cadence; staff: boolean }) {
  if (c.phasesFailed) return <p className="text-sm text-muted">The phases aren&apos;t available right now.</p>;
  if (c.phaseCount === 0) return <p className="text-sm text-muted">{staff ? "This engagement has no phases yet." : "The phases of our work together will show here once they're set."}</p>;
  if (c.allPhasesComplete || !c.current) return <p className="text-sm font-medium text-ink">All {plural(c.phaseCount, "phase", "phases")} complete.</p>;
  const now = c.current;
  const count = (p: CadencePhase, done: boolean) =>
    c.deliverables === null || p.deliverableTotal === 0 ? null : done ? `${p.deliverableDone} of ${p.deliverableTotal} delivered` : `${plural(p.deliverableTotal, "deliverable", "deliverables")} planned`;
  return (
    <>
      <div className="flex items-center gap-3">
        <div aria-hidden="true" className="flex flex-1 gap-1">
          {Array.from({ length: c.phaseCount }, (_, i) => (
            <span key={i} className={`h-1.5 flex-1 rounded-full ${i + 1 < now.ordinal ? "bg-steel" : i + 1 === now.ordinal ? "bg-ink" : "bg-line"}`} />
          ))}
        </div>
        <p className="text-sm text-muted">Phase {now.ordinal} of {c.phaseCount}</p>
      </div>
      <div className="mt-4 grid gap-5 sm:grid-cols-2">
        <Phase label={c.currentLabel} p={now} planned={count(now, true)} />
        {c.next ? (
          // On the sequence fallback the current phase already says "Up next".
          <Phase label={c.currentLabel === "Up next" ? "After that" : "Up next"} p={c.next} planned={count(c.next, false)} />
        ) : now.isOngoing ? null : <p className="text-sm text-muted">Nothing is scheduled after this phase.</p>}
      </div>
    </>
  );
}

export function PlanCard({ data, staff, clientId, clientName }: {
  data: PortalHomeEngagement;
  staff: boolean;
  /** The resolved active client (never the raw ?client= param). */
  clientId: string;
  clientName: string;
}) {
  if (data.state === "unavailable") {
    return (
      <SoftNote
        title="Your plan isn't available right now"
        body="The rest of this page is unaffected."
        detail={staff ? <p>Engagement query failed (code {data.code ?? "exception"}). Details are in the server logs.</p> : undefined}
      />
    );
  }

  if (data.state === "none") {
    const completed = data.completedCount > 0;
    const lines = staff
      ? [
          data.schemaMissing ? "engagements table missing (0029)." : null,
          data.hiddenDraftCount > 0 ? `${plural(data.hiddenDraftCount, "draft engagement", "draft engagements")} hidden from client users.` : null,
        ].filter((l): l is string => l !== null)
      : [];
    return (
      <SoftNote
        title={completed ? "No active engagement" : "No active engagement yet"}
        body={
          staff
            ? `No open engagement for ${clientName}. They're created from a won deal.`
            : completed
              ? "Your previous engagement is complete. Anything new we start together will show here."
              : "When your engagement is set up, its timeline and what's happening now will show here."
        }
        detail={lines.length > 0 ? lines.map((l) => <p key={l}>{l}</p>) : undefined}
        action={staff ? { href: "/portal/crm/deals", label: "Open Deals" } : null}
      />
    );
  }

  const e = data.engagement;
  const raw = staff ? e.staff : null;
  const notes: ReactNode[] = [];
  if (raw?.internalName) notes.push(<>Internal name (deal title): &ldquo;{raw.internalName}&rdquo;. Client users see the name above.</>);
  if (raw?.rawStatus) notes.push(<>Raw status &ldquo;{raw.rawStatus}&rdquo; isn&apos;t mapped. Client users see &ldquo;Open&rdquo;.</>);
  if (raw?.rawType) notes.push(<>Type &ldquo;{raw.rawType}&rdquo; isn&apos;t client-facing, so it&apos;s hidden.</>);
  if (staff && data.hiddenDraftCount > 0) notes.push(<>{plural(data.hiddenDraftCount, "draft engagement", "draft engagements")} hidden from client users.</>);
  if (staff && data.failed.length > 0) notes.push(<>Some of this didn&apos;t load ({data.failed.join(", ")}). See server logs.</>);

  return (
    <section id="plan" aria-labelledby="home-plan" className="scroll-mt-20 rounded-2xl border border-line bg-white p-5 ring-soft sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 id="home-plan" className="text-lg font-semibold text-ink">{e.name}</h2>
            <Pill tone={e.tone}>{e.statusLabel}</Pill>
          </div>
          <p className="mt-0.5 text-sm text-muted">
            {[e.typeLabel, e.timeline?.replace(" · ", ", "), e.termDay ? `Day ${e.termDay.day} of ${e.termDay.of}` : null].filter(Boolean).join(". ")}
          </p>
          {data.otherOpenCount > 0 ? <p className="mt-1 text-xs text-caption">{plural(data.otherOpenCount, "other open engagement", "other open engagements")} on file</p> : null}
        </div>
        {e.rung ? <Rungs rung={e.rung} /> : <p className="text-sm text-caption">Rung unset</p>}
      </div>
      <div className="mt-5"><Phases c={data.cadence} staff={staff} /></div>
      {staff ? (
        <details className="mt-5 border-t border-line pt-3">
          <summary className="cursor-pointer text-sm font-semibold text-brand-700">Staff: change the rung{notes.length ? `, ${plural(notes.length, "note", "notes")}` : ""}</summary>
          {notes.map((n, i) => <StaffNote key={i}>{n}</StaffNote>)}
          {data.rungColumnMissing ? (
            <StaffNote>The offer_rung column is missing (0030), so the rung can&apos;t be set here.</StaffNote>
          ) : (
            <RungEditor
              // Switching client keeps this mounted. The key resets it for each one.
              key={`${clientId}:${e.id}`}
              engagementId={e.id}
              clientId={clientId}
              rung={e.rung}
              phaseCount={data.cadence.phaseCount}
              phasesFailed={data.cadence.phasesFailed}
              nameFollowsRung={Boolean(raw?.fromDeal)}
            />
          )}
        </details>
      ) : null}
    </section>
  );
}
