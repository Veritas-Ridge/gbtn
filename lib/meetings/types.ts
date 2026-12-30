// Shared by the meeting room (browser) and the server. No secrets here, and
// never "server-only".

export type MeetingStatus = "scheduled" | "live" | "ended" | "cancelled";
export type Transcription = "off" | "waiting" | "starting" | "on" | "stopping" | "declined" | "failed";
export type NotesStatus = "none" | "pending" | "building" | "ready" | "failed";

export type MeetingNotes = {
  summary: string;
  decisions: string[];
  actions: { task: string; owner: string | null; due: string | null }[];
};

export type Meeting = {
  id: string;
  code: string;
  title: string;
  client_id: string | null;
  host_id: string | null;
  status: MeetingStatus;
  starts_at: string;
  minutes: number;
  started_at: string | null;
  ended_at: string | null;
  room_sid: string | null;
  transcription: Transcription;
  notes_status: NotesStatus;
  notes: MeetingNotes | null;
  notes_error: string | null;
  notes_started_at: string | null;
  contact_id: string | null;
  company_id: string | null;
  deal_id: string | null;
  activity_id: number | null;
  booking_uri: string | null;
  transcription_at: string | null;
  via_link: boolean;
  created_at: string;
};

export type PersonStatus = "waiting" | "admitted" | "denied" | "removed";

/** What a browser holds after knocking. The secret proves it's the same person. */
export type Pass = { person: string; secret: string };

/** Everything the room needs to know, polled every few seconds. */
export type RoomState = {
  me: { status: PersonStatus; role: "host" | "guest" };
  meeting: { title: string; status: MeetingStatus; transcription: Transcription };
  /** Admitted people only, by the id Twilio knows them by. */
  people: { id: string; name: string; host: boolean }[];
  /** Hosts only. `declined` means letting them in turns the transcript off. */
  waiting: { id: string; name: string; declined: boolean }[];
  /** Sent only when asked for, and only to someone who has been let in. */
  join?: { token: string; room: string };
};

export type Line = { key: string; person: string; at: string; text: string };

export const DEFAULT_CLIENT_MINUTES = 1000;
export const CODE_RE = /^[A-Za-z0-9_-]{22}$/;
export const MAX_NAME = 60;
