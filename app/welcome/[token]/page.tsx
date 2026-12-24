import Link from "next/link";
import { WelcomeForm } from "@/components/portal/welcome-form";
import { openInvite } from "@/lib/portal-invites/service";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

export default async function WelcomePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  let invite: Awaited<ReturnType<typeof openInvite>> = null;
  let failed = false;
  try {
    invite = await openInvite(createAdminClient(), token);
  } catch {
    failed = true;
  }
  return (
    <div className="rounded-2xl border border-line bg-white p-6 ring-soft sm:p-8">
      {invite ? (
        <>
          <h1 className="text-2xl font-bold tracking-tight text-ink">Welcome, {invite.name.split(" ")[0]}</h1>
          <p className="mb-6 mt-2 text-sm text-muted">Choose a password to open the client portal for {invite.company}. You&apos;ll sign in with {invite.email}.</p>
          <WelcomeForm token={token} email={invite.email} />
        </>
      ) : (
        <>
          <h1 className="text-2xl font-bold tracking-tight text-ink">{failed ? "This didn't load" : "This link isn't active"}</h1>
          <p className="mt-2 text-sm text-muted">
            {failed ? "Refresh the page in a minute." : "It may have expired or already been used. If you've set your password, sign in. Otherwise ask GBTN for a new link."}
          </p>
          <Link href="/login" className="mt-5 inline-flex rounded-xl bg-ink px-4 py-2 text-sm font-semibold text-white hover:bg-ink/90">Sign in</Link>
        </>
      )}
    </div>
  );
}
