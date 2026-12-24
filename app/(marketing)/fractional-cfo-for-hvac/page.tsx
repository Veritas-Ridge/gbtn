import Link from "next/link";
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
import { site, stats, primaryCta, gutCheckCta, hvacPage, valuationGuide, cashGuide } from "@/lib/site";
import { pageMetadata, serviceSchema } from "@/lib/seo";

const DESCRIPTION =
  "Fractional CFO for HVAC companies doing $5M to $50M. See margin by job, crew and tech, plan cash through the slow season, and get ready for a buyer.";

export const metadata = pageMetadata({
  title: "Fractional CFO for HVAC Companies · GBTN",
  description: DESCRIPTION,
  path: hvacPage.href,
});

// The founder's HVAC operating record; the deal-count stats belong elsewhere.
const proof = stats.slice(0, 4);

const leaks = [
  {
    title: "One blended margin",
    body: "Install, service and maintenance behave like three different companies. Averaged together, a strong service department can hide an install department that barely breaks even.",
  },
  {
    title: "Paid hours nobody bills",
    body: "Drive time, parts runs and slow mornings are all on payroll. Until you compare hours billed with hours paid, by tech, the gap just looks like high labor cost.",
  },
  {
    title: "Callbacks that vanish",
    body: "A return trip uses a truck, a tech and a slot you could have sold. If it isn't charged back to the original job, that job still looks profitable.",
  },
  {
    title: "Financing fees and commissions",
    body: "The low monthly payment closed the sale. The dealer fee and the commission both came out of your margin, and they often sit in overhead where nobody sees them by job.",
  },
  {
    title: "Memberships spent too early",
    body: "Agreement cash arrives today, but you still owe the tune ups. Treat it all as this month's revenue and you'll overstate profit now and feel it later.",
  },
  {
    title: "Growth that lands in the slow season",
    body: "You hire and buy trucks for the peak, then carry them through spring and fall. Without a forecast, a record summer can still end in a tight October.",
  },
];

// Illustrative only: two replacements sold at the same price. Totals are
// computed below so the page can't show math that doesn't add up.
const EXAMPLE_PRICE = 14000;
const exampleCosts = [
  { label: "Equipment and materials", a: 5600, b: 5600 },
  { label: "Install labor", a: 1900, b: 3100 },
  { label: "Sales commission", a: 1120, b: 1120 },
  { label: "Financing dealer fee", a: 0, b: 1400 },
  { label: "Callback within 30 days", a: 0, b: 650 },
];
const profitA = EXAMPLE_PRICE - exampleCosts.reduce((n, c) => n + c.a, 0);
const profitB = EXAMPLE_PRICE - exampleCosts.reduce((n, c) => n + c.b, 0);
const usd = (n: number) => `$${n.toLocaleString("en-US")}`;
const pct = (n: number) => `${Math.round((n / EXAMPLE_PRICE) * 100)}%`;

const scorecard = [
  { name: "Margin by department", body: "Install, service and maintenance, each with its own labor and materials." },
  { name: "Margin by job and crew", body: "Which jobs and which crews make money, after callbacks and fees." },
  { name: "Billable hours by tech", body: "Hours billed against hours paid, so idle time shows up weekly." },
  { name: "Booking rate and close rate", body: "How many calls become appointments, and how many quotes sell, by person." },
  { name: "Average ticket", body: "By service line, so discounting shows up before month end." },
  { name: "Cash, 13 weeks out", body: "Payroll, equipment orders, debt and taxes, laid over the season ahead." },
];

const faqs = [
  {
    q: "What does a fractional CFO do for an HVAC company?",
    a: "We run the finance side of the business part time. That means margin by job and crew, a 13 week cash forecast, budgets, pricing decisions and a weekly scorecard your managers use. Your bookkeeper keeps recording what happened. We help you decide what to do next.",
  },
  {
    q: "How is that different from a bookkeeper or controller?",
    a: "A bookkeeper records transactions. A controller makes sure the books are right and closed on time. A CFO uses them to make decisions: what to charge, when to hire, how to fund the next location and what a buyer would pay.",
  },
  {
    q: "When is an HVAC company big enough for one?",
    a: "Our best fit is $5M to $50M in revenue. That's usually when there are several crews, managers making daily money decisions, and an owner who can no longer see every job.",
  },
  {
    q: "Do you work with ServiceTitan and QuickBooks?",
    a: "Yes. We work from the systems you already have, including ServiceTitan, Housecall Pro, QuickBooks and Power BI. Our founder led a ServiceTitan and Power BI rollout that cut reporting time by about 30%.",
  },
  {
    q: "What does it cost?",
    a: "It depends on your locations, your systems and how clean the data is, so we size it with you on the first call. We usually start with a diagnostic that takes 2 to 4 weeks.",
  },
  {
    q: "Can you help me get ready to sell?",
    a: "Yes. Buyers want clean books, margins they can trust and a clear story behind the numbers. Starting early gives you time to fix what a buyer would find, before it costs you at the table.",
  },
];

