import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { requireStaff } from "@/lib/auth";
import { MeetingRecord } from "@/components/portal/meetings/meeting-views";
import { PortalHeader, PortalShell } from "@/components/portal/ui";
import { canReadTranscript, meetingFor, meetingsReady, transcriptOf, whoCame } from "@/lib/meetings/service";

/** The Write the notes button waits for the AI. */
export const maxDuration = 300;

export default async function CrmMeetingPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await requireStaff();
  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success || !(await meetingsReady())) notFound();
  const m = await meetingFor(session, id);
  if (!m || m.client_id) notFound();
  const full = canReadTranscript(session, m);
  const [people, lines] = await Promise.all([whoCame(m.id), full ? transcriptOf(m.id) : null]);

  return (
    <PortalShell>
      <PortalHeader
        title={m.title}
        actions={
          <>
            {m.contact_id ? <Link href={`/portal/crm/contacts/${m.contact_id}`} className="btn btn-secondary">Open contact</Link> : null}
            <Link href="/portal/crm/meetings" className="btn btn-secondary">All meetings</Link>
          </>
        }
      />
      <div className="mt-6">
        <MeetingRecord meeting={m} people={people} lines={lines} canDelete={full} />
      </div>
    </PortalShell>
  );
}
