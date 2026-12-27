import type { Metadata } from "next";
import Link from "next/link";
import { PageMessage, primaryAction, secondaryAction } from "@/components/page-message";
import { SiteFooter } from "@/components/site-footer";
import { SiteNav } from "@/components/site-nav";

export const metadata: Metadata = { title: "Page not found" };

export default function NotFound() {
  return (
    <>
      <SiteNav />
      <main className="bg-paper-soft pt-20">
        <PageMessage title="We couldn't find that page" body="The link may be old, or the address may have a typo.">
          <Link href="/" className={primaryAction}>
            Go to the home page
          </Link>
          <Link href="/contact" className={secondaryAction}>
            Contact us
          </Link>
        </PageMessage>
      </main>
      <SiteFooter />
    </>
  );
}
