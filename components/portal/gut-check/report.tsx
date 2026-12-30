import type { ReactNode } from "react";
import { about, n0, type GutCheckReport } from "@/lib/gut-check-report/model";

/**
 * The Gut Check report. Three short pages: what happens between the pillars,
 * what small steps are worth, and what to ask next. Used on the page, in GBTN's
 * live preview, and in the print view. No hooks, so it renders on either side.
 *
 * No status colors: the report has no targets, so no number here is good or bad.
 * Money that is plainly being lost says so in words.
 */

const label = "font-label text-2xs font-medium uppercase tracking-[0.14em]";

function Sheet({ title, who, first, children }: { title: string; who: string; first?: boolean; children: ReactNode }) {
  return (
    <section className={`overflow-hidden rounded-2xl border border-line bg-white ring-soft print:break-inside-avoid print:rounded-none print:border-0 print:shadow-none ${first ? "" : "print:break-before-page"}`}>
      <header className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 bg-navy px-5 py-3 text-cream sm:px-7">
        <span className="flex items-center gap-2.5">
          <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" aria-hidden="true">
            <path d="M4 16.5l4.5-5 3.5 3.5L20 7M15 7h5v5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          <span className={label}>Growth by the Numbers</span>
        </span>
        <span className="text-xs text-steel-bright">{who}</span>
      </header>
      <div className="px-5 py-6 sm:px-7 sm:py-7 print:py-5">
        <h2 className="text-xl font-bold tracking-tight text-ink sm:text-2xl">{title}</h2>
        {children}
      </div>
    </section>
  );
}

const Lead = ({ children }: { children: ReactNode }) => <p className="mt-2 max-w-4xl text-base leading-relaxed text-ink sm:text-lg">{children}</p>;

function Between({ value, text }: { value: string; text: string }) {
  return (
    <li className="flex items-center justify-center gap-2 py-2 text-steel lg:w-20 lg:flex-none lg:flex-col lg:gap-0 lg:py-0 print:w-20 print:flex-none print:flex-col print:gap-0 print:py-0">
      <span className="font-label text-xl font-medium tabular-nums">{value}</span>
      <span className="text-sm">{text}</span>
      <span aria-hidden className="lg:hidden print:hidden">↓</span>
      <span aria-hidden className="hidden lg:block print:block">→</span>
    </li>
  );
}

