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
import { GuideAuthor, GuideByline } from "@/components/marketing/guide-author";
import { primaryCta, hvacPage, cashGuide } from "@/lib/site";
import { pageMetadata, articleSchema } from "@/lib/seo";

const TITLE = "13 Week Cash Flow Forecast: Free Excel Template · GBTN";
const DESCRIPTION =
  "Download a free 13 week cash flow forecast template for Excel. See your lowest cash week before it happens, with a worked example and simple steps.";
const PUBLISHED = "2026-12-24";

export const metadata = pageMetadata({
  title: TITLE,
  description: DESCRIPTION,
  path: cashGuide.href,
});

// Made up numbers, in thousands. Must match the Example tab, which is built by
// scripts/build-cash-flow-template.py.
const EXAMPLE = {
  opening: 185,
  minimum: 100,
  cashIn: [153, 145, 139, 133, 128, 123, 126, 133, 141, 157, 177, 201, 226],
  cashOut: [88, 212, 98, 189, 80, 204, 139, 189, 86, 218, 145, 239, 98],
};
let balance = EXAMPLE.opening;
const weeks = EXAMPLE.cashIn.map((cashIn, i) => {
  const cashOut = EXAMPLE.cashOut[i];
  balance += cashIn - cashOut;
  return { week: i + 1, cashIn, cashOut, end: balance, low: balance < EXAMPLE.minimum };
});
const lowest = weeks.reduce((a, b) => (b.end < a.end ? b : a));
const lowWeeks = weeks.filter((w) => w.low).length;
const peak = Math.max(...weeks.map((w) => w.end));
const closing = weeks[weeks.length - 1].end;

const setup = [
  { t: "Start with the bank", d: "Use the real balance on Monday morning, not the one in your accounting software." },
  { t: "Put cash out in first", d: "Payroll, rent, loans, insurance and taxes. You already know the dates and the amounts." },
  { t: "Add cash in by the week it lands", d: "An invoice isn't cash. Use the week the money reaches the bank, based on how your customers really pay." },
  { t: "Set your lowest OK balance", d: "One full payroll is a simple place to start. The sheet turns red when you drop below it." },
  { t: "Fix the red weeks now", d: "Collect deposits sooner, spread out an equipment order or call the bank while you still look strong." },
];

const mistakes = [
  { t: "Copying the P&L", d: "Profit leaves out loan principal, equipment purchases, owner draws and the timing of every payment." },
  { t: "Averaging payroll", d: "If you pay every two weeks, show it every two weeks. Averages hide the week that hurts." },
  { t: "Forgetting taxes", d: "Sales tax and quarterly income tax are easy to see coming and easy to leave out." },
  { t: "Building it once", d: "A forecast is only useful if someone updates it every Monday and explains last week's miss." },
];

const faqs = [
  {
    q: "What is a 13 week cash flow forecast?",
    a: "It's a week by week plan of the cash you expect to come in and go out over the next 13 weeks, and the bank balance you'll have at the end of each one. It shows a cash shortage while you still have time to fix it.",
  },
  {
    q: "Why 13 weeks?",
    a: "Thirteen weeks is one quarter. It's long enough to catch quarterly taxes, insurance and a slow season, and short enough that you can still predict each week with some confidence.",
  },
  {
    q: "How is it different from a cash flow statement?",
    a: "A cash flow statement explains what already happened. A 13 week forecast looks ahead, uses actual payments in and out, and changes every week.",
  },
  {
    q: "Who asks for one?",
    a: "Banks often ask for one when a loan is up for renewal or cash gets tight, and buyers may ask during a sale. The best reason to have one is so you can answer the question first.",
  },
];

