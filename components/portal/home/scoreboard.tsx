import Link from "next/link";
import type { ReactNode } from "react";
import { BENCHMARKS, type Finding } from "@/lib/financials/analysis";
import type { Scoreboard, Tile, Tone } from "@/lib/financials/scoreboard";
import type { Cadence } from "@/lib/engagements/portal-model";

// The portal home scoreboard: one number against target, four supporting
// numbers, then what to fix, what we need from the client, and what they're
// getting from us. Server components only. The page gates every financial
// prop before it reaches here.

const CARD = "rounded-2xl border border-line bg-white p-5 ring-soft sm:p-6";
const LINK = "inline-flex min-h-8 items-center text-sm font-semibold text-steel hover:underline";
const ROW = "flex min-h-12 flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t border-line py-2.5";

const PILL: Record<Tone, string> = {
  good: "bg-profit-tint text-profit",
  watch: "bg-watch-tint text-watch",
  bad: "bg-loss-tint text-loss",
  plain: "bg-paper-tint text-muted",
};
/** Text on navy: loss-bright is for shapes only, so a loss reads in rose. */
const ON_NAVY: Record<Tone, string> = {
  good: "text-profit-bright",
  watch: "text-watch-bright",
  bad: "text-rose-bright",
  plain: "text-white",
};
const BAR: Record<Tone, string> = {
  good: "bg-profit-bright",
  watch: "bg-watch-bright",
  bad: "bg-loss-bright",
  plain: "bg-steel-bright",
};
const FOCUS_TEXT: Record<Finding["severity"], string> = { critical: "text-loss", warn: "text-watch", good: "text-profit" };
const LEGEND: { tone: Tone; label: string }[] = [
  { tone: "good", label: "On target" },
  { tone: "watch", label: "Below target" },
  { tone: "bad", label: `Under ${BENCHMARKS.ebitdaMargin.critical}%` },
];

function Chip({ tone, children }: { tone: Tone; children: ReactNode }) {
  return (
    <span className={`inline-flex whitespace-nowrap rounded-full px-2.5 py-0.5 text-[13px] font-semibold ${PILL[tone]}`}>
      {children}
    </span>
  );
}

function MarginChart({ chart }: { chart: NonNullable<Scoreboard["chart"]> }) {
  const last = chart.bars.length - 1;
  const used = new Set(chart.bars.filter((b) => b.value !== null).map((b) => b.tone));
  return (
    <figure className="min-w-0">
      <figcaption className="sr-only">
        {chart.summary}
        <ul>
          {chart.bars.map((b) => (
            <li key={b.label}>
              {b.label}: {b.value === null ? "no revenue" : `${b.value.toFixed(1)}%`}
            </li>
          ))}
        </ul>
      </figcaption>
      <div aria-hidden="true">
        <div className="relative flex h-44 gap-1 sm:h-56 sm:gap-2">
          {chart.bars.map((b, i) => {
            const below = b.value !== null && b.value < 0;
            const printed = b.value !== null && (i === 0 || i === last || b.clipped);
            return (
              <div
                key={b.label}
                className="relative min-w-0 flex-1"
                title={`${b.label}: ${b.value === null ? "no revenue" : `${b.value.toFixed(1)}%`}`}
              >
                <div
                  className={`absolute inset-x-0 ${below ? "rounded-b" : "rounded-t"} ${BAR[b.tone]}`}
                  style={{ bottom: `${b.bottom}%`, height: `${b.height}%`, minHeight: b.value === null ? 0 : 2 }}
                />
                {printed && b.value !== null ? (
                  <span
                    className={`absolute z-10 whitespace-nowrap text-[13px] font-semibold leading-none text-white ${
                      i === 0 ? "left-0" : i === last ? "right-0" : "left-1/2 -translate-x-1/2"
                    } ${below ? "translate-y-full pt-1.5" : "pb-1.5"}`}
                    style={{ bottom: `${below ? b.bottom : b.bottom + b.height}%` }}
                  >
                    {/* Navy behind the number keeps the target line from striking through it. */}
                    <span className="bg-navy px-0.5">{b.value.toFixed(Math.abs(b.value) >= 100 ? 0 : 1)}%</span>
                  </span>
                ) : null}
              </div>
            );
          })}
          {chart.zeroAt > 0 ? (
            <div className="absolute inset-x-0 border-t border-brand-300" style={{ bottom: `${chart.zeroAt}%` }} />
          ) : null}
          <div className="absolute inset-x-0 border-t-2 border-dashed border-white" style={{ bottom: `${chart.targetAt}%` }} />
        </div>
        <div className="mt-2 flex gap-1 sm:gap-2">
          {chart.bars.map((b) => (
            <span key={b.label} className="min-w-0 flex-1 text-center text-[11px] text-brand-100 sm:text-[13px]">
              {b.short}
            </span>
          ))}
        </div>
        <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1.5 text-sm text-brand-100">
          <span className="inline-flex items-center gap-2">
            <span className="w-5 border-t-2 border-dashed border-white" />
            {BENCHMARKS.ebitdaMargin.target}% target
          </span>
          {LEGEND.filter((l) => used.has(l.tone)).map((l) => (
            <span key={l.tone} className="inline-flex items-center gap-2">
              <span className={`h-3 w-3 rounded-sm ${BAR[l.tone]}`} />
              {l.label}
            </span>
          ))}
        </div>
      </div>
    </figure>
  );
}

