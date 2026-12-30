import { redirect } from "next/navigation";
import { getSession, getActiveClient, sessionCan } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { PortalHeader, PortalShell, NoClientState } from "@/components/portal/ui";
import { openIntake } from "@/lib/gut-check-intake/service";
import { listsState } from "@/lib/operating/lists";
import { listOperating } from "@/lib/operating/service";
import { loadFinancialItems, periodsFrom } from "@/lib/financials/source";
import { buildScoreboard } from "@/lib/financials/scoreboard";
import { analyze } from "@/lib/financials/analysis";
import { canSeeNav } from "@/lib/permissions";
import { loadPortalHomeEngagement } from "@/lib/engagements/portal";
import {
  arizonaToday,
  EMPTY_HOME_ENGAGEMENT,
  type PortalHomeEngagement,
} from "@/lib/engagements/portal-model";
import { SoftNote } from "@/components/portal/home/section";
import { EngagementStrip } from "@/components/portal/home/engagement-strip";
import { CadenceSection } from "@/components/portal/home/cadence";
import { FixFirstCard, ComingCard, MarginHero, WaitingCard } from "@/components/portal/home/scoreboard";
import { ScoreTiles } from "@/components/portal/score-tiles";
import { DataSourceNote } from "@/components/portal/data-source-note";

const CARD_COLS: Record<number, string> = {
  1: "",
  2: "md:grid-cols-2",
  3: "lg:grid-cols-3",
};

