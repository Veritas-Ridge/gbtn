import { Container, Button, Arrow } from "@/components/ui";
import { ContactForm } from "@/components/contact-form";
import { site } from "@/lib/site";
import { PageHero } from "@/components/marketing/page-hero";
import { pageMetadata } from "@/lib/seo";

export const metadata = pageMetadata({
  title: "Book a Fractional CFO or COO Call · GBTN",
  description:
    "Book a 30 minute call about a fractional CFO, COO or software for your founder-led service business. Bring the number that worries you.",
  path: "/contact",
});

const contactItems = [
  {
    label: "Email",
    value: site.founder.email,
    href: `mailto:${site.founder.email}`,
  },
  { label: "Phone", value: site.founder.phone, href: site.founder.phoneHref },
  { label: "LinkedIn", value: "Connect with Tyler", href: site.founder.linkedin },
  { label: "YouTube", value: "@Growthbythenumbers", href: site.founder.youtube },
  { label: "Based in", value: site.founder.location, href: null },
];

export default function ContactPage() {
  return (
    <>
      <PageHero
        formation="field"
        title="Book a 30 minute call."
        intro="Tell us the decision in front of you and what you want out of the call. If there's a fit, we'll set a time. If there isn't, we'll point you in a better direction."
      >
        <div className="flex flex-col gap-3 sm:flex-row">
          <Button href={site.founder.calendly} variant="onDark">
            Pick a time <Arrow />
          </Button>
          <Button href="#message" variant="light">
            Send a message
          </Button>
        </div>
      </PageHero>

      <section className="py-16 sm:py-24">
        <Container>
          <div className="grid gap-12 lg:grid-cols-[1fr_1.3fr] lg:gap-16">
            <div>
              <h2 className="text-xl font-bold tracking-tight text-ink">
                Reach us directly
              </h2>
              <p className="mt-3 text-base leading-relaxed text-muted">
                Every request is read by a person, not a bot. No gatekeepers, no
                ticket queue.
              </p>
              <dl className="mt-8 space-y-5">
                {contactItems.map((c) => (
                  <div key={c.label}>
                    <dt className="text-base font-medium text-muted">
                      {c.label}
                    </dt>
                    <dd className="mt-1 text-base font-medium text-ink">
                      {c.href ? (
                        <a
                          href={c.href}
                          target={c.href.startsWith("http") ? "_blank" : undefined}
                          rel={
                            c.href.startsWith("http")
                              ? "noopener noreferrer"
                              : undefined
                          }
                          className="transition-colors hover:text-brand-700"
                        >
                          {c.value}
                        </a>
                      ) : (
                        c.value
                      )}
                    </dd>
                  </div>
                ))}
              </dl>

              {site.founder.calendly ? (
                <div className="mt-10 rounded-lg border border-line bg-paper-soft p-5">
                  <p className="text-base text-muted">
                    Prefer to self-schedule?{" "}
                    <a
                      href={site.founder.calendly}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="font-medium text-brand-700 underline-offset-4 hover:underline"
                    >
                      Pick a time on our calendar
                    </a>
                    .
                  </p>
                </div>
              ) : null}
            </div>

            <div id="message" className="scroll-mt-28 self-start rounded-lg border border-line bg-white p-7 ring-card sm:p-9">
              <h2 className="mb-1 text-lg font-bold tracking-tight text-ink">
                Request a consultation
              </h2>
              <p className="mb-6 text-base text-muted">
                Company and revenue stage help us prep. The message is what we
                actually talk about on the call.
              </p>
              <ContactForm />
            </div>
          </div>
        </Container>
      </section>
    </>
  );
}
