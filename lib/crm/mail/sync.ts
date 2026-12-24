import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { seal, unseal } from "@/lib/vantage/qbo/crypto";
import { contactIndex, eventRow, messageRows, type GraphEvent, type GraphMessage, type KnownContact } from "./match";
import { exchangeMailCode, graphGet, MailAuthError, mailboxAddress, microsoftConfig, refreshMail, type MicrosoftConfig } from "./microsoft";

// Copies email subjects and meetings with CRM contacts into their history.
// Takes an injected service-role db; every caller gates first.

type DB = SupabaseClient;
const DAY = 86_400_000;
const FIRST_LOOKBACK_DAYS = 90;
/** Re-read this much each time, so mail that arrives out of order isn't missed. */
const OVERLAP_MS = 60 * 60_000;
const MAX_PAGES = 12;
const MESSAGE_FIELDS = "id,internetMessageId,subject,isDraft,receivedDateTime,webLink,from,toRecipients,ccRecipients";
const EVENT_FIELDS = "id,iCalUId,subject,isCancelled,isAllDay,sensitivity,webLink,start,end,location,organizer,attendees";

export type MailConnection = { email: string; lastSyncedAt: string | null; lastError: string | null; needsReconnect: boolean };

export async function getMailConnection(db: DB, userId: string): Promise<MailConnection | null> {
  const { data, error } = await db
    .from("crm_mail_connections").select("email, last_synced_at, last_error, needs_reconnect").eq("user_id", userId).maybeSingle();
  if (error) throw new Error("Couldn't read the email connection.");
  return data
    ? { email: data.email, lastSyncedAt: data.last_synced_at, lastError: data.last_error, needsReconnect: data.needs_reconnect }
    : null;
}

export async function connectMailbox(db: DB, cfg: MicrosoftConfig, userId: string, code: string): Promise<void> {
  const t = await exchangeMailCode(cfg, code);
  if (!t.refresh) throw new Error("Microsoft didn't allow ongoing access. Try connecting again.");
  const email = await mailboxAddress(t.access);
  const now = new Date().toISOString();
  const { error } = await db.from("crm_mail_connections").upsert({
    user_id: userId, email, refresh_token: seal(t.refresh), synced_through: null, last_synced_at: null,
    last_error: null, needs_reconnect: false, connected_at: now, updated_at: now,
  });
  if (error) throw new Error("Couldn't save the email connection.");
}

/** Forget the sign-in and upcoming meetings. History already logged stays. */
export async function disconnectMailbox(db: DB, userId: string): Promise<void> {
  const { error } = await db.from("crm_mail_connections").delete().eq("user_id", userId);
  if (error) throw new Error("Couldn't disconnect.");
  await db.from("crm_calendar_events").delete().eq("user_id", userId);
}

async function loadContacts(db: DB): Promise<Map<string, KnownContact>> {
  const rows: KnownContact[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db
      .from("crm_contacts").select("id, email, company_id").not("email", "is", null).neq("lifecycle_stage", "disqualified")
      .order("id").range(from, from + 999);
    if (error) throw new Error("Couldn't read contacts.");
    rows.push(...((data ?? []) as KnownContact[]));
    if ((data ?? []).length < 1000) break;
  }
  const { data: own } = await db.from("crm_mail_connections").select("email");
  return contactIndex(rows, (own ?? []).map((r) => r.email as string));
}

