import "server-only";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { after } from "next/server";
import type { SessionContext } from "@/lib/auth";
import { findContactByEmail } from "@/lib/crm/service";
import { createAdminClient } from "@/lib/supabase/admin";
import { everyRow, loaded } from "@/lib/supabase/read";
import { buildNotes } from "./notes";
import {
  CODE_RE,
  DEFAULT_CLIENT_MINUTES,
  MAX_NAME,
  type Line,
  type Meeting,
  type Pass,
  type PersonStatus,
  type RoomState,
  type Transcription,
} from "./types";
import { closeRoom, dropPerson, openRoom, roomIsOpen, roomToken, startTranscription, stopTranscription } from "./video";

// Meetings: who may see them, who gets let in, and when the transcript runs.
//
// Everything here uses the service role, so the checks in this file are the
// boundary. A signed-in person is checked with canHost(). Everyone inside a
// meeting is checked with their pass (person id plus secret) by personFrom().

const MIN = 60_000;
/** A knock nobody has heard from in this long has closed the page. Browsers slow
 *  a hidden tab to about one check a minute, so it has to be longer than that. */
const WAITING_FOR = 90_000;
/** No start request is still on its way after this. */
const START_SETTLED = MIN;
/** Time for a host's browser to send the last words before the notes are written. */
const LAST_WORDS = 8_000;
const MAX_WAITING = 20;
const MAX_KNOCKS_PER_HOUR = 200;

/** Something the person can be told, as opposed to a fault. */
export class MeetingError extends Error {}

type Person = {
  id: string;
  meeting_id: string;
  user_id: string | null;
  name: string;
  role: "host" | "guest";
  status: PersonStatus;
  consent: boolean | null;
  secret_hash: string;
  seen_at: string;
};

const db = () => createAdminClient();
const hash = (s: string) => createHash("sha256").update(s, "utf8").digest("hex");
const newCode = () => randomBytes(16).toString("base64url");

// ── Who may do what ──────────────────────────────────────────────────────────

/**
 * GBTN's own meetings: any GBTN staff. A client's meeting: whoever set it up,
 * that client's admins, and GBTN platform admins. Their other people don't see
 * it, since what's said may be financial and roles there may not allow that.
 */
export function canHost(session: SessionContext, m: Pick<Meeting, "client_id" | "host_id">): boolean {
  if (!m.client_id) return session.isStaff;
  if (session.isAdmin) return true;
  const role = session.roles[m.client_id];
  return Boolean(role) && (role === "admin" || m.host_id === session.user.id);
}

/** Word for word is narrower than the notes: the host, and admins. */
export function canReadTranscript(session: SessionContext, m: Meeting): boolean {
  return canHost(session, m) && (Boolean(m.client_id) || session.isAdmin || m.host_id === session.user.id);
}

/** Any role at the client may set one up. */
export function canSetUpFor(session: SessionContext, clientId: string | null): boolean {
  return clientId ? session.isAdmin || Boolean(session.roles[clientId]) : session.isStaff;
}

// ── Reading ──────────────────────────────────────────────────────────────────

/** False until migration 0052 has been run. */
export async function meetingsReady(): Promise<boolean> {
  const { error } = await db().from("meetings").select("id").limit(1);
  if (!error) return true;
  if (error.code === "42P01" || error.code === "PGRST205") return false;
  throw new Error(`Couldn't load meetings: ${error.code} ${error.message}`);
}

export async function listMeetings(session: SessionContext, clientId: string | null): Promise<Meeting[]> {
  if (!canSetUpFor(session, clientId)) throw new MeetingError("You don't have access to this.");
  let q = db().from("meetings").select("*").order("starts_at", { ascending: false }).limit(100);
  q = clientId ? q.eq("client_id", clientId) : q.is("client_id", null);
  // Narrow in the query as well, so the newest 100 are 100 they can open.
  if (clientId && !session.isAdmin && session.roles[clientId] !== "admin") q = q.eq("host_id", session.user.id);
  const rows = (loaded("meetings", await q).data ?? []) as Meeting[];
  // Twilio doesn't retry a callback, so a missed goodbye is caught here.
  for (const m of rows.filter(lost).slice(0, 3)) after(() => closeIfOver(m));
  return rows.filter((m) => canHost(session, m));
}

