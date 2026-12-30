import type { Metadata } from "next";
import { MeetingApp, type Entry } from "@/components/meet/meeting-app";
import { getSession } from "@/lib/auth";
import { canHost, findByCode, meetingsReady, nameOf } from "@/lib/meetings/service";
import { CODE_RE } from "@/lib/meetings/types";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Meeting" };

export default async function MeetPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  return <MeetingApp code={CODE_RE.test(code) ? code : ""} entry={await entryFor(code)} />;
}

/** A read and nothing else, so a link preview or mail scanner starts nothing. */
async function entryFor(code: string): Promise<Entry> {
  if (!CODE_RE.test(code) || !(await meetingsReady())) return { state: "unknown" };
  const [found, session] = await Promise.all([findByCode(code), getSession()]);
  if (!found) return { state: "unknown" };
  const m = found.meeting;
  if (m?.status === "ended" || m?.status === "cancelled") return { state: m.status };

  const host = session !== null && (m ? canHost(session, m) : session.isStaff && session.user.id === found.roomOwner);
  return {
    state: "open",
    host,
    // The title can name the other guest, so only a host sees it out here.
    title: host ? (m?.title ?? "Open meeting") : null,
    hostName: await nameOf(m?.host_id ?? found.roomOwner),
    myName: session?.profile?.full_name ?? "",
    asksAboutNotes: !m || !["off", "declined"].includes(m.transcription),
    clientMeeting: Boolean(m?.client_id),
  };
}
