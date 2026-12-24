import {
  Container,
  Section,
  Button,
  Arrow,
  Eyebrow,
  SectionHeading,
} from "@/components/ui";
import { CtaBand } from "@/components/sections";
import { WaitlistForm } from "@/components/waitlist-form";
import { metricGroups } from "@/lib/metric-guide";
import { book, gutCheckCta } from "@/lib/site";
import { pageMetadata } from "@/lib/seo";

export const metadata = pageMetadata({
  title: "Home Services KPI Scorecard, Free One Pager · GBTN",
  description:
    "The weekly KPIs home service companies should run on: cost per lead, booking rate, close rate and delivery margin. Get the free printable scorecard.",
  path: "/metrics",
});

export default function MetricsPage() {
  return (
    <>
      <section className="relative overflow-hidden bg-ink">
        <div className="absolute inset-0 grid-texture opacity-50" />
        <div className="glow absolute inset-x-0 -top-24 h-80" />
        <Container className="relative py-20 sm:py-28">
          <div className="mx-auto max-w-3xl text-center">
            <Eyebrow dark>Free scorecard</Eyebrow>
            <h1 className="mt-5 text-balance text-4xl font-bold tracking-tight text-white sm:text-5xl">
              The Gut Check scorecard.
            </h1>
            <p className="mx-auto mt-6 max-w-2xl text-lg leading-relaxed text-white/70">
              Not a dashboard dump. The numbers behind your four pillars
              (Attract, Book, Convert and Deliver) plus the scoreboard they add
              up to. Drop your email, print the one-pager, and you&apos;re on the
              book waitlist.
            </p>
          </div>

          <div className="mx-auto mt-12 max-w-3xl rounded-2xl border border-white/10 bg-white p-6 sm:p-8">
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-brand-700">
              Unlock the one-pager
            </p>
            <h2 className="mt-2 text-xl font-bold tracking-tight text-ink">
              Print it. Stick it on the wall. Run it every week.
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-muted">
              Enter your email and the printable sheet is yours. We&apos;ll also let
              you know when our book, {book.title}, is ready.
            </p>
            <WaitlistForm source="metrics" idPrefix="metrics" />
          </div>
        </Container>
      </section>

      <Section className="bg-paper-soft">
        <Container>
          <SectionHeading
            eyebrow="The scorecard"
            title="The numbers behind each pillar."
            intro="One sentence each. Every pillar gets its own numbers, then the scoreboard shows what they add up to. These are the same numbers we score on every Gut Check."
          />
          <div className="mt-12 space-y-10">
            {metricGroups.map((g) => (
              <div key={g.key}>
                <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                  <h3 className="text-xl font-bold tracking-tight text-ink">{g.label}</h3>
                  <p className="text-sm text-muted">{g.intro}</p>
                </div>
                <ol className="mt-4 grid gap-4">
                  {g.metrics.map((m) => (
                    <li
                      key={m.name}
                      className="rounded-2xl border border-line bg-white p-6 ring-soft sm:p-7"
                    >
                      <h4 className="text-lg font-semibold text-ink">{m.name}</h4>
                      <p className="mt-2 text-sm leading-relaxed text-muted">{m.why}</p>
                    </li>
                  ))}
                </ol>
              </div>
            ))}
          </div>
        </Container>
      </Section>

      <Section>
        <Container>
          <div className="flex flex-col items-start justify-between gap-6 md:flex-row md:items-end">
            <SectionHeading
              eyebrow="Next"
              title="A sheet on the wall is the start. The cadence is the system."
              intro="Not sure which pillar is leaking? Send in your numbers and we'll score all four for free."
            />
            <Button href={gutCheckCta.href} variant="primary">
              {gutCheckCta.label} <Arrow />
            </Button>
          </div>
        </Container>
      </Section>

      <CtaBand />
    </>
  );
}