export default function HvacPage() {
  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(
            serviceSchema({
              name: "Fractional CFO for HVAC companies",
              description: DESCRIPTION,
              path: hvacPage.href,
              audience: "HVAC companies doing $5M to $50M in revenue",
            })
          ).replace(/</g, "\\u003c"),
        }}
      />

      {/* ── Hero ── */}
      <section className="relative overflow-hidden bg-ink">
        <div className="absolute inset-0 grid-texture opacity-50" />
        <div className="glow absolute inset-x-0 -top-24 h-80" />
        <Container className="relative py-20 sm:py-28">
          <div className="mx-auto max-w-3xl text-center">
            <Eyebrow dark>HVAC · $5M to $50M</Eyebrow>
            <h1 className="mt-5 text-balance text-4xl font-bold tracking-tight text-white sm:text-5xl">
              Fractional CFO for HVAC companies.{" "}
              <span className="text-rose">From people who&apos;ve run one.</span>
            </h1>
            <p className="mx-auto mt-6 max-w-2xl text-lg leading-relaxed text-white/70">
              Your trucks are full and revenue is up, but the bank account
              doesn&apos;t show it. We find which jobs, crews and techs make
              money, plan your cash through the slow season, and run the
              numbers with your team every week.
            </p>
            <div className="mt-9 flex flex-col items-center justify-center gap-3 sm:flex-row">
              <Button href={primaryCta.href} variant="onDark">
                {primaryCta.label} <Arrow />
              </Button>
              <Button href={gutCheckCta.href} variant="light">
                {gutCheckCta.label}
              </Button>
            </div>
          </div>

          <dl className="mt-16 grid grid-cols-2 gap-px overflow-hidden rounded-lg bg-white/10 ring-1 ring-white/10 lg:grid-cols-4">
            {proof.map((s) => (
              <div key={s.label} className="flex flex-col-reverse justify-end gap-1.5 bg-navy p-6">
                <dt className="text-sm leading-snug text-cream/70">{s.label}</dt>
                <dd className="font-label text-2xl font-semibold text-cream sm:text-3xl">
                  {s.value}
                </dd>
              </div>
            ))}
          </dl>
          <p className="mt-4 text-center text-sm text-white/60">
            Results from our founder&apos;s time as President and CFO of an HVAC
            company.
          </p>
        </Container>
      </section>

      {/* ── Leaks ── */}
      <Section>
        <Container>
          <SectionHeading
            eyebrow="Where it goes"
            title="Six places HVAC profit disappears."
            intro="None of these show up on a standard P&L. All of them show up in your bank account."
          />
          <div className="mt-12 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {leaks.map((l) => (
              <Card key={l.title}>
                <h3 className="text-lg font-semibold text-ink">{l.title}</h3>
                <p className="mt-2 text-base leading-relaxed text-muted">{l.body}</p>
              </Card>
            ))}
          </div>
        </Container>
      </Section>

      {/* ── Worked example ── */}
      <Section className="bg-paper-soft">
        <Container>
          <div className="grid gap-12 lg:grid-cols-[1fr_1.2fr] lg:items-center lg:gap-16">
            <div>
              <SectionHeading
                eyebrow="Job costing"
                title={`Same system. Same ${usd(EXAMPLE_PRICE)} price. Very different jobs.`}
                intro={`Both jobs look identical on the sales board. Once every cost lands on the right job, one keeps ${pct(profitA)} and the other keeps ${pct(profitB)}.`}
              />
              <p className="mt-5 text-lg leading-relaxed text-muted">
                That&apos;s the view we build for you, for every job, so you
                know which work to chase, which crew needs help and where the
                price is wrong.
              </p>
            </div>
            <div className="rounded-lg border border-line bg-white p-5 ring-card sm:p-8">
              <table className="w-full text-left text-sm sm:text-base">
                <caption className="mb-4 text-left text-sm text-muted">
                  Example numbers, for illustration only.
                </caption>
                <thead>
                  <tr className="border-b border-line text-ink">
                    <th scope="col" className="py-2 pr-3 font-semibold">Replacement</th>
                    <th scope="col" className="py-2 pl-3 text-right font-semibold">Job A</th>
                    <th scope="col" className="py-2 pl-3 text-right font-semibold">Job B</th>
                  </tr>
                </thead>
                <tbody className="text-muted">
                  <tr className="border-b border-line">
                    <th scope="row" className="py-2.5 pr-3 font-normal">Price</th>
                    <td className="py-2.5 pl-3 text-right tabular-nums">{usd(EXAMPLE_PRICE)}</td>
                    <td className="py-2.5 pl-3 text-right tabular-nums">{usd(EXAMPLE_PRICE)}</td>
                  </tr>
                  {exampleCosts.map((c) => (
                    <tr key={c.label} className="border-b border-line">
                      <th scope="row" className="py-2.5 pr-3 font-normal">{c.label}</th>
                      <td className="py-2.5 pl-3 text-right tabular-nums">{usd(c.a)}</td>
                      <td className="py-2.5 pl-3 text-right tabular-nums">{usd(c.b)}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot className="font-semibold text-ink">
                  <tr>
                    <th scope="row" className="pt-4 pr-3">Left for the business</th>
                    <td className="pt-4 pl-3 text-right tabular-nums">{usd(profitA)}</td>
                    <td className="pt-4 pl-3 text-right tabular-nums text-crimson">{usd(profitB)}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>
        </Container>
      </Section>

      {/* ── Weekly numbers ── */}
      <Section>
        <Container>
          <div className="grid gap-12 lg:grid-cols-[1fr_1.4fr] lg:gap-16">
            <div>
              <SectionHeading
                eyebrow="What you'll see"
                title="The numbers your managers run every week."
                intro="Built from ServiceTitan, Housecall Pro and QuickBooks, so nobody has to learn a new system."
              />
              <Link
                href="/metrics"
                className="mt-6 inline-flex items-center gap-2 text-sm font-semibold text-brand-700 hover:text-brand-600"
              >
                Get the free scorecard <Arrow />
              </Link>
              <Link
                href={cashGuide.href}
                className="mt-3 flex items-center gap-2 text-sm font-semibold text-brand-700 hover:text-brand-600"
              >
                Get the 13 week cash template <Arrow />
              </Link>
            </div>
            <ul className="grid gap-x-8 gap-y-7 sm:grid-cols-2">
              {scorecard.map((m) => (
                <li key={m.name} className="flex items-start gap-3">
                  <Check className="mt-0.5 text-brand-500" />
                  <div>
                    <h3 className="text-base font-semibold text-ink">{m.name}</h3>
                    <p className="mt-1 text-base leading-relaxed text-muted">{m.body}</p>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </Container>
      </Section>

      {/* ── Founder ── */}
      <Section className="bg-paper-soft">
        <Container>
          <div className="mx-auto max-w-3xl">
            <SectionHeading
              eyebrow="Why us"
              title="We've sat in the HVAC operator's chair."
            />
            <div className="mt-6 space-y-5 text-lg leading-relaxed text-muted">
              <p>
                Our founder, Tyler Briggs, was President and CFO of Semper Fi
                Heating &amp; Cooling, a Pulte Capital backed HVAC company. In
                three years it grew from about $30M to more than $100M in
                revenue, with EBITDA growing 18% a year.
              </p>
              <p>
                He built the finance team from scratch, rolled out ServiceTitan
                and Power BI, and negotiated more than $2M in annual savings
                from banks, insurers and vendors. That experience is what we
                bring to your weekly meeting.
              </p>
            </div>
            <Link
              href="/about"
              className="mt-6 inline-flex items-center gap-2 text-sm font-semibold text-brand-700 hover:text-brand-600"
            >
              See the full track record <Arrow />
            </Link>
          </div>
        </Container>
      </Section>

      {/* ── Process ── */}
      <Section>
        <Container>
          <SectionHeading
            eyebrow="How it works"
            title="Know where you stand in 2 to 4 weeks."
            align="center"
          />
          <div className="mt-14">
            <ProcessSteps />
          </div>
          <div className="mt-12 text-center">
            <Button href="/services" variant="ghost">
              See all services <Arrow />
            </Button>
          </div>
        </Container>
      </Section>

      {/* ── FAQ ── */}
      <Section className="bg-paper-soft">
        <Container>
          <div className="mx-auto max-w-3xl">
            <SectionHeading eyebrow="Questions" title="Hiring a CFO for an HVAC company, answered." />
            <dl className="mt-10 divide-y divide-line border-y border-line">
              {faqs.map((f) => (
                <div key={f.q} className="py-6">
                  <dt className="text-lg font-semibold text-ink">{f.q}</dt>
                  <dd className="mt-2 text-base leading-relaxed text-muted">{f.a}</dd>
                </div>
              ))}
            </dl>
            <Link
              href={valuationGuide.href}
              className="mt-8 inline-flex items-center gap-2 text-sm font-semibold text-brand-700 hover:text-brand-600"
            >
              Estimate what your HVAC business is worth <Arrow />
            </Link>
          </div>
        </Container>
      </Section>

      <CtaBand />
    </>
  );
}
