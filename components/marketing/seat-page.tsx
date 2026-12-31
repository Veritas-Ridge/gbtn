import Link from "next/link";
import type { ReactNode } from "react";
import {
  Container,
  Section,
  Button,
  Arrow,
  Check,
  Eyebrow,
  SectionHeading,
  Card,
} from "@/components/ui";
import { ProcessSteps, CtaBand } from "@/components/sections";
import { primaryCta, gutCheckCta } from "@/lib/site";
import { serviceSchema } from "@/lib/seo";

type Item = { title: string; body: string };

export type SeatPageContent = {
  /** Site-relative path, e.g. "/fractional-cfo". */
  path: string;
  /** The seat by name, e.g. "Fractional CFO". */
  seat: string;
  description: string;
  title: string;
  /** What the seat is, in two or three plain sentences. */
  answer: string;
  intro: string;
  work: { title: string; intro: string; items: readonly Item[] };
  roles: { title: string; intro: string; items: readonly (Item & { ours?: boolean })[] };
  example: { title: string; body: ReactNode; rows: readonly { label: string; value: string }[]; result: { label: string; value: string } };
  fit: { title: string; yes: readonly string[]; no: readonly string[] };
  why: { title: string; body: readonly string[] };
  faqs: readonly { q: string; a: string }[];
  links: readonly { label: string; href: string }[];
};

/**
 * One page per seat, laid out the same way. The hero is plain CSS on purpose:
 * people land here from search, so it opens without waiting for the 3D blocks.
 */
