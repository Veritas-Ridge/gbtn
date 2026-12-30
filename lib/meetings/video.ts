import "server-only";
import { createHmac } from "node:crypto";
import { getTwilioConfig, type TwilioConfig } from "@/lib/crm/twilio";
import { site } from "@/lib/site";

// The only server file that knows Twilio carries our calls. Twilio once planned
// to retire Video, so everything it does for us stays behind these functions.
// (The browser half is components/meet/use-room.ts.)

const API = "https://video.twilio.com/v1";

/** The www host: the bare domain redirects, which breaks Twilio's signature. */
const CALLBACK_URL = `${site.canonicalUrl}/api/twilio/video`;

const MAX_CONNECTED_SECONDS = 4 * 60 * 60;

type VideoConfig = TwilioConfig & { apiKeySid: string; apiKeySecret: string };

async function config(): Promise<VideoConfig> {
  const c = await getTwilioConfig();
  if (!c?.apiKeySid || !c.apiKeySecret) throw new Error("Video isn't set up yet.");
  return c as VideoConfig;
}

export async function videoReady(): Promise<boolean> {
  const c = await getTwilioConfig();
  return Boolean(c?.apiKeySid && c.apiKeySecret);
}

/** Twilio refused the API key, so nothing works until an admin fixes it. */
export class VideoKeyError extends Error {}

/** Asks Twilio whether a key works for Video, before it's saved. */
export async function keyProblem(sid: string, secret: string): Promise<string | null> {
  try {
    const res = await fetch(`${API}/Rooms?PageSize=1`, {
      headers: { Authorization: `Basic ${Buffer.from(`${sid}:${secret}`).toString("base64")}` },
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    });
    if (res.ok) return null;
    if (res.status === 401 || res.status === 403) {
      return "Twilio didn't accept that API key. Make a new Standard key in the US1 region and paste its SID and secret.";
    }
  } catch {
    // Falls through: no answer is no proof.
  }
  return "Couldn't check the API key with Twilio. Try again in a minute.";
}

async function call<T>(path: string, form?: Record<string, string>): Promise<{ status: number; body: T | null }> {
  const c = await config();
  const res = await fetch(`${API}${path}`, {
    method: form ? "POST" : "GET",
    headers: {
      Authorization: `Basic ${Buffer.from(`${c.apiKeySid}:${c.apiKeySecret}`).toString("base64")}`,
      ...(form ? { "Content-Type": "application/x-www-form-urlencoded" } : {}),
    },
    body: form ? new URLSearchParams(form).toString() : undefined,
    cache: "no-store",
    signal: AbortSignal.timeout(10_000),
  });
  const body = (await res.json().catch(() => null)) as T | null;
  if (!res.ok && res.status !== 404) {
    const code = (body as { code?: number } | null)?.code;
    const what = `Twilio Video ${res.status}${code ? ` (${code})` : ""}`;
    throw res.status === 401 || res.status === 403 ? new VideoKeyError(what) : new Error(what);
  }
  return { status: res.status, body: res.ok ? body : null };
}

type Room = { sid: string; status: "in-progress" | "completed" | "failed" };

/** Opens the room, or finds it when two hosts press Start together. */
export async function openRoom(name: string, maxPeople: number): Promise<string> {
  const path = `/Rooms/${encodeURIComponent(name)}`;
  const found = await call<Room>(path);
  if (found.body?.status === "in-progress") return found.body.sid;
  try {
    const made = await call<Room>("/Rooms", {
      UniqueName: name,
      Type: "group",
      MaxParticipants: String(maxPeople),
      MaxParticipantDuration: String(MAX_CONNECTED_SECONDS),
      EmptyRoomTimeout: "5",
      UnusedRoomTimeout: "5",
      RecordParticipantsOnConnect: "false",
      // Never on connect: it starts only once everyone in the room has agreed.
      TranscribeParticipantsOnConnect: "false",
      StatusCallback: CALLBACK_URL,
      StatusCallbackMethod: "POST",
    });
    if (made.body) return made.body.sid;
  } catch (e) {
    const again = await call<Room>(path);
    if (again.body?.status === "in-progress") return again.body.sid;
    throw e;
  }
  throw new Error("Twilio didn't open the room.");
}

export async function roomIsOpen(roomSid: string): Promise<boolean> {
  return (await call<Room>(`/Rooms/${roomSid}`)).body?.status === "in-progress";
}

export async function closeRoom(roomSid: string): Promise<void> {
  if (await roomIsOpen(roomSid)) await call(`/Rooms/${roomSid}`, { Status: "completed" });
}

/** Disconnects someone. Fine when they've already gone. */
export async function dropPerson(roomSid: string, personId: string): Promise<void> {
  await call(`/Rooms/${roomSid}/Participants/${personId}`, { Status: "disconnected" });
}

type Transcriptions = { transcriptions?: { ttid: string; status: string }[] };

export async function startTranscription(roomSid: string): Promise<void> {
  await call(`/Rooms/${roomSid}/Transcriptions`, {
    Configuration: JSON.stringify({
      transcriptionEngine: "deepgram",
      speechModel: "nova-3",
      languageCode: "en-US",
      partialResults: false,
      profanityFilter: false,
      enableAutomaticPunctuation: true,
    }),
  });
}

/** Throws unless Twilio confirms nothing is being transcribed any more. */
export async function stopTranscription(roomSid: string): Promise<void> {
  const list = await call<Transcriptions>(`/Rooms/${roomSid}/Transcriptions`);
  // No body means the room is gone, and its transcription with it. Any other
  // answer we can't read has to count as still running.
  if (list.body && !Array.isArray(list.body.transcriptions)) throw new Error("Couldn't check the transcription.");
  for (const t of list.body?.transcriptions ?? []) {
    if (t.status !== "started") continue;
    const done = await call<{ status: string }>(`/Rooms/${roomSid}/Transcriptions/${t.ttid}`, { Status: "stopped" });
    if (done.body && done.body.status !== "stopped") throw new Error("Transcription is still running.");
  }
}

/**
 * Lets one person into one room. It lasts as long as a connection may, because
 * the browser needs a live token to reconnect after a network drop. Someone who
 * was removed still holds theirs, so the callback route puts them out again.
 */
export async function roomToken(roomSid: string, personId: string): Promise<string> {
  const c = await config();
  const now = Math.floor(Date.now() / 1000);
  const part = (v: unknown) => Buffer.from(JSON.stringify(v)).toString("base64url");
  const head = part({ typ: "JWT", alg: "HS256", cty: "twilio-fpa;v=1" });
  const body = part({
    jti: `${c.apiKeySid}-${now}`,
    iss: c.apiKeySid,
    sub: c.accountSid,
    iat: now,
    exp: now + MAX_CONNECTED_SECONDS,
    grants: { identity: personId, video: { room: roomSid } },
  });
  const sig = createHmac("sha256", c.apiKeySecret).update(`${head}.${body}`).digest("base64url");
  return `${head}.${body}.${sig}`;
}
