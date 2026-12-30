import type { Metadata } from "next";
import localFont from "next/font/local";
import { Suspense } from "react";
import { requireSession, getAccessibleClients } from "@/lib/auth";
import { clientFeatures } from "@/lib/portal/features";
import { PortalFrame } from "@/components/portal/shell/frame";
import { IsAdminProvider } from "@/components/portal/staff-context";
import { AskProvider } from "@/components/portal/ask";
import { ActivityTracker } from "@/components/portal/activity-tracker";

// The portal's own type. Loaded here so the marketing site never downloads it.
const hanken = localFont({
  src: "../fonts/hanken-grotesk-latin-variable.woff2",
  weight: "100 900",
  style: "normal",
  display: "swap",
  variable: "--font-hanken",
});

export const metadata: Metadata = {
  title: "Client Portal",
  robots: { index: false, follow: false },
};

export default async function PortalLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await requireSession();
  const clients = await getAccessibleClients();
  const mustChangePassword = Boolean(
    session.user.user_metadata?.must_change_password
  );

  // Employees have no client pages, and the clients above are the only ones this person can open.
  const features = session.isEmployee ? {} : await clientFeatures(clients.map((c) => c.id));

  return (
    <div className={`portal-text portal-ui min-h-dvh ${hanken.variable}`}>
      <IsAdminProvider value={session.isAdmin}>
        <AskProvider>
          <Suspense fallback={null}>
            <PortalFrame
              isAdmin={session.isAdmin}
              isStaff={session.isStaff}
              clients={clients}
              defaultClientId={clients[0]?.id ?? null}
              userEmail={session.user.email ?? ""}
              roles={session.roles}
              features={features}
            >
              {mustChangePassword ? (
                <div className="border-b border-watch/30 bg-watch-tint px-5 py-3 sm:px-8">
                  <p className="text-sm text-watch">
                    You&apos;re signed in with a temporary password.{" "}
                    <a href="/portal/account" className="font-semibold underline underline-offset-2">
                      Set your own password
                    </a>{" "}
                    to secure your account.
                  </p>
                </div>
              ) : null}
              {children}
            </PortalFrame>
          </Suspense>
        </AskProvider>
      </IsAdminProvider>
      <Suspense fallback={null}>
        <ActivityTracker />
      </Suspense>
    </div>
  );
}
