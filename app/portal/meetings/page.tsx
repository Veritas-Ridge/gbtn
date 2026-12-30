import { getActiveClient, requireSession } from "@/lib/auth";
import { AllowanceForm, NewMeeting } from "@/components/portal/meetings/meetings-client";
import { MeetingList } from "@/components/portal/meetings/meeting-views";
import { EmptyState, NoClientState, PortalHeader, PortalShell } from "@/components/portal/ui";
import { allowance, canSetUpFor, listMeetings, meetingsReady } from "@/lib/meetings/service";
import { videoReady } from "@/lib/meetings/video";
import { site } from "@/lib/site";

export const maxDuration = 300;

/** A client's own meetings. Anyone there may host; only client admins see everyone's. */
export default async function MeetingsPage({ searchParams }: { searchParams: Promise<{ client?: string }> }) {
  const session = await requireSession();
  const { client: param } = await searchParams;
  const client = await getActiveClient(param);

  if (!client || !canSetUpFor(session, client.id)) {
    return (
      <PortalShell>
        <PortalHeader title="Meetings" />
        <div className="mt-8"><NoClientState isAdmin={session.isAdmin} /></div>
      </PortalShell>
    );
  }

  const ready = (await meetingsReady()) && (await videoReady());
  const [meetings, minutes] = ready
    ? await Promise.all([listMeetings(session, client.id), allowance(client.id)])
    : [[], { minutes: 0, used: 0 }];
  const on = ready && minutes.minutes > 0;
  const left = Math.max(0, minutes.minutes - minutes.used);

  return (
    <PortalShell>
      <PortalHeader
        title="Meetings"
        subtitle="Host your own video calls, or book time with us."
        actions={
          <div className="flex flex-wrap items-start gap-2 sm:justify-end">
            <a href={site.founder.calendly} target="_blank" rel="noopener noreferrer" className="btn btn-secondary">
              Book time with GBTN<span className="sr-only"> (opens in a new tab)</span>
            </a>
            {on && left > 0 ? <NewMeeting clientId={client.id} /> : null}
          </div>
        }
      />
      <div className="mt-6 flex flex-col gap-6">
        {ready && (on || session.isAdmin) ? (
          <div className="flex flex-wrap items-center gap-x-3 text-sm text-muted">
            <p>
              {minutes.used.toLocaleString("en-US")} of {minutes.minutes.toLocaleString("en-US")} minutes used this month, counting each person.
              {on && left === 0 ? " Ask GBTN to add more." : ""}
            </p>
            {session.isAdmin ? <AllowanceForm clientId={client.id} minutes={minutes.minutes} /> : null}
          </div>
        ) : null}
        {on || meetings.length ? (
          <MeetingList meetings={meetings} href={(id) => `/portal/meetings/${id}?client=${client.id}`} />
        ) : (
          <EmptyState title="Meetings aren't switched on" body="Ask GBTN if you'd like to host video calls here." />
        )}
      </div>
    </PortalShell>
  );
}
