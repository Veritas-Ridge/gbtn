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
import { CtaBand } from "@/components/sections";
import { ValuationCalculator } from "@/components/valuation-calculator";
import { primaryCta, gutCheckCta, hvacPage, valuationGuide } from "@/lib/site";
import { pageMetadata, articleSchema } from "@/lib/seo";

const TITLE = "HVAC Business Valuation: Guide and Calculator · GBTN";
const DESCRIPTION =
  "What is your HVAC business worth? Estimate it with our free calculator, see what buyers are paying now, and learn what raises or lowers your multiple.";
const UPDATED = "2026-12-24";

export const metadata = pageMetadata({
  title: TITLE,
  description: DESCRIPTION,
  path: valuationGuide.href,
});

const CAPSTONE = "https://www.capstonepartners.com/insights/report-hvac-services-market-update/";
const SALT_CREEK = "https://saltcreekadvisory.com/articles/hvac-plumbing-valuation-multiples-2026";

// Recheck these against their sources whenever UPDATED changes.
const market = [
  {
    deals: "Owner run shops, sale price under $2M",
    multiple: "2x to 3x SDE",
    basis: "HVAC and plumbing, advisor estimate",
    source: "Salt Creek Advisory",
    href: SALT_CREEK,
  },
  {
    deals: "Sale price $2M to $5M",
    multiple: "4.0x EBITDA",
    basis: "All industries, broker survey, Q2 2026",
    source: "IBBA, via Salt Creek",
    href: SALT_CREEK,
  },
  {
    deals: "Sale price $5M to $50M",
    multiple: "5.8x EBITDA",
    basis: "All industries, broker survey, Q2 2026",
    source: "IBBA, via Salt Creek",
    href: SALT_CREEK,
  },
  {
    deals: "Private equity deals, $10M to $50M",
    multiple: "About 6.8x EBITDA",
    basis: "All industries, reported by PE firms",
    source: "GF Data, via Salt Creek",
    href: SALT_CREEK,
  },
  {
    deals: "Disclosed HVAC services deals",
    multiple: "8.9x EBITDA",
    basis: "HVAC, any size, 2023 to December 1, 2026",
    source: "Capstone Partners",
    href: CAPSTONE,
  },
];

const raises = [
  { t: "Maintenance agreements", d: "Members who renew every year make next year's revenue easier to believe." },
  { t: "A team that runs without you", d: "A general manager and department leads who stay after the sale." },
  { t: "Replacement and service work", d: "Demand that comes from existing homes and customers, not from new construction cycles." },
  { t: "Steady margins", d: "Gross margin that holds by department, with job costing to prove it." },
  { t: "Clean monthly books", d: "Accrual financials that close on time and match the bank and the tax returns." },
];

const lowers = [
  { t: "Everything runs through the owner", d: "You hold the license, the vendor deals and the biggest customers." },
  { t: "One customer or builder", d: "Losing a single account would change the year." },
  { t: "Add backs nobody can prove", d: "Buyers check each one, and the ones without paper come out." },
  { t: "Membership cash counted as profit", d: "Tune ups you still owe are a debt to the buyer, and may come off the price." },
  { t: "One great year", d: "A record summer or a price increase that hasn't been tested yet." },
];

const plan = [
  { when: "12 months out", what: "Move to accrual books that close every month. Split margin by install, service and maintenance." },
  { when: "9 months out", what: "Document every add back. Set your own pay at a market rate and run personal costs outside the business." },
  { when: "6 months out", what: "Fix the weakest margin first. Hand key customers, vendors and licenses to your team." },
  { when: "3 months out", what: "Have someone test your EBITDA the way a buyer will, and settle what you owe on memberships and warranties." },
];

const faqs = [
  {
    q: "How is an HVAC business valued?",
    a: "Most are priced at a multiple of adjusted EBITDA, which is yearly profit before interest, taxes, depreciation and amortization, corrected for owner pay and one time costs. The multiple reflects size and risk. Smaller owner run shops are often priced on seller's discretionary earnings instead.",
  },
  {
    q: "What's the difference between SDE and EBITDA?",
    a: "SDE adds back all of one owner's pay, because the buyer plans to do that job. EBITDA leaves in a fair salary for a manager, because the buyer has to hire one. SDE is the bigger number, so its multiples are lower. Never apply an EBITDA multiple to SDE.",
  },
  {
    q: "Can I value my company as a percent of revenue?",
    a: "It's a weak shortcut. Two companies with $10M in revenue can have very different profit, and buyers pay for profit. Use revenue only as a quick sense check.",
  },
  {
    q: "Is the price I'm offered the cash I'll receive?",
    a: "Usually not. Debt comes off at closing, and part of the price may be an earnout, a seller note or equity in the buyer's company. Taxes and fees come out too. Compare offers on cash at closing, not only on the headline number.",
  },
];