const lost = (m: Meeting) =>
  m.status === "live" && Boolean(m.room_sid) && Date.now() - Date.parse(m.started_at ?? m.created_at) > 10 * MIN;

async function closeIfOver(m: Meeting): Promise<void> {
  try {
    if (m.room_sid && !(await roomIsOpen(m.room_sid))) await finish(m.id);
  } catch (e) {
    console.error("[meetings] could not check a room:", e instanceof Error ? e.message : "failed");
  }
}

async function meetingById(id: string): Promise<Meeting | null> {
  return loaded("the meeting", await db().from("meetings").select("*").eq("id", id).maybeSingle()).data as Meeting | null;
}

/** A meeting this person may open in the portal, or null. */
export async function meetingFor(session: SessionContext, id: string): Promise<Meeting | null> {
  const m = await meetingById(id);
  return m && canHost(session, m) ? m : null;
}

export type SaidLine = { id: number; name: string; at: string; text: string };

export async function transcriptOf(meetingId: string): Promise<SaidLine[]> {
  type Row = { id: number; said_at: string; body: string; meeting_people: { name: string } | null };
  const rows = await everyRow<Row>("the transcript", (from, to) =>
    db()
      .from("meeting_lines")
      .select("id, said_at, body, meeting_people(name)")
      .eq("meeting_id", meetingId)
      .order("said_at")
      .order("id")
      .range(from, to)
      .returns<Row[]>()
  );
  return rows.map((r) => ({ id: r.id, name: r.meeting_people?.name ?? "Someone", at: r.said_at, text: r.body }));
}

export async function whoCame(meetingId: string): Promise<string[]> {
  const { data } = loaded(
    "who came",
    await db().from("meeting_people").select("name").eq("meeting_id", meetingId).eq("status", "admitted").order("created_at")
  );
  return [...new Set((data ?? []).map((p) => p.name as string))];
}

// ── The monthly allowance ────────────────────────────────────────────────────

export async function allowance(clientId: string): Promise<{ minutes: number; used: number }> {
  // The month turns over at midnight in Arizona, which never changes its clocks.
  const az = new Date(Date.now() - 7 * 60 * MIN);
  const since = new Date(Date.UTC(az.getUTCFullYear(), az.getUTCMonth(), 1, 7)).toISOString();
  const [client, limit, used] = await Promise.all([
    db().from("clients").select("status").eq("id", clientId).maybeSingle(),
    db().from("meeting_allowances").select("minutes").eq("client_id", clientId).maybeSingle(),
    db().rpc("meeting_seconds_used", { p_client: clientId, p_since: since }),
  ]);
  // Anyone can become a prospect through the website, so theirs starts at none.
  const start = loaded("the client", client).data?.status === "prospect" ? 0 : DEFAULT_CLIENT_MINUTES;
  return {
    minutes: (loaded("the allowance", limit).data?.minutes as number | undefined) ?? start,
    used: Math.ceil(Number(loaded("minutes used", used).data ?? 0) / 60),
  };
}

export async function setAllowance(clientId: string, minutes: number): Promise<void> {
  loaded(
    "the allowance",
    await db().from("meeting_allowances").upsert({ client_id: clientId, minutes, updated_at: new Date().toISOString() })
  );
}

/** Stops new people coming in once it's used up. A call already going carries on. */
async function assertMinutesLeft(m: Meeting): Promise<void> {
  if (!m.client_id) return;
  const a = await allowance(m.client_id);
  if (a.used >= a.minutes) throw new MeetingError("This month's meeting minutes are used up. Ask GBTN to add more.");
}

// ── Setting up ───────────────────────────────────────────────────────────────

