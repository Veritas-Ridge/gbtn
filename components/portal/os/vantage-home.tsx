import Link from "next/link";
import { Levers } from "@/components/portal/os/levers";
import { n0, usd } from "@/lib/gut-check-report/model";
import {
  balanceOf, leverSet, lastFull, monthName, pillarCards, share, usual, workingDays,
  type Flow, type FlowMonth, type PillarCard,
} from "@/lib/vantage/flow";

/** The Sightline Seal, Vantage's own mark. For navy only. */
function Seal() {
  return (
    <svg viewBox="0 0 260 260" className="h-12 w-12 flex-none" aria-hidden="true">
      <circle cx="130" cy="130" r="120" fill="none" stroke="#F6F2EA" strokeWidth="2" opacity="0.45" />
      <circle cx="130" cy="130" r="114" fill="none" stroke="#9E2335" strokeWidth="6" />
      <path d="M96 162 L130 122 L164 162" fill="none" stroke="#F6F2EA" strokeWidth="9" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M130 70 L137 85 L152 92 L137 99 L130 114 L123 99 L108 92 L123 85 Z" fill="#B31942" />
    </svg>
  );
}

const EYEBROW = "font-label text-2xs font-medium uppercase tracking-[0.16em]";

function Box({ label, value, usually, strong }: { label: string; value: number | null; usually: number | null; strong?: boolean }) {
  return (
    <li className={`min-w-0 flex-1 rounded-2xl border px-3 py-4 text-center ${strong ? "border-steel-bright bg-white/10" : "border-white/15 bg-white/5"}`}>
      <p className="font-label text-4xl font-semibold leading-none">{value == null ? <span className="text-white/60">?</span> : n0(value)}</p>
      <p className={`mt-2.5 text-white/85 ${EYEBROW}`}>{label}</p>
      <p className="mt-1.5 text-xs text-white/70">{value == null ? "Not counted yet" : usually == null ? "\u00a0" : `Usually ${n0(usually)} a month`}</p>
    </li>
  );
}

function Arrow({ rate, word }: { rate?: number | null; word?: string }) {
  return (
    <li className="flex shrink-0 items-center justify-center gap-2 self-center text-center lg:min-w-16 lg:flex-col lg:gap-0">
      <svg viewBox="0 0 24 24" className="h-5 w-5 rotate-90 text-white/50 lg:rotate-0" fill="none" aria-hidden="true">
        <path d="M4 12h15m-6-6 6 6-6 6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      {rate != null ? (
        <p className="text-xs text-white/75"><span className="font-label text-lg font-semibold text-white lg:block">{share(rate)}</span> {word}</p>
      ) : null}
    </li>
  );
}

function Pillar({ p, n }: { p: PillarCard; n: number }) {
  return (
    <li className="rounded-2xl border border-white/10 bg-white/5 p-5">
      <p className={`text-steel-bright ${EYEBROW}`}>Pillar {n}</p>
      <h2 className="font-label text-lg font-semibold uppercase tracking-wide">{p.name}</h2>
      {p.value == null ? (
        <p className="mt-3 text-sm text-white/75">{p.label}</p>
      ) : (
        <p className="mt-3 flex items-baseline gap-2">
          <span className="font-label text-4xl font-semibold leading-none">{p.value}</span>
          <span className="text-sm text-white/75">{p.label}</span>
        </p>
      )}
      {p.lines.length ? (
        <dl className="mt-4 space-y-2 border-t border-dashed border-white/20 pt-3 text-sm">
          {p.lines.map((l) => (
            <div key={l.label} className="flex items-baseline justify-between gap-3">
              <dt className="text-white/75">{l.label}</dt>
              <dd className="shrink-0 font-semibold tabular-nums">{l.value}</dd>
            </div>
          ))}
        </dl>
      ) : null}
    </li>
  );
}

