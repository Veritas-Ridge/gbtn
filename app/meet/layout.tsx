import type { Metadata } from "next";

// Public meeting shell. Outside app/portal (guests have no login) and outside
// app/(marketing). The code in the path is the way in, so it is never indexed
// and never sent on as a Referer.
export const metadata: Metadata = {
  robots: { index: false, follow: false, nocache: true, googleBot: { index: false, follow: false } },
  referrer: "no-referrer",
};

export default function MeetLayout({ children }: { children: React.ReactNode }) {
  return <div className="portal-text min-h-dvh bg-stage text-cream">{children}</div>;
}