export default async function PortalHome({
  searchParams,
}: {
  searchParams: Promise<{ client?: string }>;
}) {
  const { client: clientParam } = await searchParams;
  const session = await getSession();
  // Employees have no client data — their home is the CRM. (Admins keep /portal
  // for client oversight.)
  if (session?.isEmployee) redirect("/portal/crm");
  const activeClient = await getActiveClient(clientParam);

  if (!activeClient) {
    return (
      <PortalShell>
        <PortalHeader title="Welcome" />
        <div className="mt-8">
          <NoClientState isAdmin={Boolean(session?.isAdmin)} />
        </div>
      </PortalShell>
    );
  }

  // A Gut Check prospect starts on the page that gets them ready for their
  // review, until they say they're done. After that it's one card here.
  const canPrepare = session && !session.isAdmin && sessionCan(session, activeClient.id, "manage_users");
  const intake = canPrepare ? await openIntake(activeClient.id) : null;
  if (intake && !intake.owner_done_at) redirect(`/portal/get-started?client=${activeClient.id}`);

  const supabase = await createClient();
  // Overview is visible to every role, so the financial snapshot is gated
  // per-block rather than at the page. RLS would also withhold these rows, but
  // this page is the one place that reads financial tables without a page-level
  // guard — make the omission deliberate so a future switch to the service
  // role (the house pattern elsewhere) can't quietly start printing the P&L to
  // ops and marketing.
  // The engagement loader reads through its own RLS client with explicit
  // client_id filters; moving it to the service role requires a gate first.
  const canSeeFinancials = session ? sessionCan(session, activeClient.id, "financials") : false;
  const canSeeDocuments = session ? sessionCan(session, activeClient.id, "documents") : false;
  const canViewWorkspace = session
    ? canSeeNav("overview", session.roles[activeClient.id] ?? null, session.isAdmin)
    : false;
  const showStaffDetail = Boolean(session?.isAdmin);
  const today = arizonaToday();

  // Financials: live QuickBooks history when the client has it, else the
  // month-end uploads. Only loaded when this viewer can see financials (the
  // sessionCan check above is this page's inline gate).
  const [finSrc, engagementHome, systems, jobLists, leadLists] =
    await Promise.all([
      // Home has more on it than the numbers, so a failure here says so in place.
      canSeeFinancials
        ? loadFinancialItems(supabase, activeClient.id).catch((e) => {
            console.error("[portal-home] financials", e instanceof Error ? e.message : "failed");
            return null;
          })
        : Promise.resolve(null),
      canViewWorkspace
        ? loadPortalHomeEngagement(activeClient.id, { today, viewerIsAdmin: showStaffDetail }).catch(
            (): PortalHomeEngagement => ({ state: "unavailable", code: null })
          )
        : Promise.resolve<PortalHomeEngagement>(EMPTY_HOME_ENGAGEMENT),
      // Only for the link to the pipeline page, so a failure just leaves it out.
      canSeeFinancials ? listOperating(activeClient.id).catch(() => null) : Promise.resolve(null),
      canSeeFinancials ? listsState(activeClient.id, "jobber").catch(() => null) : Promise.resolve(null),
      canSeeFinancials ? listsState(activeClient.id, "gohighlevel").catch(() => null) : Promise.resolve(null),
    ]);

  const periods = finSrc ? periodsFrom(finSrc) : [];

  const hasData = periods.length > 0;
  const board = buildScoreboard(periods);
  const focus = analyze(periods)
    .filter((f) => f.severity !== "good")
    .slice(0, 2);

  const q = `?client=${activeClient.id}`;
  const finHref = `/portal/financials${q}`;
  const ready = engagementHome.state === "ready" ? engagementHome : null;
  const cards = (hasData ? 1 : 0) + (ready ? 2 : 0);
  const subtitle = board
    ? board.comparedWith
      ? `${board.period}, compared with ${board.comparedWith}`
      : board.period
    : canSeeFinancials
      ? "Your operating snapshot"
      : "Your engagement and documents";

  return (
    <PortalShell>
      <PortalHeader title={activeClient.name} subtitle={subtitle} />
      {finSrc ? <DataSourceNote src={finSrc} isAdmin={showStaffDetail} clientId={activeClient.id} /> : null}

      <div className="mt-6 space-y-4 sm:space-y-5">
        {intake ? (
          <SoftNote
            title="We're getting your Gut Check ready"
            body="Thanks for sharing your numbers. You can still connect or upload more before we talk."
            action={{ href: `/portal/get-started${q}`, label: "Add something" }}
          />
        ) : null}
        {systems?.some((s) => s.provider === "gohighlevel") ? (
          <SoftNote
            title="Your pipeline"
            body="New opportunities, win rate and open pipeline by month, from your CRM."
            action={{ href: `/portal/pipeline${q}`, label: "See your pipeline" }}
          />
        ) : null}
        {leadLists?.on ? (
          <SoftNote
            title="Leads"
            body="Where leads come from, where they stall, and which became quotes, from your CRM."
            action={{ href: `/portal/leads${q}`, label: "See your leads" }}
          />
        ) : null}
        {jobLists?.on ? (
          <SoftNote
            title="Quotes and jobs"
            body="Which quotes to chase, which jobs to schedule and bill, and who is closing, from Jobber."
            action={{ href: `/portal/jobs${q}`, label: "See the lists" }}
          />
        ) : null}
        {/* Financials capability only: periods is empty for everyone else. */}
        {board ? (
          <>
            <MarginHero board={board} driversHref={`/portal/fpa${q}`} />
            <ScoreTiles tiles={board.tiles} />
          </>
        ) : canSeeFinancials && !finSrc ? (
          <SoftNote
            title="Your numbers didn't load"
            body="Something went wrong on our side. Refresh the page to try again."
          />
        ) : canSeeFinancials ? (
          <SoftNote
            title={hasData ? `No profit and loss for ${periods[periods.length - 1].label} yet` : "No month-end numbers loaded yet"}
            body={
              showStaffDetail
                ? "Connect QuickBooks in Vantage settings, or load the month-end workbook on the Financials tab, to build the scoreboard."
                : "Your margin, cash and what to fix first will show here once your month-end numbers are loaded."
            }
            action={{ href: finHref, label: "Go to Financials" }}
          />
        ) : null}

        {cards > 0 ? (
          <div className={`grid gap-4 ${CARD_COLS[cards]}`}>
            {hasData ? <FixFirstCard findings={focus} measurable={board !== null && board.margin.tone !== "plain"} href={finHref} /> : null}
            {ready ? (
              <>
                <WaitingCard
                  cadence={ready.cadence}
                  failed={ready.failed.includes("onboarding")}
                  isStaff={showStaffDetail}
                  showItems={canSeeFinancials}
                  listHref={`/portal/onboarding${q}`}
                  documentsHref={canSeeDocuments ? `/portal/documents${q}` : null}
                />
                <ComingCard cadence={ready.cadence} isStaff={showStaffDetail} />
              </>
            ) : null}
          </div>
        ) : null}

        {/* The plan: which engagement, which phase, and staff's rung editor. */}
        <div id="plan" className="scroll-mt-20 space-y-8 pt-5">
          <EngagementStrip
            data={engagementHome}
            showStaffDetail={showStaffDetail}
            clientId={activeClient.id}
            clientName={activeClient.name}
          />
          {ready ? <CadenceSection cadence={ready.cadence} showStaffDetail={showStaffDetail} /> : null}
        </div>
      </div>
    </PortalShell>
  );
}
