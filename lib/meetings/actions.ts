"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireSession, type SessionContext } from "@/lib/auth";
import type { ActionResult } from "@/lib/crm/types";
import { buildNotes } from "./notes";
import { cancelMeeting, createMeeting, deleteRecord, meetingFor, MeetingError, setAllowance } from "./service";
import type { Meeting } from "./types";

// What the meeting pages can change. The service decides who may do it; every
// action here goes through createMeeting()'s check or meetingFor().

async function run<T>(fn: (session: SessionContext) => Promise<ActionResult<T>>): Promise<ActionResult<T>> {
  const session = await requireSession();
  try {
    const out = await fn(session);
    revalidatePath("/portal/crm/meetings", "layout");
    revalidatePath("/portal/meetings", "layout");
    return out;
  } catch (e) {
    if (e instanceof MeetingError) return { ok: false, error: e.message };
    console.error("[meetings]", e instanceof Error ? e.message : "failed");
    return { ok: false, error: "That didn't work. Refresh and try again." };
  }
}

const withMeeting = (id: string, fn: (m: Meeting, s: SessionContext) => Promise<ActionResult>) =>
  run(async (session) => {
    const m = z.string().uuid().safeParse(id).success ? await meetingFor(session, id) : null;
    return m ? fn(m, session) : { ok: false, error: "Meeting not found." };
  });

const newMeeting = z.object({
  clientId: z.string().uuid().nullable(),
  title: z.string().trim().min(1, "Give it a name.").max(160),
  startsAt: z.string().datetime({ message: "Pick a date and time." }),
  minutes: z.number().int().min(5).max(240),
  notes: z.boolean(),
  guestEmail: z.union([z.literal(""), z.string().trim().email("That email doesn't look right.")]).optional(),
});

export async function newMeetingAction(input: z.input<typeof newMeeting>): Promise<ActionResult<{ code: string }>> {
  return run(async (session) => {
    const v = newMeeting.safeParse(input);
    if (!v.success) return { ok: false, error: v.error.issues[0]?.message ?? "Check the form." };
    const m = await createMeeting(session, { ...v.data, guestEmail: v.data.guestEmail || undefined });
    return { ok: true, data: { code: m.code } };
  });
}

export async function cancelMeetingAction(id: string): Promise<ActionResult> {
  return withMeeting(id, async (m) => {
    await cancelMeeting(m);
    return { ok: true };
  });
}

export async function writeNotesAction(id: string): Promise<ActionResult> {
  return withMeeting(id, async (m) => {
    const why = await buildNotes(m.id);
    return why ? { ok: false, error: why } : { ok: true };
  });
}

/** Whoever hosted it, that client's admins, or a GBTN admin. */
export async function deleteRecordAction(id: string): Promise<ActionResult> {
  return withMeeting(id, async (m, s) => {
    if (!m.client_id && !s.isAdmin && m.host_id !== s.user.id) {
      return { ok: false, error: "Only the host or an admin can delete this." };
    }
    await deleteRecord(m);
    return { ok: true };
  });
}

/** GBTN pays for the minutes, so only GBTN sets how many. */
export async function setAllowanceAction(clientId: string, minutes: number): Promise<ActionResult> {
  return run(async (session) => {
    if (!session.isAdmin) return { ok: false, error: "Only GBTN can change this." };
    const v = z.object({ c: z.string().uuid(), m: z.number().int().min(0).max(100_000) }).safeParse({ c: clientId, m: minutes });
    if (!v.success) return { ok: false, error: "Enter a whole number of minutes." };
    await setAllowance(v.data.c, v.data.m);
    return { ok: true };
  });
}