export async function createMeeting(
  session: SessionContext,
  input: { clientId: string | null; title: string; startsAt: string; minutes: number; notes: boolean; guestEmail?: string; viaLink?: boolean }
): Promise<Meeting> {
  if (!canSetUpFor(session, input.clientId)) throw new MeetingError("You don't have access to this.");
  const contact = !input.clientId && input.guestEmail ? await findContactByEmail(db(), input.guestEmail) : null;
  if (!input.clientId && input.guestEmail && !contact) {
    throw new MeetingError("Nobody in your contacts has that email. Add them first, or leave it blank.");
  }
  const { data } = loaded(
    "the new meeting",
    await db()
      .from("meetings")
      .insert({
        code: newCode(),
        title: input.title,
        client_id: input.clientId,
        host_id: session.user.id,
        starts_at: input.startsAt,
        minutes: input.minutes,
        transcription: input.notes ? "waiting" : "off",
        via_link: input.viaLink ?? false,
        contact_id: contact?.id ?? null,
        company_id: contact?.company_id ?? null,
      })
      .select("*")
      .single()
  );
  return data as Meeting;
}

export async function cancelMeeting(m: Meeting): Promise<void> {
  const { data } = loaded(
    "the meeting",
    await db().from("meetings").update({ status: "cancelled" }).eq("id", m.id).eq("status", "scheduled").select("id")
  );
  if (!data?.length) throw new MeetingError("This meeting has already started or ended.");
}

/** Removes the words and the notes. The meeting itself stays on the list. */
export async function deleteRecord(m: Meeting): Promise<void> {
  if (m.status === "live") throw new MeetingError("End the meeting first.");
  const building = m.notes_status === "building" && Date.now() - Date.parse(m.notes_started_at ?? m.created_at) < 10 * MIN;
  if (building) throw new MeetingError("The notes are being written. Try again in a minute.");
  loaded("the transcript", await db().from("meeting_lines").delete().eq("meeting_id", m.id));
  if (m.activity_id) {
    loaded("the timeline note", await db().from("crm_activities").delete().eq("id", m.activity_id));
  }
  loaded(
    "the notes",
    await db()
      .from("meetings")
      .update({ notes: null, notes_status: "none", notes_error: null, activity_id: null })
      .eq("id", m.id)
  );
}

/** This person's lasting link, made the first time it's asked for. Staff only. */
export async function myRoomCode(session: SessionContext): Promise<string> {
  if (!session.isStaff) throw new MeetingError("You don't have access to this.");
  const rooms = () => db().from("meeting_rooms");
  const found = loaded("your link", await rooms().select("code").eq("user_id", session.user.id).maybeSingle()).data;
  if (found) return found.code as string;
  const made = loaded(
    "your link",
    await rooms()
      .upsert({ user_id: session.user.id, code: newCode() }, { onConflict: "user_id", ignoreDuplicates: true })
      .select("code")
      .maybeSingle()
  ).data;
  if (made) return made.code as string;
  // Another tab made it first. The columns differ from the read above on
  // purpose: while a page renders, React answers a repeated GET from memory.
  const { data } = loaded("your link", await rooms().select("code, user_id").eq("user_id", session.user.id).single());
  return data!.code as string;
}

export async function nameOf(userId: string | null): Promise<string | null> {
  if (!userId) return null;
  const { data } = loaded("the host", await db().from("profiles").select("full_name").eq("id", userId).maybeSingle());
  return (data?.full_name as string | null)?.trim() || null;
}

// ── Links ────────────────────────────────────────────────────────────────────

type Found = { meeting: Meeting | null; roomOwner: string | null };

/** What a link leads to right now. Null when it isn't one of ours. */
export async function findByCode(code: string): Promise<Found | null> {
  if (!CODE_RE.test(code)) return null;
  const one = loaded("the meeting", await db().from("meetings").select("*").eq("code", code).maybeSingle()).data;
  if (one) return { meeting: one as Meeting, roomOwner: null };
  const room = loaded("the meeting", await db().from("meeting_rooms").select("user_id").eq("code", code).maybeSingle()).data;
  if (!room) return null;
  const owner = room.user_id as string;
  return { meeting: await currentFor(owner), roomOwner: owner };
}

/**
 * Which of a host's meetings their lasting link means at this moment. With two
 * back to back, the later one wins from ten minutes before it starts, so an
 * early guest never lands in the call before theirs. Meetings made with the
 * Start or Schedule button have their own links and never take this one over.
 */
