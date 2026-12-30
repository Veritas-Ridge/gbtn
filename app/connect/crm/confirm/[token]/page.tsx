import { PasswordForm } from "@/components/portal/crm-connect-forms";
import { openSignup } from "@/lib/operating/crm-install";

export const dynamic = "force-dynamic";

export default async function ConfirmPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const found = await openSignup(token);
  return found ? (
    <>
      <h1 className="text-2xl font-bold tracking-tight text-ink">Choose a password</h1>
      <p className="mb-6 mt-2 text-sm text-muted">This confirms your email. You&apos;ll sign in to Vantage with {found.email}.</p>
      <PasswordForm token={token} email={found.email} />
    </>
  ) : (
    <>
      <h1 className="text-2xl font-bold tracking-tight text-ink">This link isn&apos;t active</h1>
      <p className="mt-2 text-sm text-muted">It may have expired or already been used. If you&apos;ve set your password, go back to the browser where you started and sign in.</p>
      <a href="/connect/crm" className="btn btn-secondary mt-6 w-full">Back to Connect</a>
    </>
  );
}