export function MarginHero({ board, driversHref }: { board: Scoreboard; driversHref: string }) {
  const { margin, chart } = board;
  const words = margin.tone === "plain";
  return (
    <section
      aria-labelledby="home-margin"
      className={`grid items-center gap-8 rounded-3xl bg-navy p-6 sm:p-9 ${chart ? "lg:grid-cols-[2fr_3fr] lg:gap-12" : ""}`}
    >
      <div className="min-w-0">
        <h2 id="home-margin" className="text-lg font-semibold text-white">
          EBITDA margin
        </h2>
        <p
          className={`mt-2 font-bold tracking-tight text-white ${
            words ? "text-4xl" : "text-7xl leading-none sm:text-8xl sm:leading-none"
          }`}
        >
          {margin.value}
        </p>
        <p className={`mt-3 text-[17px] font-semibold ${ON_NAVY[margin.tone]}`}>{margin.headline}</p>
        <p className="mt-1.5 max-w-md text-base text-brand-100">{margin.detail}</p>
        <Link
          href={driversHref}
          className="mt-5 inline-flex min-h-11 items-center rounded-lg bg-profit px-5 text-base font-semibold text-white transition-colors hover:bg-profit-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
        >
          See what&apos;s driving it
        </Link>
      </div>
      {chart ? <MarginChart chart={chart} /> : null}
    </section>
  );
}

export function ScoreTiles({ tiles }: { tiles: Tile[] }) {
  return (
    <ul className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
      {tiles.map((t) => (
        <li key={t.label} className="flex min-w-0 flex-col items-start gap-1.5 rounded-2xl border border-line bg-white p-4 ring-soft sm:p-5">
          <p className="text-[15px] text-muted">{t.label}</p>
          <p className={`font-bold tracking-tight text-ink ${t.value.length > 9 ? "text-lg" : "text-[26px] leading-tight sm:text-[32px]"}`}>
            {t.value}
          </p>
          {t.note ? <Chip tone={t.tone}>{t.note}</Chip> : null}
          {t.sub ? <p className="text-sm text-caption">{t.sub}</p> : null}
        </li>
      ))}
    </ul>
  );
}

function ListCard({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className={CARD}>
      <h2 id={id} className="pb-3 text-xl font-bold text-ink">
        {title}
      </h2>
      {children}
    </section>
  );
}

const Quiet = ({ children }: { children: ReactNode }) => (
  <p className="border-t border-line py-3.5 text-[15px] text-muted">{children}</p>
);

