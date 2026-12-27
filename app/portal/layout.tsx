import type { Metadata } from "next";
import { Suspense } from "react";
import { requireSession, getAccessibleClients } from "@/lib/auth";
import { PortalNav } from "@/components/portal/portal-nav";
import { IsAdminProvider } from "@/components/portal/staff-context";
import { AskProvider } from "@/components/portal/ask";
import { ActivityTracker } from "@/components/portal/activity-tracker";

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

  return (
    <div className="portal-text min-h-[calc(100vh-0px)] bg-paper-soft lg:grid lg:grid-cols-[16rem_1fr]">
      <Suspense fallback={<div className="lg:w-64" />}>
        <PortalNav
          isAdmin={session.isAdmin}
          isStaff={session.isStaff}
          clients={clients}
          defaultClientId={clients[0]?.id ?? null}
          userEmail={session.user.email ?? ""}
          roles={session.roles}
        />
      </Suspense>
      <div className="min-w-0">
        {mustChangePassword ? (
          <div className="border-b border-watch/30 bg-watch-tint px-5 py-3 sm:px-8">
            <p className="text-sm text-watch">
              You&apos;re signed in with a temporary password.{" "}
              <a
                href="/portal/account"
                className="font-semibold underline underline-offset-2"
              >
                Set your own password
              </a>{" "}
              to secure your account.
            </p>
          </div>
        ) : null}
        <IsAdminProvider value={session.isAdmin}>
          <AskProvider>{children}</AskProvider>
        </IsAdminProvider>
      </div>
      <Suspense fallback={null}>
        <ActivityTracker />
      </Suspense>
    </div>
  );
}
