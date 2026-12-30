import Link from "next/link";
import { Container } from "@/components/ui";
import { GutCheckForm } from "@/components/gut-check-form";
import { GUT_CHECK, PILLARS } from "@/lib/gut-check";
import { PageHero } from "@/components/marketing/page-hero";
import { pageMetadata } from "@/lib/seo";

export const metadata = pageMetadata({
  title: "Free Gut Check for Service Businesses · GBTN",
  description:
    "Get a free financial score for your service business. We review your leads, booking, close rate and margin, then rank the fixes by dollars.",
  path: "/gut-check",
});

const steps = [
  { n: "1", title: "Tell us about the business", body: "About two minutes. Rough answers are fine." },
  { n: "2", title: "Book your review", body: "Pick 30 minutes that suit you. It's free." },
  { n: "3", title: "Connect your numbers", body: "We email you a private login. Connect QuickBooks, Jobber, Housecall Pro or GoHighLevel, or upload Excel files. Every connection is read only." },
  { n: "4", title: "Get your Gut Check", body: "On the show, or privately. Your call, and nothing airs without your release." },
];

export default function GutCheckPage() {
  return (
    <>
      <PageHero
        formation="pillars"
        labels={PILLARS.map((p) => p.name)}
        title={`Want your ${GUT_CHECK.name}?`}
        intro={`Each week one owner sends in their numbers and Tyler Briggs, our founder, walks through their four pillars live: what's working, what's leaking, and the ${GUT_CHECK.fixName} plan to fix it. Be on the show named, anonymous, or keep it private.`}
      >
        <a
          href="#form"
          className="font-label inline-flex min-h-12 items-center rounded-md bg-cream px-6 text-base font-medium text-navy transition-colors hover:bg-white"
        >
          Send in your numbers
        </a>
      </PageHero>

      <section className="py-16 sm:py-24">
        <Container>
          <div className="grid gap-12 lg:grid-cols-[1fr_1.6fr] lg:gap-16">
            <div>
              <h2 className="text-xl font-bold tracking-tight text-ink">How it works</h2>
              <ol className="mt-6 space-y-5">
                {steps.map((s) => (
                  <li key={s.n} className="flex gap-4">
                    <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-gradient-brand text-base font-semibold text-white">
                      {s.n}
                    </span>
                    <div>
                      <p className="font-medium text-ink">{s.title}</p>
                      <p className="mt-1 text-base text-muted">{s.body}</p>
                    </div>
                  </li>
                ))}
              </ol>
              <p className="mt-5 text-base text-muted">
                Featured guests sign a short{" "}
                <Link
                  href={`${GUT_CHECK.path}/release`}
                  className="font-medium text-brand-700 underline-offset-4 hover:underline"
                >
                  guest release
                </Link>{" "}
                that sets exactly what can be shown. You review the episode before it airs.
              </p>

              <h2 className="mt-12 text-xl font-bold tracking-tight text-ink">The four pillars</h2>
              <p className="mt-3 text-base leading-relaxed text-muted">
                Every service business runs the same four stages. We score each one.
              </p>
              <dl className="mt-6 space-y-4">
                {PILLARS.map((p) => (
                  <div key={p.key} className="rounded-lg border border-line bg-paper-soft p-4">
                    <dt className="flex items-baseline justify-between gap-3 text-base font-semibold text-ink">
                      {p.name}
                      <span className="text-base font-medium text-brand-700">{p.headline}</span>
                    </dt>
                    <dd className="mt-1 text-base text-muted">{p.body}</dd>
                  </div>
                ))}
              </dl>
            </div>

            <div id="form" className="scroll-mt-28 self-start rounded-lg border border-line bg-white p-7 ring-card sm:p-9">
              <GutCheckForm />
            </div>
          </div>
        </Container>
      </section>
    </>
  );
}