async function currentFor(ownerId: string): Promise<Meeting | null> {
  const now = Date.now();
  const { data } = loaded(
    "the meeting",
    await db()
      .from("meetings")
      .select("*")
      .eq("host_id", ownerId)
      .is("client_id", null)
      .or("booking_uri.not.is.null,via_link.eq.true")
      .in("status", ["scheduled", "live"])
      .gte("starts_at", new Date(now - 6 * 60 * MIN).toISOString())
      .lte("starts_at", new Date(now + 60 * MIN).toISOString())
      .order("starts_at", { ascending: false })
  );
  const rows = (data ?? []) as Meeting[];
  const due = rows.find(
    (m) =>
      Date.parse(m.starts_at) <= now + 10 * MIN &&
      (m.status === "live" || Date.parse(m.starts_at) + (m.minutes + 30) * MIN >= now)
  );
  // Nothing due yet: the soonest one in the next hour.
  return due ?? rows.filter((m) => Date.parse(m.starts_at) > now).at(-1) ?? null;
}

// ── Coming in ────────────────────────────────────────────────────────────────

export async function knock(
  session: SessionContext | null,
  input: { code: string; name: string; consent: boolean; pass?: Pass }
): Promise<Pass> {
  const found = await findByCode(input.code);
  if (!found) throw new MeetingError("This link doesn't lead to a meeting. Check it with your host.");
  let m = found.meeting;
  if (!m && session?.isStaff && session.user.id === found.roomOwner) {
    m = await createMeeting(session, {
      clientId: null,
      title: "Open meeting",
      startsAt: new Date().toISOString(),
      minutes: 60,
      notes: true,
      viaLink: true,
    });
  }
  if (!m) throw new MeetingError("Your host hasn't started a meeting yet. Try again in a moment.");
  if (m.status === "cancelled") throw new MeetingError("This meeting was cancelled.");
  if (m.status === "ended") throw new MeetingError("This meeting has ended.");

  const host = session !== null && canHost(session, m);
  const name = input.name.replace(/[\u0000-\u001f\u007f]+/g, " ").trim().slice(0, MAX_NAME);
  if (!name) throw new MeetingError("Enter your name.");
  const consent = m.transcription === "off" ? null : input.consent;

  // Back after a reload. Only for the meeting this link means now.
  const back = input.pass ? await returning(input.pass, m, host, consent) : null;
  if (back) {
    if (host) await start(m);
    else if (back.status === "admitted" && m.room_sid && !(await roomIsOpen(m.room_sid))) {
      await finish(m.id);
      throw new MeetingError("This meeting has ended.");
    }
    return input.pass!;
  }

  if (host) {
    await assertMinutesLeft(m);
    m = await start(m);
    // Before they get in, so nothing they say is ever transcribed.
    if (consent === false) await decline(m);
  } else {
    await assertRoomToWait(m.id);
  }

  const secret = randomBytes(32).toString("base64url");
  const { data } = loaded(
    "your place",
    await db()
      .from("meeting_people")
      .insert({
        meeting_id: m.id,
        user_id: session?.user.id ?? null,
        name,
        role: host ? "host" : "guest",
        status: host ? "admitted" : "waiting",
        consent,
        secret_hash: hash(secret),
      })
      .select("id")
      .single()
  );
  if (host) await startTranscriptIfAgreed(m.id);
  return { person: data!.id as string, secret };
}

/** Their earlier place, if it's in this meeting and their answer on notes hasn't changed. */
async function returning(pass: Pass, m: Meeting, host: boolean, consent: boolean | null): Promise<Person | null> {
  const who = await personFrom(pass).catch((e) => {
    if (e instanceof MeetingError) return null;
    throw e;
  });
  const p = who?.person;
  if (!p || p.meeting_id !== m.id || p.role !== (host ? "host" : "guest")) return null;
  if (p.status !== "waiting" && p.status !== "admitted") return null;
  // Once notes are off for good the question isn't asked again.
  return m.transcription === "declined" || p.consent === consent ? p : null;
}