export function GutCheckReportView({ report: r, clientName }: { report: GutCheckReport; clientName: string }) {
  const who = `${clientName} · ${r.period}`;
  const most = Math.max(...r.levers.map((l) => l.moreProfit), 1);

  return (
    <div className="space-y-6 print:space-y-0">
      <Sheet title="What happens between your pillars" who={who} first>
        <Lead>{r.headline}</Lead>

        <ol className="mt-6 flex flex-col lg:flex-row lg:items-stretch print:flex-row print:items-stretch">
          {r.pillars.flatMap((p, i) => [
            <li key={p.key} className="min-w-0 flex-1 rounded-xl border border-line bg-paper-soft px-3 py-5 text-center print:py-3">
              <p className={`${label} text-steel`}>{i + 1} {p.name}</p>
              <p className="mt-2 font-label text-2xl font-medium tabular-nums text-ink xl:text-3xl">{p.value}</p>
              <p className="text-sm text-muted">{p.label}</p>
              <p className="mx-auto mt-4 w-full border-t border-line pt-3 font-label text-lg font-medium tabular-nums text-ink">{p.cost}</p>
              <p className="text-sm text-muted">{p.costLabel}</p>
            </li>,
            ...(r.between[i] ? [<Between key={`${p.key}-next`} value={r.between[i].value} text={r.between[i].label} />] : []),
          ])}
        </ol>

        <h3 className="mt-8 print:mt-5 text-base font-semibold text-ink">Did you know these numbers?</h3>
        <div className="mt-2 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className={`${label} text-caption`}>
                <th scope="col" className="py-2 pr-4 font-medium">The number</th>
                {r.asked ? <th scope="col" className="pl-3 py-2 text-right sm:px-4 font-medium">What you told us</th> : null}
                <th scope="col" className="pl-3 py-2 text-right sm:px-4 font-medium">What we found</th>
                <th scope="col" className="hidden py-2 pl-4 font-medium sm:table-cell print:table-cell">What it means</th>
              </tr>
            </thead>
            <tbody>
              {r.numbers.map((n) => (
                <tr key={n.label} className="border-t border-line">
                  <th scope="row" className="py-2.5 pr-4 font-semibold print:py-2 text-ink">{n.label}<span className="block font-normal text-muted sm:hidden print:hidden">{n.means}</span></th>
                  {r.asked ? <td className="pl-3 py-2.5 text-right sm:px-4 tabular-nums text-muted print:py-2">{n.told}</td> : null}
                  <td className="pl-3 py-2.5 text-right sm:px-4 text-base font-bold tabular-nums text-ink print:py-2">{n.found}</td>
                  <td className="hidden py-2.5 pl-4 text-muted sm:table-cell print:table-cell print:py-2">{n.means}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-3 text-xs text-caption">Cost to win a customer counts marketing only, not sales pay, and treats each job as one customer. What&apos;s left on each job is after the work and marketing, before overhead.</p>
      </Sheet>

      <Sheet title="What small improvements could look like" who={who}>
        <Lead>{r.together.summary}</Lead>
        <ul className="mt-6">
          {r.levers.map((l, i) => (
            <li key={l.key} className="grid gap-x-6 gap-y-2 border-t border-line py-4 md:grid-cols-[minmax(0,5fr)_minmax(0,4fr)_7rem] md:items-center print:grid-cols-[minmax(0,5fr)_minmax(0,4fr)_7rem] print:items-center">
              <div>
                <p className="font-semibold text-ink"><span className="mr-2 text-steel">{i + 1} {l.name}</span>{l.step}</p>
                <p className="text-sm text-muted">{l.change}{l.moreJobs >= 0.5 ? `, about ${n0(l.moreJobs)} more job${Math.round(l.moreJobs) === 1 ? "" : "s"}` : ""}</p>
              </div>
              <div className="h-3 rounded-full bg-paper-tint" aria-hidden>
                <div className="h-3 rounded-full bg-steel" style={{ width: `${Math.max(0, (l.moreProfit / most) * 100)}%` }} />
              </div>
              <p className="text-lg font-bold tabular-nums text-ink md:text-right print:text-right">{about(l.moreProfit)}</p>
            </li>
          ))}
        </ul>
        <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 rounded-xl bg-navy px-5 py-4 text-cream">
          <p><span className="font-semibold">All four together</span> <span className="text-sm text-steel-bright">{r.together.jobs}</span></p>
          <p className="font-label text-2xl font-medium tabular-nums">{about(r.together.moreProfit)}</p>
        </div>
        <p className="mt-3 text-xs text-caption">
          More gross profit a year. The four add up to more than each one alone, because better booking and closing work on every new lead. This assumes you have the
          people to do the extra jobs, and your average job and overhead stay the same. It shows the math, not a promise.
        </p>
      </Sheet>

      <Sheet title="Where do we go from here?" who={who}>
        <Lead>
          {r.asked && r.unknown > 0
            ? `There ${r.unknown === 1 ? "was 1 number" : `were ${r.unknown} numbers`} here you didn't know before today. The next question is what's behind ${r.unknown === 1 ? "it" : "them"}.`
            : "You can see the gaps. The next question is what's behind them."}
        </Lead>
        <ul className="mt-6">
          {r.questions.map((x, i) => (
            <li key={x.key} className="grid gap-x-6 gap-y-1 border-t border-line py-4 md:grid-cols-[7rem_minmax(0,1fr)_minmax(0,1fr)] print:grid-cols-[7rem_minmax(0,1fr)_minmax(0,1fr)]">
              <p className="font-semibold text-steel">{i + 1} {x.name}</p>
              <p className="text-sm text-muted">{x.see}</p>
              <p className="text-sm font-medium text-ink">{x.ask}</p>
            </li>
          ))}
        </ul>
        {r.start ? (
          <div className="mt-2 rounded-xl border border-line bg-paper-soft px-5 py-4">
            <p className={`${label} text-steel`}>Where we&apos;d start</p>
            <p className="mt-1 whitespace-pre-wrap text-ink">{r.start}</p>
          </div>
        ) : null}
        <p className="mt-4 text-xs text-caption">
          A high level review of the numbers and answers you gave us. It isn&apos;t tax, legal or investment advice, or a CPA audit.
        </p>
      </Sheet>
    </div>
  );
}
