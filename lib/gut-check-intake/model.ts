// The shapes a Gut Check intake passes around. Pure: the client pages use it too.

import type { OperatingRead } from "@/lib/briefing/operating";
import type { Readout } from "@/lib/vantage/analysis";

/** What a prospect can hand over as a file. The label is saved as the document's title. */
export const FILE_KINDS = [
  { key: "pl", label: "Profit and loss", category: "Financials", hint: "Last 12 months or last year. Excel or CSV reads best." },
  { key: "bs", label: "Balance sheet", category: "Financials", hint: "The most recent one you have." },
  { key: "org", label: "Org chart", category: "Other", hint: "Who does what. A photo of a whiteboard is fine." },
  { key: "ops", label: "Job or sales report", category: "Other", hint: "An export from ServiceTitan or whatever you run jobs in." },
  { key: "other", label: "Something else", category: "Other", hint: "Anything you think we should see." },
] as const;
export type FileKind = (typeof FILE_KINDS)[number]["key"];

export const MAX_FILE_BYTES = 25 * 1024 * 1024;

export type Intake = {
  id: string;
  submission_id: string;
  client_id: string | null;
  crm_contact_id: string | null;
  invitee_uri: string | null;
  call_at: string | null;
  call_status: "scheduled" | "cancelled";
  setup_status: "pending" | "done" | "needs_person";
  setup_error: string | null;
  setup_attempts: number;
  invited_at: string | null;
  owner_done_at: string | null;
  build_status: "waiting" | "building" | "ready" | "failed";
  build_after: string | null;
  build_started_at: string | null;
  build_attempts: number;
  build_error: string | null;
  assessment: Assessment | null;
  built_at: string | null;
  notified_at: string | null;
  reviewed_at: string | null;
  created_at: string;
};

/** Still gathering: before the call, and for a day after it in case it runs late. */
export const isOpen = (i: Pick<Intake, "call_at">, now = Date.now()) => !i.call_at || Date.parse(i.call_at) > now - 86_400_000;

export type SourceState = "read" | "attached" | "problem" | "missing";
export type SourceLine = { name: string; state: SourceState; detail: string };

/** One statement the portal read out of an uploaded sheet, by keyword. Nobody has checked it. */
export type FileRead = { name: string; kind: "pl" | "bs"; column: string; facts: string[]; unmatched: string[] };

export type Section = { heading: string; body: string };

export type Assessment = {
  v: 1;
  builtAt: string;
  sources: SourceLine[];
  /** The owner's own answers from the form, in their words. */
  answers: [string, string][];
  readout: Readout | null;
  /** Account mappings behind the readout that nobody has approved. */
  unreviewed: number;
  operating: OperatingRead[];
  files: FileRead[];
  narrative: Section[] | null;
  /** Why there is no write up, when there isn't one. */
  narrativeNote: string | null;
};

export const callTime = (iso: string) =>
  `${new Date(iso).toLocaleString("en-US", { timeZone: "America/Phoenix", weekday: "long", month: "long", day: "numeric", hour: "numeric", minute: "2-digit" })} Arizona time`;
