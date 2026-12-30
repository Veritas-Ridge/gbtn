import type { Metadata } from "next";
import { site } from "@/lib/site";

// Public, outside app/portal: people arrive here from the HighLevel Marketplace
// before they have a login. One page has a secret in its address, so nothing
// here is indexed or sent on as a referrer.
export const metadata: Metadata = {
  title: "Connect your CRM",
  robots: { index: false, follow: false, nocache: true, googleBot: { index: false, follow: false } },
  referrer: "no-referrer",
};

export default function ConnectLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col bg-paper-soft">
      <header className="bg-ink px-4 py-4 sm:px-6">
        <img src="/brand/lockup/lockup-horizontal-on-navy.png" alt={site.name} height={26} className="mx-auto h-[26px] w-auto" />
      </header>
      <main className="mx-auto w-full max-w-md flex-1 px-4 py-10">
        <div className="rounded-2xl border border-line bg-white p-6 ring-soft sm:p-8">{children}</div>
        <p className="mt-5 text-center text-xs text-caption">
          <a href="/privacy" className="underline underline-offset-2">Privacy</a>
          <span className="mx-2" aria-hidden="true">·</span>
          <a href="/terms" className="underline underline-offset-2">Terms</a>
          <span className="mx-2" aria-hidden="true">·</span>
          <a href={`mailto:${site.founder.email}`} className="underline underline-offset-2">Get help</a>
        </p>
      </main>
    </div>
  );
}