async function assertRoomToWait(meetingId: string): Promise<void> {
  const count = () => db().from("meeting_people").select("id", { count: "exact", head: true }).eq("meeting_id", meetingId);
  const [waiting, lately] = await Promise.all([
    count().eq("status", "waiting").gte("seen_at", new Date(Date.now() - WAITING_FOR).toISOString()),
    count().gte("created_at", new Date(Date.now() - 60 * MIN).toISOString()),
  ]);
  if ((loaded("the waiting room", waiting).count ?? 0) >= MAX_WAITING || (loaded("the waiting room", lately).count ?? 0) >= MAX_KNOCKS_PER_HOUR) {
    throw new MeetingError("The waiting room is full. Try again in a few minutes.");
  }
}

async function start(m: Meeting): Promise<Meeting> {
  if (m.status === "live" && m.room_sid && (await roomIsOpen(m.room_sid))) return m;
  // Its room closed after everyone left. That meeting is over, unless it was
  // only opened early.
  if (m.status === "live" && m.room_sid) {
    await finish(m.id);
    const now = await meetingById(m.id);
    if (now?.status !== "scheduled") throw new MeetingError("This meeting has ended. Try again to start a new one.");
    m = now;
  }
  const sid = await openRoom(m.id, m.client_id ? 12 : 25);
  const { data } = loaded(
    "the meeting",
    await db()
      .from("meetings")
      .update({ status: "live", room_sid: sid, started_at: m.started_at ?? new Date().toISOString() })
      .eq("id", m.id)
      .in("status", ["scheduled", "live"])
      .select("*")
      .maybeSingle()
  );
  if (!data) {
    await closeRoom(sid);
    throw new MeetingError("This meeting was cancelled.");
  }
  return data as Meeting;
}

/** The person holding this pass, or a refusal. */
export async function personFrom(pass: Pass): Promise<{ person: Person; meeting: Meeting }> {
  const { data } = loaded("your place", await db().from("meeting_people").select("*").eq("id", pass.person).maybeSingle());
  const person = data as Person | null;
  const given = Buffer.from(hash(pass.secret));
  if (!person || !timingSafeEqual(given, Buffer.from(person.secret_hash))) throw new MeetingError("Join the meeting again.");
  const meeting = await meetingById(person.meeting_id);
  if (!meeting) throw new MeetingError("This meeting is gone.");
  return { person, meeting };
}

export async function hostFrom(pass: Pass): Promise<{ person: Person; meeting: Meeting }> {
  const who = await personFrom(pass);
  if (who.person.role !== "host" || who.person.status !== "admitted") throw new MeetingError("Only a host can do that.");
  return who;
}

export async function roomState(pass: Pass, wantToken: boolean): Promise<RoomState> {
  const { person, meeting } = await personFrom(pass);
  if (Date.now() - Date.parse(person.seen_at) > 8_000) {
    await db().from("meeting_people").update({ seen_at: new Date().toISOString() }).eq("id", person.id);
  }
  const inside = person.status === "admitted";
  const state: RoomState = {
    me: { status: person.status, role: person.role },
    meeting: {
      // The title can name the other guest, so it waits until they're let in.
      title: inside ? meeting.title : "",
      status: meeting.status,
      transcription: meeting.transcription,
    },
    people: [],
    waiting: [],
  };
  if (!inside || meeting.status !== "live") return state;

  const { data } = loaded(
    "who's here",
    await db()
      .from("meeting_people")
      .select("id, name, role, status, consent, seen_at")
      .eq("meeting_id", meeting.id)
      .in("status", ["admitted", "waiting"])
      .order("created_at")
  );
  for (const p of (data ?? []) as Person[]) {
    if (p.status === "admitted") state.people.push({ id: p.id, name: p.name, host: p.role === "host" });
    else if (person.role === "host" && Date.now() - Date.parse(p.seen_at) < WAITING_FOR) {
      state.waiting.push({ id: p.id, name: p.name, declined: p.consent === false });
    }
  }
  if (wantToken && meeting.room_sid) {
    state.join = { token: await roomToken(meeting.room_sid, person.id), room: meeting.room_sid };
  }
  return state;
}

// ── What a host can do ───────────────────────────────────────────────────────