export function SeatPage({ c }: { c: SeatPageContent }) {
  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(
            serviceSchema({
              name: `${c.seat} for service businesses`,
              serviceType: c.seat,
              description: c.description,
              path: c.path,
              audience: "Founder-led service businesses doing $5M to $50M in revenue",
            })
          ).replace(/</g, "\\u003c"),
        }}
      />

      {/* ── Hero with the short answer ── */}
      <section className="relative overflow-hidden bg-ink">
        <div className="absolute inset-0 grid-texture opacity-50" />
        <div className="glow absolute inset-x-0 -top-24 h-80" />
        <Container className="relative py-16 sm:py-24">
          <div className="max-w-4xl">
            <Eyebrow dark>{c.seat} services, nationwide</Eyebrow>
            <h1 className="mt-4 text-balance text-[2.6rem] font-semibold leading-[1.02] tracking-[-0.025em] text-cream sm:text-6xl">
              {c.title}
            </h1>
            <p className="mt-7 max-w-2xl text-lg leading-relaxed text-white/85 sm:text-xl">
              <span className="font-semibold text-white">The short answer:</span> {c.answer}
            </p>
            <p className="mt-4 max-w-2xl text-lg leading-relaxed text-white/75">{c.intro}</p>
            <div className="mt-9 flex flex-col gap-3 sm:flex-row">
              <Button href={primaryCta.href} variant="onDark">
                {primaryCta.label} <Arrow />
              </Button>
              <Button href={gutCheckCta.href} variant="light">
                {gutCheckCta.label}
              </Button>
            </div>
          </div>
        </Container>
      </section>

      {/* ── The work ── */}
      <Section>
        <Container>
          <SectionHeading eyebrow="What you get" title={c.work.title} intro={c.work.intro} />
          <div className="mt-12 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {c.work.items.map((i) => (
              <Card key={i.title}>
                <h3 className="text-lg font-semibold text-ink">{i.title}</h3>
                <p className="mt-2 text-base leading-relaxed text-muted">{i.body}</p>
              </Card>
            ))}
          </div>
        </Container>
      </Section>

      {/* ── Who does what ── */}
      <Section className="bg-paper-soft">
        <Container>
          <SectionHeading eyebrow="Who does what" title={c.roles.title} intro={c.roles.intro} />
          <ul className="mt-12 grid gap-5 lg:grid-cols-3">
            {c.roles.items.map((r) => (
              <li
                key={r.title}
                className={`rounded-lg border p-7 ${r.ours ? "border-navy bg-navy text-cream" : "border-line bg-white"}`}
              >
                <h3 className={`text-2xl font-semibold ${r.ours ? "text-cream" : "text-navy"}`}>{r.title}</h3>
                <p className={`mt-3 text-base leading-relaxed ${r.ours ? "text-cream/85" : "text-muted"}`}>{r.body}</p>
              </li>
            ))}
          </ul>
        </Container>
      </Section>

      {/* ── Worked example ── */}
      <Section>
        <Container>
          <div className="grid gap-12 lg:grid-cols-[1fr_1.1fr] lg:items-center lg:gap-16">
            <div>
              <SectionHeading eyebrow="A real question" title={c.example.title} />
              <p className="mt-5 text-lg leading-relaxed text-muted">{c.example.body}</p>
            </div>
            <div className="rounded-lg border border-line bg-white p-5 ring-card sm:p-8">
              <p className="mb-4 text-base text-muted">Example numbers, for illustration only.</p>
              <dl>
                {c.example.rows.map((r) => (
                  <div key={r.label} className="flex items-baseline justify-between gap-6 border-b border-line py-3">
                    <dt className="text-base text-muted">{r.label}</dt>
                    <dd className="text-base tabular-nums text-ink">{r.value}</dd>
                  </div>
                ))}
                <div className="flex items-baseline justify-between gap-6 pt-5">
                  <dt className="text-lg font-semibold text-ink">{c.example.result.label}</dt>
                  <dd className="font-label text-3xl font-semibold tabular-nums text-navy">{c.example.result.value}</dd>
                </div>
              </dl>
            </div>
          </div>
        </Container>
      </Section>

      {/* ── Fit ── */}
      <Section className="bg-paper-soft">
        <Container>
          <SectionHeading eyebrow="Is it time?" title={c.fit.title} />
          <div className="mt-12 grid gap-10 lg:grid-cols-[1.4fr_1fr] lg:gap-16">
            <div>
              <h3 className="text-xl font-semibold text-navy">Probably yes, if</h3>
              <ul className="mt-5 space-y-4">
                {c.fit.yes.map((t) => (
                  <li key={t} className="flex items-start gap-3 text-lg leading-snug text-paper-ink/85">
                    <Check className="mt-0.5 text-brand-500" />
                    <span>{t}</span>
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <h3 className="text-xl font-semibold text-navy">Not yet, if</h3>
              <ul className="mt-5 space-y-4 border-l-2 border-stone pl-5">
                {c.fit.no.map((t) => (
                  <li key={t} className="text-lg leading-snug text-muted">{t}</li>
                ))}
              </ul>
            </div>
          </div>
        </Container>
      </Section>

      {/* ── Process ── */}
      <Section>
        <Container>
          <SectionHeading eyebrow="How it works" title="Know where you stand in 2 to 4 weeks." align="center" />
          <div className="mt-14">
            <ProcessSteps />
          </div>
        </Container>
      </Section>

      {/* ── Founder ── */}
      <Section className="bg-paper-soft">
        <Container>
          <div className="mx-auto max-w-3xl">
            <SectionHeading eyebrow="Why us" title={c.why.title} />
            <div className="mt-6 space-y-5 text-lg leading-relaxed text-muted">
              {c.why.body.map((p) => (
                <p key={p}>{p}</p>
              ))}
            </div>
            <Link
              href="/about"
              className="mt-6 inline-flex items-center gap-2 text-base font-semibold text-brand-700 hover:text-brand-600"
            >
              See the full track record <Arrow />
            </Link>
          </div>
        </Container>
      </Section>

      {/* ── FAQ ── */}
      <Section>
        <Container>
          <div className="mx-auto max-w-3xl">
            <SectionHeading eyebrow="Questions" title={`Hiring a ${c.seat.toLowerCase().replace("cfo", "CFO").replace("coo", "COO")}, answered.`} />
            <dl className="mt-10 divide-y divide-line border-y border-line">
              {c.faqs.map((f) => (
                <div key={f.q} className="py-6">
                  <dt className="text-lg font-semibold text-ink">{f.q}</dt>
                  <dd className="mt-2 text-base leading-relaxed text-muted">{f.a}</dd>
                </div>
              ))}
            </dl>
            <ul className="mt-8 space-y-3">
              {c.links.map((l) => (
                <li key={l.href}>
                  <Link
                    href={l.href}
                    className="inline-flex items-center gap-2 text-base font-semibold text-brand-700 hover:text-brand-600"
                  >
                    {l.label} <Arrow />
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        </Container>
      </Section>

      <CtaBand />
    </>
  );
}
