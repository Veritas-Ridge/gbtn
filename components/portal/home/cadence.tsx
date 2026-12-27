import type { ReactNode } from "react";
import type { Cadence, CadencePhase } from "@/lib/engagements/portal-model";
import { HomeSection, Pill, SoftNote } from "./section";

// Cadence: what is happening now and what comes next, read from the existing
// 0029 phases, and deliverables. The open work itself is
// listed in the scoreboard cards above. Read-only — there is no
// phase editor in Phase 2.

const CARD = "rounded-2xl border border-line bg-white p-6 ring-soft";
const EYEBROW = "text-xs font-semibold uppercase tracking-wide text-caption";
const COLS: Record<number, string> = { 1: "", 2: "lg:grid-cols-2" };

const EMPTY_TITLE = "Cadence will show here once phases are set";
const EMPTY_CLIENT_BODY =
  "GBTN maps each engagement into phases and deliverables, so you can see what's happening now and what comes next.";
const EMPTY_STAFF_BODY = "This engagement has no phases yet.";

function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

export function CadenceSection({
  cadence,
  showStaffDetail,
}: {
  cadence: Cadence;
  showStaffDetail: boolean;
}) {
  const { current } = cadence;
  // Staff see the Advantage OS module; clients keep the plain label.
  const eyebrow = showStaffDetail ? "Run · Cadence" : "Cadence · Now and next";
  const aside = current ? (
    <span className="text-xs text-caption">
      Phase {current.ordinal} of {cadence.phaseCount}
    </span>
  ) : null;

  // Nothing at all to show: one calm note, never a stack of empty cards.
  if (cadence.phaseCount === 0 && !cadence.phasesFailed && cadence.onboarding === null) {
    return (
      <HomeSection id="home-cadence" eyebrow={eyebrow}>
        <SoftNote title={EMPTY_TITLE} body={showStaffDetail ? EMPTY_STAFF_BODY : EMPTY_CLIENT_BODY} />
      </HomeSection>
    );
  }

  const cards: ReactNode[] = [<PhaseNowCard key="now" cadence={cadence} showStaffDetail={showStaffDetail} />];
  if (cadence.phaseCount > 0 && !cadence.allPhasesComplete && !cadence.phasesFailed && current) {
    cards.push(<PhaseNextCard key="next" cadence={cadence} current={current} />);
  }
  return (
    <HomeSection id="home-cadence" eyebrow={eyebrow} aside={aside}>
      <div className={`grid gap-4 ${COLS[cards.length] ?? ""}`}>{cards}</div>
    </HomeSection>
  );
}

function PhaseNowCard({ cadence, showStaffDetail }: { cadence: Cadence; showStaffDetail: boolean }) {
  if (cadence.phasesFailed) {
    return <SoftNote title="Phases aren't available right now" body="Your engagement and documents are unaffected." />;
  }
  if (cadence.phaseCount === 0) {
    return <SoftNote title={EMPTY_TITLE} body={showStaffDetail ? EMPTY_STAFF_BODY : EMPTY_CLIENT_BODY} />;
  }
  const c = cadence.current;
  if (cadence.allPhasesComplete || !c) {
    return (
      <div className={CARD}>
        <p className={EYEBROW}>Now</p>
        <h3 className="mt-2 text-base font-bold text-ink">All phases complete</h3>
        <p className="mt-0.5 text-xs text-muted">{plural(cadence.phaseCount, "phase", "phases")} delivered.</p>
      </div>
    );
  }

  return (
    <div className={CARD}>
      <div className="flex items-baseline justify-between gap-2">
        <p className={EYEBROW}>
          {cadence.currentLabel} · Phase {c.ordinal}
        </p>
        {c.statusLabel ? <Pill tone={c.statusTone}>{c.statusLabel}</Pill> : null}
      </div>
      <h3 className="mt-2 text-base font-bold text-ink">{c.name}</h3>
      {c.dateLabel ? <p className="mt-0.5 text-xs text-muted">{c.dateLabel}</p> : null}
      {c.purpose ? <p className="mt-3 line-clamp-3 text-sm text-muted">{c.purpose}</p> : null}

      {cadence.deliverables !== null && c.deliverableTotal > 0 ? (
        <p className="mt-4 text-sm text-muted">
          {c.deliverableDone} of {c.deliverableTotal} delivered
        </p>
      ) : null}
    </div>
  );
}

function PhaseNextCard({ cadence, current }: { cadence: Cadence; current: CadencePhase }) {
  const n = cadence.next;
  // On the sequence fallback the current card already says "Up next".
  const nextWord = cadence.currentLabel === "Up next" ? "After that" : "Up next";

  if (!n) {
    return (
      <div className={CARD}>
        <p className={EYEBROW}>{nextWord}</p>
        <p className="mt-2 text-sm text-muted">
          {current.isOngoing ? "This is the ongoing phase." : "Nothing scheduled after this phase."}
        </p>
      </div>
    );
  }

  return (
    <div className={CARD}>
      <p className={EYEBROW}>
        {nextWord} · Phase {n.ordinal}
      </p>
      <h3 className="mt-2 text-base font-bold text-ink">{n.name}</h3>
      {n.dateLabel ? <p className="mt-0.5 text-xs text-muted">{n.dateLabel}</p> : null}
      {n.purpose ? <p className="mt-3 line-clamp-3 text-sm text-muted">{n.purpose}</p> : null}
      {cadence.deliverables !== null && n.deliverableTotal > 0 ? (
        <p className="mt-4 text-xs text-caption">
          {plural(n.deliverableTotal, "deliverable", "deliverables")} planned
        </p>
      ) : null}
    </div>
  );
}