function balanceLine(m: FlowMonth, days: number): string | null {
  // With nothing marked finished there's no pace to compare, only a system nobody closes jobs in.
  if (!m.sold || !m.done || !days) return null;
  const jobs = (v: number) => `${n0(v)} job${v === 1 ? "" : "s"}`;
  const b = balanceOf(m.sold / days, m.done / days);
  if (b.state === "even") return `Crews finished about what got sold: ${jobs(m.done)} finished, ${jobs(m.sold)} sold.`;
  return b.state === "behind"
    ? `${jobs(m.sold)} sold and ${jobs(m.done)} finished. The backlog grew by ${jobs(m.sold - m.done)}.`
    : `${jobs(m.done)} finished and ${jobs(m.sold)} sold. Crews worked the backlog down by ${jobs(m.done - m.sold)}.`;
}

/**
 * The client's Vantage board: the month's sales, the flow from lead to finished
 * job, the four pillars, then the levers. The layout follows Razzle's Pillars.
 */
export function VantageHome({
  clientName, flow, month, today, monthHref, period, next, links, connectHref,
}: {
  clientName: string;
  flow: Flow;
  month: FlowMonth;
  /** Arizona's date, "2026-12-30". */
  today: string;
  monthHref: string;
  /** Set for a Gut Check's twelve months, which has no month to pick. */
  period?: string;
  next: { title: string; body: string; href: string; action: string } | null;
  links: { href: string; name: string; body: string }[];
  /** Where to connect a system, for people who can. */
  connectHref: string | null;
}) {
  const thisMonth = today.slice(0, 7);
  const running = month.ym === thisMonth;
  const days = period ? 0 : workingDays(month.ym, today);
  const title = period ?? monthName(month.ym);
  const cards = pillarCards(month, flow.words);
  const balance = balanceLine(month, days);
  const levers = leverSet(period ? null : lastFull(flow.months, thisMonth));
  const hero = month.sales ?? month.revenue;
  const per = (d: number | null, what: string) => (month.marketing && d ? [`${usd(month.marketing / d)} ${what}`] : []);
  const spendParts = [
    ...per(month.leads, "a lead"),
    ...per(month.booked, `a ${flow.words.one}`),
    ...(month.marketing && hero ? [`${share(month.marketing / hero)} of ${month.sales != null ? "sales" : "revenue"}`] : []),
  ];

  return (
    <div className="space-y-6">
      {!period && flow.months.length > 1 ? (
        <nav aria-label="Month" className="flex flex-wrap gap-2">
          {flow.months.slice(0, 6).map((m) => (
            <Link
              key={m.ym}
              href={`${monthHref}&month=${m.ym}`}
              scroll={false}
              aria-current={m.ym === month.ym ? "page" : undefined}
              className={`btn btn-sm ${m.ym === month.ym ? "btn-primary" : "btn-secondary"}`}
            >
              {m.ym === thisMonth ? "This month so far" : monthName(m.ym)}
            </Link>
          ))}
        </nav>
      ) : null}

      <section aria-label="Vantage board" className="relative overflow-hidden rounded-3xl bg-navy text-white ring-card">
        <div className="grid-texture absolute inset-0" aria-hidden />
        <div className="relative space-y-8 p-5 sm:p-8 lg:p-10">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3.5">
              <Seal />
              <div>
                <h1 className="font-label text-2xl font-medium uppercase leading-none tracking-[0.12em]">Vantage</h1>
                <p className="mt-1.5 text-sm text-steel-bright">{clientName}</p>
              </div>
            </div>
            <p className={`text-steel-bright ${EYEBROW}`}>{title}{days ? ` · ${days} working days${running ? " so far" : ""}` : ""}</p>
          </div>

          <div className="flex flex-col gap-7 lg:flex-row lg:items-end lg:justify-between">
            <div className="min-w-0">
              {hero == null ? (
                <p className="max-w-2xl text-xl leading-relaxed sm:text-2xl sm:leading-relaxed">
                  Every sale passes through four pillars. Vantage counts what happens in each one, once your systems are connected.
                </p>
              ) : (
                <>
                  <p className="font-label text-5xl font-semibold leading-none sm:text-7xl">{usd(hero)}</p>
                  <p className={`mt-3.5 text-white/90 ${EYEBROW}`}>{month.sales != null ? "Sold" : "Revenue in the books"}{running ? " so far" : ""}</p>
                </>
              )}
            </div>
            {month.marketing ? (
              <div className="min-w-0 lg:text-right">
                <p className="font-label text-3xl font-semibold leading-none sm:text-4xl">{usd(month.marketing)}</p>
                <p className={`mt-3 text-white/90 ${EYEBROW}`}>Marketing spend{running ? " so far" : ""}</p>
                {spendParts.length ? <p className="mt-1.5 text-sm text-white/75">{spendParts.join(" · ")}</p> : null}
              </div>
            ) : null}
          </div>

          {flow.counted ? (
            <div>
              <p className={`mb-3 text-white/75 ${EYEBROW}`}>The flow</p>
              <ol className="flex flex-col gap-2 lg:flex-row">
                <Box label="Leads" value={month.leads} usually={usual(flow.months, month, "leads")} />
                <Arrow rate={month.bookRate} word={flow.words.rate} />
                <Box label={flow.words.booked} value={month.booked} usually={usual(flow.months, month, "booked")} />
                <Arrow rate={month.closeRate} word="closed" />
                <Box label="Jobs sold" value={month.sold} usually={usual(flow.months, month, "sold")} strong />
                <Arrow />
                <Box label="Jobs finished" value={month.done} usually={usual(flow.months, month, "done")} />
              </ol>
            </div>
          ) : null}

          <ol className="grid gap-3 md:grid-cols-2">
            {cards.map((p, i) => <Pillar key={p.key} p={p} n={i + 1} />)}
          </ol>

          {balance ? (
            <p className="rounded-2xl border border-white/10 bg-white/5 p-4 text-sm">
              <span className={`mr-2 text-steel-bright ${EYEBROW}`}>Sold and finished</span> {balance}
            </p>
          ) : null}

          {connectHref && cards.some((c) => c.value == null) ? (
            <p className="text-sm text-white/80">
              Some of this isn&apos;t counted yet.{" "}
              <Link href={connectHref} className="font-semibold text-white underline underline-offset-4">Connect the system that counts it</Link>
            </p>
          ) : null}
        </div>
      </section>

      {levers ? <Levers key={levers.month} set={levers} words={flow.words} /> : null}

      {next ? (
        <section className="flex flex-col gap-4 rounded-2xl border border-line bg-white p-6 ring-soft sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-lg font-bold tracking-tight text-ink">{next.title}</h2>
            <p className="mt-1 max-w-2xl text-sm text-muted">{next.body}</p>
          </div>
          <Link href={next.href} className="btn btn-secondary flex-none">{next.action}</Link>
        </section>
      ) : null}

      {flow.notes.length ? (
        <details className="rounded-2xl border border-line bg-white p-5 ring-soft">
          <summary className="cursor-pointer text-sm font-semibold text-ink">How these are counted</summary>
          <ul className="mt-3 max-w-3xl list-disc space-y-1.5 pl-5 text-sm text-muted">
            {flow.notes.map((n) => <li key={n}>{n}</li>)}
          </ul>
        </details>
      ) : null}

      <nav aria-label="Vantage" className="grid gap-x-10 px-1 sm:grid-cols-3">
        {links.map((l) => (
          <Link key={l.href} href={l.href} className="group border-t border-stone py-4">
            <span className="font-semibold text-ink underline-offset-4 group-hover:underline">{l.name}</span>
            <span className="mt-0.5 block text-sm text-muted">{l.body}</span>
          </Link>
        ))}
      </nav>
    </div>
  );
}