async function guestIn(meetingId: string, personId: string): Promise<Person> {
  const { data } = loaded(
    "that person",
    await db().from("meeting_people").select("*").eq("id", personId).eq("meeting_id", meetingId).maybeSingle()
  );
  if (!data) throw new MeetingError("They're no longer here.");
  return data as Person;
}

const setStatus = async (p: Person, to: PersonStatus) =>
  loaded("that person", await db().from("meeting_people").update({ status: to }).eq("id", p.id).eq("status", p.status));

export async function admit(meeting: Meeting, personId: string): Promise<void> {
  if (meeting.status !== "live") throw new MeetingError("This meeting has ended.");
  const p = await guestIn(meeting.id, personId);
  if (p.status !== "waiting") return;
  await assertMinutesLeft(meeting);
  // Stop first, then open the door. If it won't stop, they stay outside.
  if (p.consent === false) await decline(meeting);
  await setStatus(p, "admitted");
  await startTranscriptIfAgreed(meeting.id);
}

export async function deny(meeting: Meeting, personId: string): Promise<void> {
  const p = await guestIn(meeting.id, personId);
  if (p.status === "waiting") await setStatus(p, "denied");
}

export async function remove(meeting: Meeting, personId: string): Promise<void> {
  const p = await guestIn(meeting.id, personId);
  if (p.role === "host") throw new MeetingError("You can't remove another host.");
  if (p.status === "admitted") await setStatus(p, "removed");
  if (meeting.room_sid) await dropPerson(meeting.room_sid, p.id);
}

export async function endForAll(meeting: Meeting): Promise<void> {
  // Marked over first, so the room closing can't be taken for an early visit.
  await finish(meeting.id, true);
  if (meeting.room_sid) await closeRoom(meeting.room_sid);
}

// ── The transcript ───────────────────────────────────────────────────────────

/** Moves the transcript on, only if it's still in one of the states given. */
async function moveTranscript(id: string, from: Transcription[], to: Transcription, settledBefore?: string): Promise<boolean> {
  let q = db()
    .from("meetings")
    .update({ transcription: to, ...(to === "starting" ? { transcription_at: new Date().toISOString() } : {}) })
    .eq("id", id)
    .in("transcription", from);
  if (settledBefore) q = q.lt("transcription_at", settledBefore);
  return Boolean(loaded("the meeting", await q.select("id")).data?.length);
}

/**
 * Turns the transcript off for good, and returns only once Twilio says nothing
 * is running. The caller lets nobody in until it has. Each step is one update
 * that names the state it leaves, so a start happening at the same moment
 * either never begins or is waited for.
 */
async function decline(m: Meeting): Promise<void> {
  const settled = new Date(Date.now() - START_SETTLED).toISOString();
  const off =
    (await moveTranscript(m.id, ["waiting", "on", "failed", "declined"], "declined")) ||
    // Whoever was starting it is long gone, so finish the job here.
    (await moveTranscript(m.id, ["starting", "stopping"], "declined", settled));
  if (!off) {
    if ((await meetingById(m.id))?.transcription === "off") return;
    // startTranscriptIfAgreed() sees this, stops it and marks it declined.
    await moveTranscript(m.id, ["starting"], "stopping");
    throw new MeetingError("Notes are switching off. Try again in a few seconds.");
  }
  // Read again: the room may have opened since the caller looked.
  const room = (await meetingById(m.id))?.room_sid;
  if (room) await stopTranscription(room);
}

/** Starts once two or more people are in and every one of them has agreed. */
async function startTranscriptIfAgreed(meetingId: string): Promise<void> {
  const m = await meetingById(meetingId);
  if (!m?.room_sid || m.status !== "live" || m.transcription !== "waiting") return;
  const { data } = loaded(
    "who's here",
    await db().from("meeting_people").select("consent").eq("meeting_id", m.id).eq("status", "admitted")
  );
  if (!data || data.length < 2 || data.some((p) => p.consent !== true)) return;
  if (!(await moveTranscript(m.id, ["waiting"], "starting"))) return;

  try {
    await startTranscription(m.room_sid);
    if (await moveTranscript(m.id, ["starting"], "on")) return;
  } catch (e) {
    console.error("[meetings] transcription didn't start:", e instanceof Error ? e.message : "failed");
    // It may have started anyway, if only the answer was lost.
    await stopTranscription(m.room_sid).catch(() => {});
    if (await moveTranscript(m.id, ["starting"], "failed")) return;
  }
  // Someone said no while it was starting. They're held outside until this
  // works; if it doesn't, decline() takes over after a minute.
  try {
    await stopTranscription(m.room_sid);
    await moveTranscript(m.id, ["stopping"], "declined");
  } catch (e) {
    console.error("[meetings] transcription didn't stop:", e instanceof Error ? e.message : "failed");
  }
}

