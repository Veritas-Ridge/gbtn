// Which emails and meetings belong in Acquire. Pure, so it can be checked
// without a mailbox. Only items with a known CRM contact on them are kept;
// everything else in the mailbox is dropped here and never stored.

export type KnownContact = { id: string; email: string; company_id: string | null };
type Address = { emailAddress?: { address?: string | null } | null } | null | undefined;

export type GraphMessage = {
  id: string;
  internetMessageId?: string | null;
  subject?: string | null;
  isDraft?: boolean;
  receivedDateTime?: string;
  webLink?: string | null;
  from?: Address;
  toRecipients?: Address[] | null;
  ccRecipients?: Address[] | null;
};

export type GraphEvent = {
  id: string;
  iCalUId?: string | null;
  subject?: string | null;
  isCancelled?: boolean;
  isAllDay?: boolean;
  sensitivity?: string | null;
  webLink?: string | null;
  start?: { dateTime?: string };
  end?: { dateTime?: string };
  location?: { displayName?: string | null } | null;
  organizer?: Address;
  attendees?: Address[] | null;
};

const addr = (a: Address) => a?.emailAddress?.address?.trim().toLowerCase() ?? "";
const domainOf = (e: string) => e.split("@")[1] ?? "";
/** Shared mail providers: two people on gmail.com aren't colleagues. */
const PUBLIC_DOMAINS = new Set(["gmail.com", "outlook.com", "hotmail.com", "live.com", "yahoo.com", "icloud.com", "me.com", "aol.com", "msn.com"]);

export function contactIndex(contacts: KnownContact[], ownEmails: string[]): Map<string, KnownContact> {
  const own = new Set(ownEmails.map((e) => e.trim().toLowerCase()));
  return new Map(contacts.map((c) => [c.email.trim().toLowerCase(), c] as const).filter(([e]) => e !== "" && !own.has(e)));
}

/** One match per company; people with no company each count on their own. */
function onePerCompany(emails: string[], known: Map<string, KnownContact>): KnownContact[] {
  const seen = new Set<string>();
  const out: KnownContact[] = [];
  for (const e of emails) {
    const c = known.get(e);
    const key = c ? c.company_id ?? c.id : "";
    if (!c || seen.has(key)) continue;
    seen.add(key);
    out.push(c);
  }
  return out;
}

export type ActivityRow = {
  external_id: string;
  contact_id: string;
  company_id: string | null;
  type: "email" | "meeting";
  direction: "inbound" | "outbound";
  subject: string;
  occurred_at: string;
  created_by: string | null;
  meta: Record<string, unknown>;
};

export function messageRows(m: GraphMessage, known: Map<string, KnownContact>, mailbox: { userId: string; email: string }): ActivityRow[] {
  if (m.isDraft || !m.receivedDateTime) return [];
  const from = addr(m.from);
  const mine = mailbox.email.toLowerCase();
  const sentByUs = from === mine || (domainOf(from) === domainOf(mine) && !PUBLIC_DOMAINS.has(domainOf(mine)));
  const to = [...(m.toRecipients ?? []), ...(m.ccRecipients ?? [])].map(addr);
  // Received mail counts only when the contact wrote it, so a stranger who
  // copies a client never reads as that client getting in touch.
  const hits = sentByUs ? onePerCompany(to, known) : onePerCompany([from], known);
  return hits.map((c) => ({
    external_id: `mail:${m.internetMessageId || m.id}:${c.company_id ?? c.id}`,
    contact_id: c.id,
    company_id: c.company_id,
    type: "email",
    direction: sentByUs ? "outbound" : "inbound",
    subject: (m.subject ?? "").trim().slice(0, 300) || "Email with no subject",
    occurred_at: m.receivedDateTime as string,
    created_by: sentByUs && from === mine ? mailbox.userId : null,
    meta: { source: "microsoft", ...(m.webLink ? { web_link: m.webLink, mailbox: mailbox.userId } : {}) },
  }));
}

export type EventRow = {
  user_id: string; external_id: string; company_id: string | null; contact_id: string; subject: string; location: string | null;
  web_link: string | null; is_all_day: boolean; starts_at: string; ends_at: string;
};

/** Graph returns UTC without a suffix when asked for UTC. */
const utc = (s: string) => new Date(/[zZ]$|[+-]\d\d:\d\d$/.test(s) ? s : `${s}Z`).toISOString();

export function eventRow(e: GraphEvent, known: Map<string, KnownContact>, userId: string): EventRow | null {
  if (e.isCancelled || !e.start?.dateTime || !e.end?.dateTime) return null;
  if (e.sensitivity === "private" || e.sensitivity === "confidential" || e.sensitivity === "personal") return null;
  const hit = onePerCompany([addr(e.organizer), ...(e.attendees ?? []).map(addr)], known)[0];
  if (!hit) return null;
  const starts = utc(e.start.dateTime);
  return {
    user_id: userId,
    external_id: `${e.iCalUId || e.id}|${starts}`,
    company_id: hit.company_id,
    contact_id: hit.id,
    subject: (e.subject ?? "").trim().slice(0, 300) || "Meeting",
    location: e.location?.displayName?.trim().slice(0, 300) || null,
    web_link: e.webLink ?? null,
    is_all_day: Boolean(e.isAllDay),
    starts_at: starts,
    ends_at: utc(e.end.dateTime),
  };
}
