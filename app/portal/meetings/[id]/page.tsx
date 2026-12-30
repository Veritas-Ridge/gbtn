import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { requireSession } from "@/lib/auth";
import { MeetingRecord } from "@/components/portal/meetings/meeting-views";
import { PortalHeader, PortalShell } from "@/components/portal/ui";
import { meetingFor, meetingsReady, transcriptOf, whoCame } from "@/lib/meetings/service";

/** The Write the notes button waits for the AI. */
export const maxDuration = 300;

export default async function MeetingPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await requireSession();
  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success || !(await meetingsReady())) notFound();
  // Null unless they hosted it, run this client's account, or are a GBTN admin.
  const m = await meetingFor(session, id);
  if (!m?.client_id) notFound();
  const [people, lines] = await Promise.all([whoCame(m.id), transcriptOf(m.id)]);

  return (
    <PortalShell>
      <PortalHeader title={m.title} actions={<Link href={`/portal/meetings?client=${m.client_id}`} className="btn btn-secondary">All meetings</Link>} />
      <div className="mt-6">
        <MeetingRecord meeting={m} people={people} lines={lines} canDelete />
      </div>
    </PortalShell>
  );
}