/** Sent by a host's browser, since Twilio only hands the words to browsers. */
export async function saveLines(meeting: Meeting, lines: Line[]): Promise<void> {
  const justEnded = meeting.ended_at !== null && Date.now() - Date.parse(meeting.ended_at) < 2 * MIN;
  if (meeting.transcription !== "on" || (meeting.status !== "live" && !justEnded)) return;
  const { data } = loaded(
    "who's here",
    await db().from("meeting_people").select("id").eq("meeting_id", meeting.id).eq("consent", true)
  );
  const agreed = new Set((data ?? []).map((p) => p.id as string));
  const rows = lines
    .filter((l) => agreed.has(l.person))
    .map((l) => ({ meeting_id: meeting.id, person_id: l.person, line_key: l.key, said_at: l.at, body: l.text }));
  if (!rows.length) return;
  loaded(
    "the transcript",
    await db().from("meeting_lines").upsert(rows, { onConflict: "meeting_id,line_key", ignoreDuplicates: true })
  );
  // The first words of a very short call can all arrive after it ended.
  if (justEnded) {
    const { data: late } = loaded(
      "the notes",
      await db().from("meetings").update({ notes_status: "pending" }).eq("id", meeting.id).eq("notes_status", "none").select("id")
    );
    if (late?.length) after(() => writeNotesSoon(meeting.id));
  }
}

// ── Ending ───────────────────────────────────────────────────────────────────

async function writeNotesSoon(meetingId: string): Promise<void> {
  await new Promise((r) => setTimeout(r, LAST_WORDS));
  await buildNotes(meetingId);
}

/**
 * Marks a meeting over, once, and has the notes written after the response.
 * A scheduled meeting its host only opened early goes back to waiting for its
 * time, unless they ended it on purpose.
 */
export async function finish(meetingId: string, onPurpose = false): Promise<void> {
  const m = await meetingById(meetingId);
  if (m?.status !== "live") return;
  if (!onPurpose && (await openedEarly(m))) {
    loaded("the meeting", await db().from("meeting_connections").update({ seconds: 0 }).eq("meeting_id", m.id).is("seconds", null));
    loaded(
      "the meeting",
      await db()
        .from("meetings")
        .update({ status: "scheduled", room_sid: null, started_at: null })
        .eq("id", m.id)
        .eq("status", "live")
        .eq("room_sid", m.room_sid ?? "")
    );
    return;
  }
  const { count } = loaded(
    "the transcript",
    await db().from("meeting_lines").select("id", { count: "exact", head: true }).eq("meeting_id", meetingId)
  );
  const { data } = loaded(
    "the meeting",
    await db()
      .from("meetings")
      .update({ status: "ended", ended_at: new Date().toISOString(), notes_status: count ? "pending" : "none" })
      .eq("id", meetingId)
      .eq("status", "live")
      .select("id")
  );
  if (data?.length && count) after(() => writeNotesSoon(meetingId));
}

/** Set up ahead of time, its start not long past, and no guest was ever let in. */
async function openedEarly(m: Meeting): Promise<boolean> {
  const starts = Date.parse(m.starts_at);
  if (starts - Date.parse(m.created_at) < MIN || starts + 15 * MIN < Date.now()) return false;
  const { count } = loaded(
    "who came",
    await db()
      .from("meeting_people")
      .select("id", { count: "exact", head: true })
      .eq("meeting_id", m.id)
      .eq("role", "guest")
      .in("status", ["admitted", "removed"])
  );
  return !count;
}

