import {
  Container,
  Section,
  Button,
  Arrow,
  SectionHeading,
} from "@/components/ui";
import { CtaBand } from "@/components/sections";
import { WaitlistForm } from "@/components/waitlist-form";
import { metricGroups } from "@/lib/metric-guide";
import { book, gutCheckCta } from "@/lib/site";
import { PageHero } from "@/components/marketing/page-hero";
import { PILLARS } from "@/lib/gut-check";
import { pageMetadata } from "@/lib/seo";

export const metadata = pageMetadata({
  title: "Service Business KPI Scorecard, Free One Pager · GBTN",
  description:
    "The weekly KPIs service businesses should run on: cost per lead, booking rate, close rate and delivery margin. Get the free printable scorecard.",
  path: "/metrics",
});

export default function MetricsPage() {
  return (
    <>
      <PageHero
        formation="pillars"
        labels={PILLARS.map((p) => p.name)}
        title="The Gut Check scorecard."
        intro="The numbers behind your four pillars, plus the scoreboard they add up to. Enter your email, print the one-pager, and you're on the book waitlist."
      />

      <Container>
          <div className="relative z-10 mx-auto -mt-10 max-w-4xl rounded-lg border border-line bg-white p-6 ring-card sm:p-10">
            <p className="text-base font-medium text-brand-700">
              Unlock the one-pager
            </p>
            <h2 className="mt-2 text-xl font-bold tracking-tight text-ink">
              Print it. Stick it on the wall. Run it every week.
            </h2>
            <p className="mt-2 text-base leading-relaxed text-muted">
              Enter your email and the printable sheet is yours. We&apos;ll also let
              you know when our book, {book.title}, is ready.
            </p>
            <WaitlistForm source="metrics" idPrefix="metrics" />
          </div>
      </Container>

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
                  <h3 className="text-2xl font-semibold tracking-[-0.01em] text-navy">{g.label}</h3>
                  <p className="text-base text-muted">{g.intro}</p>
                </div>
                <ol className="mt-4 grid gap-4 md:grid-cols-2">
                  {g.metrics.map((m) => (
                    <li
                      key={m.name}
                      className="rounded-lg border border-line bg-white p-6 ring-soft sm:p-7"
                    >
                      <h4 className="text-lg font-semibold text-ink">{m.name}</h4>
                      <p className="mt-2 text-base leading-relaxed text-muted">{m.why}</p>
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