export function FixFirstCard({
  findings,
  measurable,
  href,
}: {
  findings: Finding[];
  /** False when the latest month has no margin to judge, so an empty list is not good news. */
  measurable: boolean;
  href: string;
}) {
  return (
    <ListCard id="home-fix" title="Fix first">
      {findings.length === 0 ? (
        <Quiet>
          {measurable
            ? "Nothing is flagged against our targets. The numbers look healthy."
            : "There isn't enough in the latest month to flag anything yet."}
        </Quiet>
      ) : (
        <ul>
          {findings.map((f, i) => (
            <li key={f.id} className="border-t border-line py-3.5">
              <p className="text-[17px] font-bold text-ink">{f.title}</p>
              <p className={`mt-1 text-[15px] font-semibold ${FOCUS_TEXT[f.severity]}`}>
                {f.current}. Target: {f.target}
              </p>
              {i === 0 ? <p className="mt-1 text-[15px] text-muted">{f.body}</p> : null}
            </li>
          ))}
        </ul>
      )}
      <Link href={href} className={LINK}>
        See all focus areas
      </Link>
    </ListCard>
  );
}

export function WaitingCard({
  cadence,
  failed,
  isStaff,
  showItems,
  listHref,
  documentsHref,
}: {
  cadence: Cadence;
  failed: boolean;
  isStaff: boolean;
  /** Item names can mention accounts and records, so they follow the financials capability. */
  showItems: boolean;
  listHref: string;
  documentsHref: string | null;
}) {
  const o = cadence.onboarding;
  const open = o?.openClient ?? 0;
  const who = isStaff ? "Waiting on client" : "Waiting on you";
  return (
    <ListCard id="home-waiting" title={open > 0 ? `${who}: ${open}` : who}>
      {failed ? (
        <Quiet>This list isn&apos;t available right now.</Quiet>
      ) : !o || open === 0 ? (
        <Quiet>{isStaff ? "The client has nothing outstanding." : "Nothing right now. You're all caught up."}</Quiet>
      ) : !showItems ? (
        <Quiet>Your finance lead can see the full request list.</Quiet>
      ) : (
        <>
          <ul>
            {o.top.map((t) => (
              <li key={t.id} className={ROW}>
                <span className="min-w-0 text-base text-paper-ink">{t.item}</span>
                {t.category ? <span className="text-sm text-caption">{t.category}</span> : null}
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap gap-x-5 border-t border-line pt-2">
            <Link href={listHref} className={LINK}>
              {isStaff ? "See the full list" : o.more > 0 ? `See all ${open} and mark them done` : "Mark items done"}
            </Link>
            {documentsHref ? (
              <Link href={documentsHref} className={LINK}>
                Send files
              </Link>
            ) : null}
          </div>
        </>
      )}
    </ListCard>
  );
}

export function ComingCard({ cadence, isStaff }: { cadence: Cadence; isStaff: boolean }) {
  const { deliverables, current } = cadence;
  const setup = cadence.onboarding?.openGbtn ?? 0;
  return (
    <ListCard id="home-coming" title={isStaff ? "Due from GBTN" : "Coming from GBTN"}>
      {deliverables === null || cadence.phasesFailed ? (
        <Quiet>This list isn&apos;t available right now.</Quiet>
      ) : deliverables.length === 0 ? (
        <Quiet>
          {cadence.allPhasesComplete
            ? "Every phase is complete."
            : current && current.deliverableTotal > 0
              ? "Everything in this phase has been delivered."
              : "Nothing is scheduled yet."}
        </Quiet>
      ) : (
        <ul>
          {deliverables.map((d) => (
            <li key={d.id} className={ROW}>
              <span className="min-w-0 text-base text-paper-ink">{d.name}</span>
              {d.dueLabel ? <Chip tone={d.overdue ? "bad" : "plain"}>{d.dueLabel}</Chip> : null}
            </li>
          ))}
        </ul>
      )}
      {cadence.moreDeliverables > 0 || setup > 0 ? (
        <p className="border-t border-line py-2.5 text-sm text-caption">
          {[
            cadence.moreDeliverables > 0 ? `${cadence.moreDeliverables} more open` : null,
            setup > 0 ? `${setup} setup ${setup === 1 ? "item" : "items"} with GBTN` : null,
          ]
            .filter(Boolean)
            .join(", ")}
        </p>
      ) : null}
      <a href="#plan" className={LINK}>
        See the plan
      </a>
    </ListCard>
  );
}