/** Twilio telling us someone came or went, or the room closed. Repeats are fine. */
export async function onRoomEvent(e: {
  event: string;
  roomSid: string;
  participantSid?: string;
  identity?: string;
  seconds?: number;
  at: string;
}): Promise<void> {
  const m = loaded("the meeting", await db().from("meetings").select("*").eq("room_sid", e.roomSid).maybeSingle())
    .data as Meeting | null;
  if (!m) return;
  if (e.event === "room-ended") return finish(m.id);
  if (!e.participantSid || !e.identity) return;

  const p = loaded(
    "that person",
    await db().from("meeting_people").select("id, status").eq("id", e.identity).eq("meeting_id", m.id).maybeSingle()
  ).data as Pick<Person, "id" | "status"> | null;
  const row = { participant_sid: e.participantSid, meeting_id: m.id, person_id: p?.id ?? null };

  if (e.event === "participant-connected") {
    // Never overwrites: the goodbye can arrive first.
    loaded(
      "the connection",
      await db()
        .from("meeting_connections")
        .upsert({ ...row, connected_at: e.at }, { onConflict: "participant_sid", ignoreDuplicates: true })
    );
    // Removed people still hold a token that works, so put them back out.
    if (p?.status !== "admitted") await dropPerson(e.roomSid, e.identity);
  } else if (e.event === "participant-disconnected") {
    const seconds = Math.max(0, Math.round(e.seconds ?? 0));
    const connected_at = new Date(Date.parse(e.at) - seconds * 1000).toISOString();
    loaded("the connection", await db().from("meeting_connections").upsert({ ...row, connected_at, seconds }));
  }
}

// ── Calendly ─────────────────────────────────────────────────────────────────

/**
 * Keeps a meeting in step with a booking that crm_ingest_booking() has already
 * saved. Reads the booking back instead of trusting the order things arrive in.
 * Only bookings that carry the host's own GBTN link get a meeting, so an event
 * still on Zoom is left alone.
 */
export async function meetingAfterBooking(b: {
  invitee_uri: string;
  old_invitee_uri: string | null;
  owner: string | null;
  link: string;
  title: string;
}): Promise<void> {
  try {
    if (!(await meetingsReady())) return;
    const room = b.owner
      ? loaded("the host's link", await db().from("meeting_rooms").select("code").eq("user_id", b.owner).maybeSingle()).data
      : null;
    const ours = Boolean(room) && b.link.includes(`/meet/${room!.code}`);
    const uris = [b.invitee_uri, b.old_invitee_uri].filter((u): u is string => Boolean(u));
    const { data } = loaded(
      "the booking",
      await db()
        .from("crm_bookings")
        .select("invitee_uri, status, starts_at, ends_at, contact_id, deal_id, crm_contacts(company_id)")
        .in("invitee_uri", uris)
        .returns<
          {
            invitee_uri: string;
            status: string;
            starts_at: string | null;
            ends_at: string | null;
            contact_id: string | null;
            deal_id: string | null;
            crm_contacts: { company_id: string | null } | null;
          }[]
        >()
    );
    for (const row of data ?? []) {
      if (row.status !== "scheduled") {
        loaded(
          "the meeting",
          await db().from("meetings").update({ status: "cancelled" }).eq("booking_uri", row.invitee_uri).eq("status", "scheduled")
        );
        continue;
      }
      if (row.invitee_uri !== b.invitee_uri || !row.starts_at || !b.owner || !ours) continue;
      const length = row.ends_at ? Math.round((Date.parse(row.ends_at) - Date.parse(row.starts_at)) / MIN) : 45;
      loaded(
        "the meeting",
        await db().from("meetings").upsert(
          {
            code: newCode(),
            title: b.title.slice(0, 160),
            host_id: b.owner,
            starts_at: row.starts_at,
            minutes: Math.min(240, Math.max(5, length || 45)),
            contact_id: row.contact_id,
            company_id: row.crm_contacts?.company_id ?? null,
            deal_id: row.deal_id,
            booking_uri: row.invitee_uri,
          },
          { onConflict: "booking_uri", ignoreDuplicates: true }
        )
      );
    }
  } catch (e) {
    console.error("[meetings] booking not turned into a meeting:", e instanceof Error ? e.message : "failed");
  }
}