export default function CashFlowGuidePage() {
  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(
            articleSchema({
              headline: "13 week cash flow forecast: free Excel template",
              description: DESCRIPTION,
              path: cashGuide.href,
              published: PUBLISHED,
              modified: PUBLISHED,
            })
          ).replace(/</g, "\\u003c"),
        }}
      />

      {/* ── Hero ── */}
      <section className="relative overflow-hidden bg-ink">
        <div className="absolute inset-0 grid-texture opacity-50" />
        <div className="glow absolute inset-x-0 -top-24 h-80" />
        <Container className="relative py-20 sm:py-24">
          <div className="mx-auto max-w-3xl">
            <Eyebrow dark>Free Excel template</Eyebrow>
            <h1 className="mt-5 text-balance text-4xl font-bold tracking-tight text-white sm:text-5xl">
              13 week cash flow forecast.{" "}
              <span className="text-rose">See the tight week before it hits.</span>
            </h1>
            <p className="mt-6 text-lg leading-relaxed text-white/80">
              A 13 week cash flow forecast shows the money coming in and going
              out each week, and what&apos;s left in the bank. Our template is
              set up for home service companies, with your lowest week worked
              out for you.
            </p>
            <GuideByline updated={PUBLISHED} />
            <div className="mt-9 flex flex-col gap-3 sm:flex-row">
              <Button href={cashGuide.template} variant="onDark" download>
                Download the template <Arrow />
              </Button>
            </div>
            <p className="mt-4 text-sm text-white/60">
              Excel file. No email needed. Includes a filled in example.
            </p>
          </div>
        </Container>
      </section>

      {/* ── Example ── */}
      <Section>
        <Container>
          <div className="grid gap-12 lg:grid-cols-[1fr_1.3fr] lg:items-center lg:gap-16">
            <div>
              <SectionHeading
                eyebrow="Why it matters"
                title="The quarter looks flat. Week 12 doesn't."
                intro={`This HVAC company starts the spring with $${EXAMPLE.opening}K in the bank and ends it with $${closing}K. Looking at the quarter alone, nothing happened.`}
              />
              <p className="mt-5 text-lg leading-relaxed text-muted">
                Week by week, cash falls to ${lowest.end}K in week {lowest.week}{" "}
                and sits below the owner&apos;s ${EXAMPLE.minimum}K minimum in{" "}
                {lowWeeks} different weeks. Payroll, taxes and equipment for
                the summer all come due before the summer&apos;s cash arrives.
              </p>
              <p className="mt-5 text-lg leading-relaxed text-muted">
                Seen in week 1, that&apos;s a phone call to a supplier. Seen in
                week 12, it&apos;s a missed payroll waiting to happen.
              </p>
            </div>
            <div className="rounded-lg border border-line bg-white p-4 ring-card sm:p-8">
              <table className="w-full text-sm">
                <caption className="mb-4 text-left text-sm text-muted">
                  Example numbers in thousands, for illustration only.
                </caption>
                <thead className="text-ink">
                  <tr className="border-b border-line">
                    <th scope="col" className="py-2 text-left font-semibold">Week</th>
                    <th scope="col" className="py-2 text-right font-semibold">In</th>
                    <th scope="col" className="py-2 text-right font-semibold">Out</th>
                    <th scope="col" className="py-2 text-right font-semibold">Left</th>
                    <th scope="col" className="w-2/5 py-2 pl-4 text-left font-semibold">
                      <span className="sr-only">Compared with the minimum</span>
                    </th>
                  </tr>
                </thead>
                <tbody className="text-muted">
                  {weeks.map((w) => (
                    <tr key={w.week}>
                      <th scope="row" className="py-1.5 text-left font-normal">{w.week}</th>
                      <td className="py-1.5 text-right tabular-nums">${w.cashIn}</td>
                      <td className="py-1.5 text-right tabular-nums">${w.cashOut}</td>
                      <td className={`py-1.5 text-right font-semibold tabular-nums ${w.low ? "text-loss" : "text-ink"}`}>
                        ${w.end}
                      </td>
                      <td className="py-1.5 pl-4">
                        <div className="flex items-center gap-2">
                          <div
                            aria-hidden
                            className={`h-3 rounded-sm ${w.low ? "bg-loss" : "bg-navy"}`}
                            style={{ width: `${Math.round((w.end / peak) * 72)}%` }}
                          />
                          {w.low ? <span className="text-xs font-semibold text-loss">Low</span> : null}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </Container>
      </Section>

      {/* ── Setup ── */}
      <Section className="bg-paper-soft">
        <Container>
          <div className="grid gap-12 lg:grid-cols-[1fr_1.4fr] lg:gap-16">
            <div>
              <SectionHeading
                eyebrow="How to build it"
                title="Five steps to your first forecast."
                intro="Don't wait for perfect numbers. A rough forecast you update beats a perfect one you never finish."
              />
              <a
                href={cashGuide.template}
                download
                className="mt-6 inline-flex items-center gap-2 text-sm font-semibold text-brand-700 hover:text-brand-600"
              >
                Download the template <Arrow />
              </a>
            </div>
            <ol className="space-y-7">
              {setup.map((s, i) => (
                <li key={s.t} className="flex items-start gap-4">
                  <span className="font-label text-2xl font-semibold leading-none text-steel" aria-hidden>
                    {i + 1}
                  </span>
                  <div>
                    <h3 className="text-base font-semibold text-ink">{s.t}</h3>
                    <p className="mt-1 text-base leading-relaxed text-muted">{s.d}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </Container>
      </Section>

      {/* ── Mistakes ── */}
      <Section>
        <Container>
          <SectionHeading eyebrow="Watch out" title="Four mistakes that make it useless." />
          <div className="mt-12 grid gap-5 sm:grid-cols-2">
            {mistakes.map((m) => (
              <Card key={m.t}>
                <h3 className="text-lg font-semibold text-ink">{m.t}</h3>
                <p className="mt-2 text-base leading-relaxed text-muted">{m.d}</p>
              </Card>
            ))}
          </div>
          <div className="mt-14 flex flex-col gap-6 rounded-lg border border-brand-200 bg-white p-7 ring-card sm:p-9 lg:flex-row lg:items-center lg:justify-between">
            <div className="max-w-2xl">
              <h3 className="text-xl font-semibold text-ink">Would you rather we ran it with you?</h3>
              <ul className="mt-4 space-y-2 text-base text-muted">
                {[
                  "We build it from your bank, QuickBooks and ServiceTitan data.",
                  "We update it every week and explain what changed.",
                  "We help you act on the tight weeks early.",
                ].map((t) => (
                  <li key={t} className="flex items-start gap-3">
                    <Check className="mt-0.5 text-brand-500" />
                    {t}
                  </li>
                ))}
              </ul>
            </div>
            <div className="shrink-0">
              <Button href={primaryCta.href}>{primaryCta.label}</Button>
            </div>
          </div>
        </Container>
      </Section>

      {/* ── FAQ ── */}
      <Section className="bg-paper-soft">
        <Container>
          <div className="mx-auto max-w-3xl">
            <SectionHeading eyebrow="Questions" title="13 week forecasts, answered." />
            <dl className="mt-10 divide-y divide-line border-y border-line">
              {faqs.map((f) => (
                <div key={f.q} className="py-6">
                  <dt className="text-lg font-semibold text-ink">{f.q}</dt>
                  <dd className="mt-2 text-base leading-relaxed text-muted">{f.a}</dd>
                </div>
              ))}
            </dl>
            <Link
              href={hvacPage.href}
              className="mt-8 inline-flex items-center gap-2 text-sm font-semibold text-brand-700 hover:text-brand-600"
            >
              See how we work with HVAC companies <Arrow />
            </Link>
            <GuideAuthor />
          </div>
        </Container>
      </Section>

      <CtaBand />
    </>
  );
}
