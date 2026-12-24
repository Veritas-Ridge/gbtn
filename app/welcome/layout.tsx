import type { Metadata } from "next";
import { site } from "@/lib/site";

// Public, outside app/portal: the token in the path is the permission, so these
// pages are never indexed and never send the address on as a referrer.
export const metadata: Metadata = {
  title: "Set up your login",
  robots: { index: false, follow: false, nocache: true, googleBot: { index: false, follow: false } },
  referrer: "no-referrer",
};

export default function WelcomeLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col bg-paper-soft">
      <header className="bg-ink px-4 py-4 sm:px-6">
        <img src="/brand/lockup/lockup-horizontal-on-navy.png" alt={site.name} height={26} className="mx-auto h-[26px] w-auto" />
      </header>
      <main className="mx-auto w-full max-w-md flex-1 px-4 py-10">{children}</main>
    </div>
  );
}
