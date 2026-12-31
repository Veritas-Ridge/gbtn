import Link from "next/link";
import { stats, process, seats, site, trackRecord, primaryCta, gutCheckCta, cfoPage, cooPage } from "@/lib/site";
import { Container, Button, Arrow, Check } from "./ui";
import { SeatVisual } from "./marketing/seat-visuals";

/** The seats that have a page of their own. */
const SEAT_PAGES: Record<string, { label: string; href: string }> = { cfo: cfoPage, coo: cooPage };

/** The founder's record: one number at full size, the rest in a ruled list. */
export function Proof() {
  const [lead, ...rest] = stats;
  return (
    <div>
      <p className="wipe font-label whitespace-nowrap text-[clamp(3rem,13.2vw,12rem)] font-semibold leading-[0.95] tracking-[-0.03em] text-navy">
        {lead.value}
      </p>
      <p className="mt-6 max-w-xl text-xl leading-relaxed text-muted sm:text-2xl">{lead.label}</p>
      <dl className="mt-10 grid grid-cols-2 gap-x-6 sm:mt-14 sm:gap-x-10 lg:grid-cols-5">
        {rest.map((s) => (
          <div key={s.label} className="flex flex-col-reverse justify-end border-t border-stone py-6">
            <dt className="mt-2 text-base leading-snug text-muted">{s.label}</dt>
            <dd className="font-label text-4xl font-semibold tracking-[-0.01em] text-navy">{s.value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

/** Where the playbook came from, as a ruled index rather than a logo wall. */
export function TrackRecordIndex() {
  return (
    <ol className="border-t border-stone">
      {trackRecord.map((t) => (
        <li
          key={t.company}
          className="rise grid gap-2 border-b border-stone py-7 md:grid-cols-[1.1fr_1.5fr_12rem] md:gap-10"
        >
          <div>
            <h3 className="text-2xl font-semibold tracking-[-0.01em] text-navy">{t.company}</h3>
            <p className="mt-1 text-base text-muted">{t.role}</p>
          </div>
          <p className="max-w-xl text-lg leading-relaxed text-paper-ink/85">{t.highlight}</p>
          <p className="text-base text-muted md:text-right">
            {t.backer}
            <br />
            {t.period.replace("-", " to ")}
          </p>
        </li>
      ))}
    </ol>
  );
}

/** The three things a client gets. On wide screens the panels stack like cards. */
export function SeatCards() {
  return (
    <div
      role="group"
      aria-label="What you get"
      tabIndex={0}
      className="-mx-5 flex snap-x snap-mandatory gap-4 overflow-x-auto px-5 pb-4 [scroll-padding-inline:1.25rem] sm:mx-0 sm:block sm:space-y-6 sm:overflow-visible sm:px-0 sm:pb-0 lg:space-y-10"
    >
      {seats.map((s, i) => (
        <div
          key={s.id}
          id={s.id}
          className="grid w-[86%] shrink-0 snap-start scroll-mt-28 grid-rows-[1fr_auto] overflow-hidden sm:w-auto sm:grid-rows-none rounded-lg border border-line bg-white shadow-[0_-18px_50px_-30px_rgba(11,28,52,0.45)] lg:sticky lg:min-h-[34rem] lg:grid-cols-2"
          style={{ top: `${6.5 + i * 1.25}rem` }}
        >
          <div className="flex flex-col p-6 sm:p-12">
            <p className="font-label text-lg font-medium text-steel">{s.label}</p>
            <h3 className="mt-3 text-balance text-3xl font-semibold leading-[1.08] tracking-[-0.02em] text-navy sm:text-[2.75rem]">
              {s.title}
            </h3>
            <p className="mt-5 max-w-md text-lg leading-relaxed text-muted">{s.body}</p>
            <ul className="mt-8 space-y-3 lg:mt-auto lg:pt-8">
              {s.points.map((p) => (
                <li key={p} className="flex items-start gap-3 text-lg leading-snug text-paper-ink/85">
                  <Check className="mt-0.5 text-brand-500" />
                  <span>{p}</span>
                </li>
              ))}
            </ul>
            {SEAT_PAGES[s.id] && (
              <Link
                href={SEAT_PAGES[s.id].href}
                className="mt-7 inline-flex items-center gap-2 text-base font-semibold text-brand-700 hover:text-brand-600"
              >
                What a {SEAT_PAGES[s.id].label.toLowerCase().replace(/c.o$/, (m) => m.toUpperCase())} does <Arrow />
              </Link>
            )}
          </div>
          <div className="flex flex-col justify-center bg-navy p-6 sm:p-12">
            <SeatVisual id={s.id} />
          </div>
        </div>
      ))}
    </div>
  );
}

export function ProcessSteps() {
  return (
    <ol className="grid gap-x-12 gap-y-10 md:grid-cols-3">
      {process.map((p) => (
        <li key={p.step} className="rise border-t-2 border-navy pt-6">
          <span className="font-label text-6xl font-semibold leading-none text-navy">
            {Number(p.step)}
          </span>
          <h3 className="mt-6 text-2xl font-semibold tracking-[-0.01em] text-navy">{p.title}</h3>
          <p className="mt-3 text-lg leading-relaxed text-muted">{p.body}</p>
        </li>
      ))}
    </ol>
  );
}

const SKYLINE = Array.from({ length: 28 }, (_, i) => 6 + Math.pow(1.098, i) * 6.2);

export function CtaBand() {
  return (
    <section className="bars relative overflow-hidden bg-stage">
      {/* The growth curve again, in plain CSS. */}
      <div aria-hidden="true" className="absolute inset-x-0 bottom-0 flex h-full items-end gap-1 sm:gap-2">
        {SKYLINE.map((h, i) => (
          <div
            key={i}
            className="bar flex-1 rounded-t-[2px] bg-gradient-to-t from-navy to-brand-700"
            style={{ height: `${h}%`, "--i": i } as React.CSSProperties}
          />
        ))}
      </div>
      <Container className="relative py-20 sm:py-44">
        <h2 className="max-w-4xl text-balance text-[2.6rem] font-semibold leading-[1.02] tracking-[-0.025em] text-cream sm:text-6xl lg:text-7xl">
          Your business has outgrown the way it runs. Let&apos;s fix that.
        </h2>
        <p className="mt-7 max-w-xl text-lg leading-relaxed text-cream/85 sm:text-xl">
          Book a 30 minute call. Tell us the number that keeps you up at night
          and we&apos;ll tell you straight whether we can move it. Rather start
          with data? Send in your numbers for a free Gut Check.
        </p>
        <div className="mt-9 flex flex-col gap-3 sm:flex-row">
          <Button href={primaryCta.href} variant="onDark">
            {primaryCta.label} <Arrow />
          </Button>
          <Button href={gutCheckCta.href} variant="light">
            {gutCheckCta.label}
          </Button>
        </div>
        <p className="mt-7 text-base text-cream/75">
          Or call us at{" "}
          <a
            href={site.founder.phoneHref}
            className="font-medium text-cream underline decoration-cream/40 underline-offset-4 hover:decoration-cream"
          >
            {site.founder.phone}
          </a>
        </p>
      </Container>
    </section>
  );
}
