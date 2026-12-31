import {
  Container,
  Section,
  SectionHeading,
} from "@/components/ui";
import { CtaBand } from "@/components/sections";
import { ClientCarousel } from "@/components/client-carousel";
import { results } from "@/lib/site";
import { PageHero } from "@/components/marketing/page-hero";
import { pageMetadata } from "@/lib/seo";

export const metadata = pageMetadata({
  title: "Results: HVAC Company Scaled From $30M to $100M+ · GBTN",
  description:
    "What our founder's finance leadership produced: HVAC revenue scaled from $30M to $100M+, 18% annual EBITDA growth and $2M+ in annual savings.",
  path: "/results",
});

export default function ResultsPage() {
  return (
    <>
      {/* ── Hero ── */}
      <PageHero
        formation="growth"
        title="The numbers behind the numbers."
        intro="We don't sell theory. Here's what our founder's financial leadership produced inside the companies he operated: the same playbook our team brings to your business."
      />

      {/* ── Outcome cards ── */}
      <Section>
        <Container>
          <SectionHeading
            eyebrow="Selected outcomes"
            title="Value created, measured in the metrics that move enterprise value."
          />
          <ol className="mt-14 border-t border-stone">
            {results.map((r) => (
              <li
                key={r.title}
                className="grid gap-5 border-b border-stone py-10 lg:grid-cols-[1.35fr_1fr] lg:items-center lg:gap-14 lg:py-14"
              >
                <p className="wipe font-label whitespace-nowrap text-[clamp(3rem,8vw,7rem)] font-semibold leading-none tracking-[-0.03em] text-navy">
                  {r.metric}
                </p>
                <div>
                  <h3 className="text-2xl font-semibold tracking-[-0.01em] text-navy sm:text-3xl">{r.title}</h3>
                  <p className="mt-3 text-lg leading-relaxed text-muted">{r.body}</p>
                  <p className="mt-3 text-base text-muted">{r.sector}</p>
                </div>
              </li>
            ))}
          </ol>

          <p className="mt-8 max-w-2xl text-base text-muted">
            {/* TODO: Tyler, add named client case studies & testimonials as they're approved for use. */}
            Figures reflect outcomes achieved in roles as President, CFO, and
            integration leader. Detailed case studies available on request.
          </p>
        </Container>
      </Section>

      <ClientCarousel />

      {/* ── What clients get from it ── */}
      <Section className="bg-paper-soft">
        <Container>
          <div className="grid gap-12 lg:grid-cols-2 lg:items-center lg:gap-16">
            <SectionHeading
              eyebrow="Why it matters"
              title="Every metric here ladders up to one thing: what your business is worth."
              intro="Revenue scaled. Margins expanded. Deals integrated. Costs renegotiated. Individually they're wins; together they're a more valuable, more durable, more sellable company."
            />
            <div className="grid gap-4">
              {[
                {
                  t: "For owners not selling",
                  d: "A business that runs on data, funds its own growth, and doesn't depend on you to keep score.",
                },
                {
                  t: "For owners eyeing an exit",
                  d: "Clean books, a credible KPI story, and the financial narrative buyers pay a premium for.",
                },
              ].map((c) => (
                <div
                  key={c.t}
                  className="rounded-lg border border-line bg-white p-6 ring-soft"
                >
                  <h3 className="text-base font-bold text-ink">{c.t}</h3>
                  <p className="mt-2 text-base leading-relaxed text-muted">
                    {c.d}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </Container>
      </Section>

      <CtaBand />
    </>
  );
}
