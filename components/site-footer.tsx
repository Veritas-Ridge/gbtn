import Link from "next/link";
import { nav, site, cfoPage, cooPage, hvacPage, valuationGuide, cashGuide } from "@/lib/site";

export function SiteFooter() {
  return (
    <footer className="bg-stage text-white">
      <div className="mx-auto w-full max-w-7xl px-5 py-16 sm:px-8">
        <div className="grid gap-10 md:grid-cols-[1.5fr_1fr_1fr]">
          <div>
            <div className="flex items-center gap-3">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/brand/logo/mark-cream-navy.svg"
                alt=""
                width={40}
                height={40}
                className="h-10 w-10"
              />
              <span className="font-label text-base font-medium text-cream">
                Growth by the Numbers
              </span>
            </div>
            <p className="mt-4 max-w-sm text-base leading-relaxed text-white/70">
              Fractional CFO, COO and software for founder-led service businesses doing
              $5M to $50M, built on four pillars: Attract, Book, Convert and Deliver.
            </p>
            <p className="mt-6 text-base text-white/60">
              {site.founder.location}
            </p>
          </div>

          <div>
            <h3 className="font-label text-base font-medium text-cream">
              Explore
            </h3>
            <ul className="mt-4 space-y-2.5">
              {nav.map((item) => (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    className="text-base text-white/70 transition-colors hover:text-white"
                  >
                    {item.label}
                  </Link>
                </li>
              ))}
              {[cfoPage, cooPage].map((item) => (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    className="text-base text-white/70 transition-colors hover:text-white"
                  >
                    {item.label}
                  </Link>
                </li>
              ))}
              <li>
                <Link
                  href={hvacPage.href}
                  className="text-base text-white/70 transition-colors hover:text-white"
                >
                  {hvacPage.label}
                </Link>
              </li>
              <li>
                <Link
                  href={valuationGuide.href}
                  className="text-base text-white/70 transition-colors hover:text-white"
                >
                  {valuationGuide.label}
                </Link>
              </li>
              <li>
                <Link
                  href={cashGuide.href}
                  className="text-base text-white/70 transition-colors hover:text-white"
                >
                  {cashGuide.label}
                </Link>
              </li>
              <li>
                <Link
                  href="/metrics"
                  className="text-base text-white/70 transition-colors hover:text-white"
                >
                  Gut Check scorecard
                </Link>
              </li>
            </ul>
          </div>

          <div>
            <h3 className="font-label text-base font-medium text-cream">
              Get in touch
            </h3>
            <ul className="mt-4 space-y-2.5">
              <li>
                <a
                  href={`mailto:${site.founder.email}`}
                  className="text-base text-white/70 transition-colors hover:text-white"
                >
                  {site.founder.email}
                </a>
              </li>
              <li>
                <a
                  href={site.founder.phoneHref}
                  className="text-base text-white/70 transition-colors hover:text-white"
                >
                  {site.founder.phone}
                </a>
              </li>
              <li>
                <a
                  href={site.founder.linkedin}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-base text-white/70 transition-colors hover:text-white"
                >
                  LinkedIn
                </a>
              </li>
              <li>
                <a
                  href={site.founder.youtube}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-base text-white/70 transition-colors hover:text-white"
                >
                  YouTube
                </a>
              </li>
            </ul>
          </div>
        </div>

        <div className="mt-14 flex flex-col items-start justify-between gap-4 border-t border-white/10 pt-6 sm:flex-row sm:items-center">
          <p className="text-sm text-white/60">
            © {new Date().getFullYear()} {site.legalName} dba {site.name}. All rights reserved.
          </p>
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
            <Link
              href="/privacy"
              className="text-sm text-white/60 transition-colors hover:text-white"
            >
              Privacy Policy
            </Link>
            <Link
              href="/terms"
              className="text-sm text-white/60 transition-colors hover:text-white"
            >
              Terms of Service
            </Link>
            <Link
              href="/sms"
              className="text-sm text-white/60 transition-colors hover:text-white"
            >
              SMS Terms
            </Link>
          </div>
        </div>
      </div>
    </footer>
  );
}
