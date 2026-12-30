import Link from "next/link";
import { requireStaff } from "@/lib/auth";
import { CrmNav } from "@/components/portal/crm/crm-nav";
import { CopyLink, NewMeeting } from "@/components/portal/meetings/meetings-client";
import { MeetingList, meetUrl } from "@/components/portal/meetings/meeting-views";
import { EmptyState, PortalHeader, PortalShell } from "@/components/portal/ui";
import { listMeetings, meetingsReady, myRoomCode } from "@/lib/meetings/service";
import { videoReady } from "@/lib/meetings/video";

export const maxDuration = 300;

/** GBTN's own meetings. A client's are in their portal, never here. */
export default async function CrmMeetingsPage() {
  const session = await requireStaff();
  const [ready, video] = await Promise.all([meetingsReady(), videoReady()]);
  const [meetings, room] = ready ? await Promise.all([listMeetings(session, null), myRoomCode(session)]) : [[], ""];

  return (
    <PortalShell wide>
      <PortalHeader title="Meetings" subtitle="Video calls in the browser. Guests need only the link." actions={ready && video ? <NewMeeting clientId={null} /> : null} />
      <CrmNav />
      <div className="mt-6 flex flex-col gap-8">
        {!ready ? (
          <EmptyState title="Not switched on yet" body="Migration 0052 has to be run before meetings show here." />
        ) : (
          <>
            {video ? (
              <section className="flex flex-col gap-3 rounded-2xl border border-line bg-white p-5 ring-soft sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0 text-sm">
                  <h2 className="text-base font-bold text-ink">Your link</h2>
                  <p className="mt-1 text-muted">It never changes. It opens your booked call, or a new meeting when nothing is booked. Paste it into Calendly as the location.</p>
                </div>
                <CopyLink url={meetUrl(room)} label="Copy your link" />
              </section>
            ) : (
              <EmptyState title="Video isn't connected" body={session.isAdmin ? "Add a Twilio API key in Settings to start meetings." : "Ask an admin to add the Twilio API key in Settings."} />
            )}
            {!video && session.isAdmin ? <Link href="/portal/crm/settings" className="btn btn-primary self-start">Open Settings</Link> : null}
            {video || meetings.length ? <MeetingList meetings={meetings} href={(id) => `/portal/crm/meetings/${id}`} /> : null}
          </>
        )}
      </div>
    </PortalShell>
  );
}
