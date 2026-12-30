import { cookies } from "next/headers";
import Link from "next/link";
import { FinishForm, SignupForm } from "@/components/portal/crm-connect-forms";
import { getAccessibleClients, getSession, sessionCan } from "@/lib/auth";
import { crmAppReady } from "@/lib/operating/crm-app";
import { CLAIM_COOKIE, isTheirs, openPending } from "@/lib/operating/crm-install";

export const dynamic = "force-dynamic";
// Confirming does the first read before it answers.
export const maxDuration = 300;

const PROBLEMS: Record<string, string> = {
  expired: "That sign in expired or didn't start in this browser. Start again below.",
  cancelled: "The sign in was cancelled. Nothing changed.",
  one_location: "Choose one account, not several. Start again and pick the one you want to see.",
  not_ready: "Connecting isn't switched on yet. Try again soon, or email us.",
  taken: "This account is already connected to a workspace you can't open, so nothing was changed.",
  error: "Your CRM didn't complete the sign in. Start again below.",
};
const SIGN_IN = "/login?redirect=%2Fconnect%2Fcrm";

const Title = ({ children }: { children: React.ReactNode }) => <h1 className="text-2xl font-bold tracking-tight text-ink">{children}</h1>;
const Text = ({ children }: { children: React.ReactNode }) => <p className="mt-2 text-sm text-muted">{children}</p>;

/**
 * Where an install is finished, and where one can be started from our own site.
 * The claim cookie decides whether anything is waiting, and nobody who lacks it
 * learns that there is.
 */
export default async function ConnectCrmPage({ searchParams }: { searchParams: Promise<{ problem?: string }> }) {
  const { problem } = await searchParams;
  const pending = await openPending((await cookies()).get(CLAIM_COOKIE)?.value);

  if (!pending) {
    if (problem === "other_browser") {
      return (
        <>
          <Title>Your login is ready</Title>
          <Text>Now go back to the browser where you started and sign in there. Your connection is waiting for you, for up to an hour from when you installed.</Text>
        </>
      );
    }
    const ready = await crmAppReady();
    return (
      <>
        <Title>See your pipeline beside your books</Title>
        <Text>
          Connect your CRM and Vantage shows new opportunities, win rate and open pipeline by month. We can&apos;t change
          your opportunities or contacts. Only monthly totals are kept, with no names, unless your company&apos;s admin
          turns on lead lists. Those keep lead names so someone can follow up, and turning them off deletes them.
        </Text>
        {problem && Object.hasOwn(PROBLEMS, problem) ? <p role="status" className="mt-4 rounded-xl border border-watch/30 bg-watch-tint px-4 py-3 text-sm text-watch">{PROBLEMS[problem]}</p> : null}
        {ready ? <a href="/api/operating/crm/connect" className="btn btn-primary mt-6 w-full">Connect your CRM</a> : problem ? null : <Text>{PROBLEMS.not_ready}</Text>}
        <p className="mt-4 text-sm text-muted">Works with CRMs that run on LeadConnector. You&apos;ll choose one account. Vantage is not affiliated with or endorsed by your CRM&apos;s provider.</p>
      </>
    );
  }

  const session = await getSession();
  const what = pending.locationName ?? `account ${pending.locationId}`;

  if (!session) {
    return pending.loginMade || pending.userId ? (
      <>
        <Title>Sign in to finish</Title>
        <Text>{what} is ready to connect. Sign in and we&apos;ll ask you to confirm.</Text>
        <Link href={SIGN_IN} className="btn btn-primary mt-6 w-full">Sign in</Link>
      </>
    ) : (
      <>
        <Title>Almost there</Title>
        <p className="mb-6 mt-2 text-sm text-muted">{what} is ready to connect. Create your Vantage login, and we&apos;ll email you a link to confirm it&apos;s you.</p>
        <SignupForm />
        <p className="mt-5 border-t border-line pt-5 text-sm text-muted">
          Already have a login, or just confirmed your email? <Link href={SIGN_IN} className="font-semibold text-brand-700 underline underline-offset-2">Sign in</Link>
        </p>
      </>
    );
  }

  if (session.isEmployee || !isTheirs(pending, session.user.id)) {
    return (
      <>
        <Title>This isn&apos;t your connection</Title>
        <Text>You&apos;re signed in as {session.user.email}, and someone else started this one. Sign in as them, or start your own.</Text>
        <a href="/api/operating/crm/connect" className="btn btn-secondary mt-6 w-full">Start my own</a>
      </>
    );
  }

  const workspaces = (await getAccessibleClients()).filter((c) => sessionCan(session, c.id, "manage_users")).map((c) => ({ id: c.id, name: c.name }));
  return (
    <>
      <Title>Connect {what}?</Title>
      <p className="mb-6 mt-2 text-sm text-muted">
        You&apos;re signed in as {session.user.email}. Only continue if this is your account. Everyone with access to the
        workspace&apos;s financials will see its pipeline totals, and AI may use those totals to help draft financial summaries.
      </p>
      <FinishForm workspaces={workspaces} company={pending.signupCompany ?? ""} />
    </>
  );
}