async function syncOne(
  db: DB, cfg: MicrosoftConfig, conn: { user_id: string; email: string; refresh_token: string; synced_through: string | null },
  known: Map<string, KnownContact>, rereadAll: boolean
): Promise<{ emails: number; meetings: number }> {
  const t = await refreshMail(cfg, unseal(conn.refresh_token));
  if (t.refresh) {
    // Saved before anything else, so a later failure can't lose it.
    const { error } = await db.from("crm_mail_connections").update({ refresh_token: seal(t.refresh) }).eq("user_id", conn.user_id);
    if (error) throw new Error("Couldn't save the refreshed sign-in.");
  }
  const mailbox = { userId: conn.user_id, email: conn.email };
  const started = new Date();

  // Email, oldest first, so a run that stops early can pick up where it left off.
  const since = !rereadAll && conn.synced_through
    ? new Date(Date.parse(conn.synced_through) - OVERLAP_MS)
    : new Date(started.getTime() - FIRST_LOOKBACK_DAYS * DAY);
  let next: string | null =
    `/me/messages?$filter=${encodeURIComponent(`receivedDateTime ge ${since.toISOString()}`)}&$orderby=receivedDateTime&$select=${MESSAGE_FIELDS}&$top=250`;
  let through = started.toISOString();
  let emails = 0;
  for (let page = 0; next; page++) {
    const res: { value: GraphMessage[]; "@odata.nextLink"?: string } = await graphGet(t.access, next);
    const rows = [...new Map(res.value.flatMap((m) => messageRows(m, known, mailbox)).map((r) => [r.external_id, r])).values()];
    if (rows.length) {
      const { data, error } = await db
        .from("crm_activities").upsert(rows, { onConflict: "external_id", ignoreDuplicates: true }).select("id");
      if (error) throw new Error("Couldn't save email history.");
      emails += data?.length ?? 0;
    }
    next = res["@odata.nextLink"] ?? null;
    if (next && page + 1 >= MAX_PAGES) {
      through = res.value[res.value.length - 1]?.receivedDateTime ?? since.toISOString();
      break;
    }
  }
  await db.from("crm_mail_connections").update({ synced_through: through }).eq("user_id", conn.user_id);

  // Calendar: a short window, replaced whole, so moved and cancelled meetings drop out.
  const from = new Date(started.getTime() - 2 * DAY).toISOString();
  const to = new Date(started.getTime() + 30 * DAY).toISOString();
  const events: GraphEvent[] = [];
  let nextEvents: string | null = `/me/calendarView?startDateTime=${from}&endDateTime=${to}&$select=${EVENT_FIELDS}&$orderby=start/dateTime&$top=250`;
  while (nextEvents) {
    const res: { value: GraphEvent[]; "@odata.nextLink"?: string } = await graphGet(t.access, nextEvents);
    events.push(...res.value);
    nextEvents = res["@odata.nextLink"] ?? null;
  }
  const rows = [...new Map(
    events.map((e) => eventRow(e, known, conn.user_id)).filter((r) => r !== null).map((r) => [r.external_id, r])
  ).values()];
  if (rows.length) {
    const { error } = await db.from("crm_calendar_events").upsert(
      rows.map((r) => ({ ...r, synced_at: started.toISOString() })), { onConflict: "user_id,external_id" }
    );
    if (error) throw new Error("Couldn't save meetings.");
  }
  await db.from("crm_calendar_events").delete()
    .eq("user_id", conn.user_id).gte("ends_at", from).lt("synced_at", started.toISOString()).is("logged_at", null);

  return { emails, meetings: await logFinishedMeetings(db, conn.user_id) };
}

/** A meeting joins the history once it's over; before that it would count as contact made. */
async function logFinishedMeetings(db: DB, userId: string): Promise<number> {
  const now = new Date().toISOString();
  const { data, error } = await db
    .from("crm_calendar_events").select("id, external_id, company_id, contact_id, subject, starts_at, web_link")
    .eq("user_id", userId).is("logged_at", null).lt("ends_at", now).limit(200);
  if (error) throw new Error("Couldn't read finished meetings.");
  if (!data?.length) return 0;
  const { error: insErr } = await db.from("crm_activities").upsert(
    data.map((e) => ({
      external_id: `cal:${e.external_id}:${e.company_id ?? e.contact_id}`, contact_id: e.contact_id, company_id: e.company_id,
      type: "meeting", direction: "outbound", subject: e.subject, occurred_at: e.starts_at, created_by: userId,
      meta: { source: "microsoft", ...(e.web_link ? { web_link: e.web_link, mailbox: userId } : {}) },
    })),
    { onConflict: "external_id", ignoreDuplicates: true }
  );
  if (insErr) throw new Error("Couldn't save finished meetings.");
  await db.from("crm_calendar_events").update({ logged_at: now }).in("id", data.map((e) => e.id as string));
  return data.length;
}

export type MailSyncResult = { mailboxes: number; emails: number; meetings: number; failed: number; error: string | null };

/** Sync every connected mailbox, or one. A failure is recorded on that mailbox and never stops the others. */
export async function syncMailboxes(db: DB, opts: { userId?: string; rereadAll?: boolean } = {}): Promise<MailSyncResult> {
  const out: MailSyncResult = { mailboxes: 0, emails: 0, meetings: 0, failed: 0, error: null };
  let q = db.from("crm_mail_connections").select("user_id, email, refresh_token, synced_through")
    .eq("needs_reconnect", false).not("refresh_token", "is", null);
  if (opts.userId) q = q.eq("user_id", opts.userId);
  const { data, error } = await q;
  if (error) throw new Error("Couldn't read email connections.");
  if (!data?.length) return out;
  const cfg = await microsoftConfig();
  if (!cfg) return { ...out, error: "Email sync isn't set up yet." };
  // Only people who still work here: a former employee's mailbox stops syncing.
  const { data: staff } = await db.from("profiles").select("id").in("role", ["admin", "employee"]);
  const active = new Set((staff ?? []).map((s) => s.id as string));
  const known = await loadContacts(db);
  for (const c of data) {
    if (!active.has(c.user_id)) continue;
    out.mailboxes++;
    const now = new Date().toISOString();
    try {
      const r = await syncOne(db, cfg, c as Parameters<typeof syncOne>[2], known, Boolean(opts.rereadAll));
      out.emails += r.emails;
      out.meetings += r.meetings;
      await db.from("crm_mail_connections").update({ last_synced_at: now, last_error: null, updated_at: now }).eq("user_id", c.user_id);
    } catch (e) {
      out.failed++;
      out.error = e instanceof Error ? e.message : "Email sync failed.";
      await db.from("crm_mail_connections").update({
        last_error: out.error, needs_reconnect: e instanceof MailAuthError && e.reconnect, updated_at: now,
      }).eq("user_id", c.user_id);
    }
  }
  return out;
}
