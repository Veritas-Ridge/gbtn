import Link from "next/link";
import { pageMetadata } from "@/lib/seo";
import { Container, Section, Button, Arrow, Check, SectionHeading } from "@/components/ui";
import { Proof, TrackRecordIndex, ProcessSteps, SeatCards, CtaBand } from "@/components/sections";
import { HomeStory } from "@/components/marketing/home-story";
import { Tilt } from "@/components/marketing/tilt";
import { ClientCarousel } from "@/components/client-carousel";
import { WaitlistForm } from "@/components/waitlist-form";
import { gutCheckCta, services, gutCheckStep, differentiators, book } from "@/lib/site";
import { GUT_CHECK } from "@/lib/gut-check";

export const metadata = pageMetadata({
  title: "Fractional CFO, COO and Software for Service Businesses · GBTN",
  description:
    "A fractional CFO or COO for founder-led service businesses doing $5M to $50M, plus the software and AI to run on. Know your margin and your cash.",
  path: "/",
});

const LADDER = [
  "bg-brand-600 lg:min-h-[31rem]",
  "bg-navy-2 lg:min-h-[36rem]",
  "bg-stage lg:min-h-[41rem]",
];

export default function HomePage() {
  return (
    <>
      <HomeStory />

      <Section>
        <Container>
          <Proof />
        </Container>
      </Section>

      <ClientCarousel />

      <Section className="bg-paper-soft">
        <Container>
          <div className="flex flex-col items-start justify-between gap-6 lg:flex-row lg:items-end">
            <SectionHeading
              title="People in the seat. Software that does the work."
              intro="Most advisors hand you a report. Most software companies hand you a login. We do the job and build the system, so the plan actually gets run."
            />
            <Button href="/services#ai" variant="ghost" className="shrink-0">
              How we use AI <Arrow />
            </Button>
          </div>
          <div className="mt-14">
            <SeatCards />
          </div>
        </Container>
      </Section>

      <Section>
        <Container>
          <h2 className="max-w-5xl text-balance text-[2.4rem] font-semibold leading-[1.04] tracking-[-0.025em] text-navy sm:text-6xl lg:text-7xl">
            Your bookkeeper keeps score. You need someone who can change it.
          </h2>
          <div className="mt-14 grid gap-14 lg:grid-cols-[1fr_1.5fr] lg:gap-20">
            <div>
              <p className="text-xl leading-relaxed text-muted">
                Clean books can&apos;t tell you whether you can afford the next
                hire, or what a buyer would pay for the business. We forecast
                the cash, pressure-test the decisions, and stay to see them
                carried out.
              </p>
              <Link
                href="/services"
                className="group/btn mt-7 inline-flex min-h-11 items-center gap-2 text-lg font-semibold text-brand-700 underline decoration-stone underline-offset-[6px] hover:decoration-brand-700"
              >
                See how we work <Arrow />
              </Link>
            </div>
            <dl className="grid gap-x-12 sm:grid-cols-2">
              {differentiators.map((d) => (
                <div key={d.title} className="rise border-t border-stone py-7">
                  <dt className="text-2xl font-semibold tracking-[-0.01em] text-navy">{d.title}</dt>
                  <dd className="mt-3 text-lg leading-relaxed text-muted">{d.body}</dd>
                </div>
              ))}
            </dl>
          </div>
        </Container>
      </Section>

      <Section className="bg-paper-tint">
        <Container>
          <SectionHeading
            title={`Three ways to get ${GUT_CHECK.fixName}. Or start free.`}
          />
          {/* The offer ladder, drawn as one: each step stands higher than the last. */}
          <div className="mt-14 grid gap-5 lg:grid-cols-4 lg:items-end lg:gap-0">
            <div className="rise flex flex-col rounded-lg border border-stone bg-white p-7 lg:rounded-r-none lg:border-r-0">
              <p className="font-label text-lg font-medium text-profit">{gutCheckStep.price}</p>
              <h3 className="mt-2 text-2xl font-semibold tracking-[-0.01em] text-navy">{gutCheckStep.title}</h3>
              <p className="mt-3 text-base leading-relaxed text-muted">
                Send in your numbers and we score all four pillars: what&apos;s
                working and what&apos;s leaking.
              </p>
              <Button href={gutCheckCta.href} variant="profit" className="mt-7">
                {GUT_CHECK.name}
              </Button>
            </div>
            {services.map((s, i) => (
              <div
                key={s.id}
                className={`rise flex flex-col rounded-lg p-7 lg:rounded-b-none ${LADDER[i]}`}
              >
                <p className="font-label text-lg font-medium text-steel-bright">{s.rungLabel}</p>
                <h3 className="mt-2 text-2xl font-semibold tracking-[-0.01em] text-cream">{s.title}</h3>
                <p className="mt-1 text-base text-cream/75">{s.timeline}</p>
                <p className="mt-4 text-base leading-relaxed text-cream/85">{s.forWho}</p>
                <ul className="mt-5 hidden space-y-2.5 sm:block">
                  {s.deliverables.slice(0, 3).map((d) => (
                    <li key={d} className="flex items-start gap-2.5 text-base leading-snug text-cream/85">
                      <Check className="text-cream" />
                      <span>{d}</span>
                    </li>
                  ))}
                </ul>
                <Link
                  href={`/services#${s.id}`}
                  className="group/btn mt-auto inline-flex min-h-11 items-center gap-2 pt-4 text-base sm:pt-7 font-semibold text-cream underline decoration-cream/40 underline-offset-[6px] hover:decoration-cream"
                  aria-label={`${s.title} details`}
                >
                  Details <Arrow />
                </Link>
              </div>
            ))}
          </div>
        </Container>
      </Section>

      <Section>
        <Container>
          <div className="flex flex-col items-start justify-between gap-6 lg:flex-row lg:items-end">
            <SectionHeading
              title="Built on value created, not hours billed."
              intro="Our founder, Tyler Briggs, spent his career inside the companies private equity builds: sitting in the President and CFO seats, integrating acquisitions, and answering to boards."
            />
            <Button href="/about" variant="ghost" className="shrink-0">
              Meet Tyler <Arrow />
            </Button>
          </div>
          <div className="mt-14">
            <TrackRecordIndex />
          </div>
        </Container>
      </Section>

      <Section className="bg-paper-soft">
        <Container>
          <SectionHeading title="Start with one call. Build from there." />
          <div className="mt-14">
            <ProcessSteps />
          </div>
        </Container>
      </Section>

      <Section id="waitlist" className="overflow-hidden">
        <Container>
          <div className="grid items-center gap-16 lg:grid-cols-[1fr_1.4fr] lg:gap-20">
            <Tilt max={18} className="mx-auto w-56 sm:w-72">
              <div className="book aspect-[2/3]" aria-hidden="true">
                <div className="book-back bg-stage" />
                <div className="book-pages" />
                <div className="book-cover flex flex-col justify-between border-l-8 border-stage bg-navy p-6 sm:p-7">
                  <p className="text-3xl font-semibold leading-[1.02] tracking-[-0.02em] text-cream sm:text-4xl">
                    {book.title}
                  </p>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src="/brand/logo/mark-cream-line.svg" alt="" width={120} height={120} className="-ml-3 w-32" />
                  <p className="font-label text-base font-medium text-cream/85">Tyler Briggs</p>
                </div>
              </div>
            </Tilt>
            <div>
              <h2 className="text-balance text-[2.1rem] font-semibold leading-[1.08] tracking-[-0.02em] text-navy sm:text-5xl">
                {book.title}, the book.
              </h2>
              <p className="mt-4 text-xl text-brand-700">{book.subtitle}</p>
              <p className="mt-4 max-w-xl text-lg leading-relaxed text-muted">{book.blurb}</p>
              <WaitlistForm />
            </div>
          </div>
        </Container>
      </Section>

      <CtaBand />
    </>
  );
}