export default function ValuationGuidePage() {
  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(
            articleSchema({
              headline: "What is your HVAC business worth?",
              description: DESCRIPTION,
              path: valuationGuide.href,
              published: "2026-12-24",
              modified: UPDATED,
            })
          ).replace(/</g, "\\u003c"),
        }}
      />

      {/* ── Hero with the short answer ── */}
      <section className="relative overflow-hidden bg-ink">
        <div className="absolute inset-0 grid-texture opacity-50" />
        <div className="glow absolute inset-x-0 -top-24 h-80" />
        <Container className="relative py-20 sm:py-24">
          <div className="mx-auto max-w-3xl">
            <Eyebrow dark>HVAC business valuation</Eyebrow>
            <h1 className="mt-5 text-balance text-4xl font-bold tracking-tight text-white sm:text-5xl">
              What is your HVAC business worth?
            </h1>
            <p className="mt-6 text-lg leading-relaxed text-white/80">
              <span className="font-semibold text-white">The short answer:</span>{" "}
              your adjusted EBITDA times a multiple. For many private companies
              that multiple lands around 4x to 7x. Small owner run shops sell for
              less, and large platforms can sell for more. A company with $1M of
              adjusted EBITDA would be worth roughly $4M to $7M.
            </p>
            <p className="mt-5 text-sm text-white/60">
              By Growth by the Numbers · Updated{" "}
              <time dateTime={UPDATED}>
                {new Date(`${UPDATED}T12:00:00Z`).toLocaleDateString("en-US", {
                  month: "long",
                  day: "numeric",
                  year: "numeric",
                  timeZone: "UTC",
                })}
              </time>
            </p>
            <div className="mt-8">
              <Button href="#calculator" variant="onDark">
                Estimate your value <Arrow />
              </Button>
            </div>
          </div>
        </Container>
      </section>

      {/* ── Calculator ── */}
      <Section id="calculator" className="scroll-mt-16">
        <Container>
          <SectionHeading
            eyebrow="Calculator"
            title="Estimate your number."
            intro="We've filled in an example. Replace it with the last 12 months from your P&L."
          />
          <div className="mt-10">
            <ValuationCalculator />
          </div>
        </Container>
      </Section>

      {/* ── Method ── */}
      <Section className="bg-paper-soft">
        <Container>
          <div className="mx-auto max-w-3xl">
            <SectionHeading eyebrow="The math" title="Adjusted EBITDA, in plain English." />
            <div className="mt-6 space-y-5 text-lg leading-relaxed text-muted">
              <p>
                Start with net income. Add back interest, income taxes,
                depreciation and amortization. That&apos;s EBITDA. Then correct
                it for anything a new owner wouldn&apos;t pay.
              </p>
              <p>
                In the example above, $520,000 of net income plus $310,000 of
                interest, taxes, depreciation and amortization is $830,000. The
                owner takes $120,000 more than a hired manager would cost, and
                $50,000 of legal fees won&apos;t repeat. Adjusted EBITDA is
                $1,000,000.
              </p>
              <p>
                It works both ways. If you pay yourself less than a manager
                would cost, a buyer will subtract the difference.
              </p>
            </div>
          </div>
        </Container>
      </Section>

      {/* ── Market data ── */}
      <Section>
        <Container>
          <SectionHeading
            eyebrow="The market"
            title="What buyers are paying."
            intro="We couldn't find reliable HVAC multiples broken out by company size, so be careful with any chart that claims to have them. These are the best numbers we found, with what each one really measures."
          />
          <div
            className="mt-10 overflow-x-auto rounded-lg border border-line bg-white ring-card"
            tabIndex={0}
            role="region"
            aria-label="Market multiples"
          >
            <table className="w-full min-w-[44rem] text-left text-base">
              <thead className="border-b border-line text-ink">
                <tr>
                  <th scope="col" className="px-6 py-4 font-semibold">Deals</th>
                  <th scope="col" className="px-6 py-4 font-semibold">Multiple</th>
                  <th scope="col" className="px-6 py-4 font-semibold">What it measures</th>
                  <th scope="col" className="px-6 py-4 font-semibold">Source</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line text-muted">
                {market.map((m) => (
                  <tr key={m.deals}>
                    <th scope="row" className="px-6 py-4 font-medium text-ink">{m.deals}</th>
                    <td className="whitespace-nowrap px-6 py-4 font-semibold text-ink">{m.multiple}</td>
                    <td className="px-6 py-4">{m.basis}</td>
                    <td className="px-6 py-4">
                      <a
                        href={m.href}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="font-medium text-brand-700 underline underline-offset-4"
                      >
                        {m.source}
                      </a>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="mt-8 max-w-3xl space-y-4 text-lg leading-relaxed text-muted">
            <p>
              <span className="font-semibold text-ink">Don&apos;t anchor on 8.9x.</span>{" "}
              It only counts deals whose terms were made public, and those tend
              to be larger companies. It has also come down from 13.7x in 2019
              to 2022, so a price a friend got a few years ago may not be on
              offer today.
            </p>
            <p>
              Our 4x to 7x starting range is our own judgment, set around the
              survey and private equity numbers above. The next broker survey,
              for Q3 2026, came in lower at 3.8x and 5.3x, though the second
              figure rests on only seven deals.
            </p>
          </div>
        </Container>
      </Section>

      {/* ── Drivers ── */}
      <Section className="bg-paper-soft">
        <Container>
          <SectionHeading eyebrow="Your multiple" title="What moves you up or down the range." />
          <div className="mt-12 grid gap-6 lg:grid-cols-2">
            {[
              { h: "Raises it", items: raises },
              { h: "Lowers it", items: lowers },
            ].map((g) => (
              <Card key={g.h}>
                <h3 className="text-xl font-semibold text-ink">{g.h}</h3>
                <dl className="mt-5 space-y-5">
                  {g.items.map((i) => (
                    <div key={i.t}>
                      <dt className="text-base font-semibold text-ink">{i.t}</dt>
                      <dd className="mt-1 text-base leading-relaxed text-muted">{i.d}</dd>
                    </div>
                  ))}
                </dl>
              </Card>
            ))}
          </div>
        </Container>
      </Section>

      {/* ── Prep plan ── */}
      <Section>
        <Container>
          <div className="grid gap-12 lg:grid-cols-[1fr_1.4fr] lg:gap-16">
            <div>
              <SectionHeading
                eyebrow="Getting ready"
                title="A year of preparation pays twice."
                intro="Better margins raise your EBITDA. Better books and a stronger team support a higher multiple on every dollar of it."
              />
              <Link
                href={hvacPage.href}
                className="mt-6 inline-flex items-center gap-2 text-sm font-semibold text-brand-700 hover:text-brand-600"
              >
                See how we work with HVAC companies <Arrow />
              </Link>
            </div>
            <ol className="space-y-7">
              {plan.map((p) => (
                <li key={p.when} className="flex items-start gap-3">
                  <Check className="mt-0.5 text-brand-500" />
                  <div>
                    <h3 className="text-base font-semibold text-ink">{p.when}</h3>
                    <p className="mt-1 text-base leading-relaxed text-muted">{p.what}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>
          <div className="mt-14 flex flex-col gap-5 rounded-lg border border-brand-200 bg-white p-7 ring-card sm:p-9 lg:flex-row lg:items-center lg:justify-between">
            <div className="max-w-xl">
              <h3 className="text-xl font-semibold text-ink">Want a second look at your number?</h3>
              <p className="mt-2 text-base leading-relaxed text-muted">
                Tell us about your company on a 30 minute call, or start with a
                free Gut Check and we&apos;ll score where your profit leaks.
              </p>
            </div>
            <div className="flex shrink-0 flex-col gap-3 sm:flex-row">
              <Button href={primaryCta.href}>{primaryCta.label}</Button>
              <Button href={gutCheckCta.href} variant="profit">{gutCheckCta.label}</Button>
            </div>
          </div>
        </Container>
      </Section>

      {/* ── FAQ ── */}
      <Section className="bg-paper-soft">
        <Container>
          <div className="mx-auto max-w-3xl">
            <SectionHeading eyebrow="Questions" title="HVAC valuation, answered." />
            <dl className="mt-10 divide-y divide-line border-y border-line">
              {faqs.map((f) => (
                <div key={f.q} className="py-6">
                  <dt className="text-lg font-semibold text-ink">{f.q}</dt>
                  <dd className="mt-2 text-base leading-relaxed text-muted">{f.a}</dd>
                </div>
              ))}
            </dl>
            <p className="mt-8 text-sm leading-relaxed text-muted">
              This guide is general information. It isn&apos;t an appraisal, an
              offer, or tax, legal or investment advice.
            </p>
          </div>
        </Container>
      </Section>

      <CtaBand />
    </>
  );
}
