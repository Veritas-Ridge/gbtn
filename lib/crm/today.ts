import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { SessionContext } from "@/lib/auth";
import { arizonaToday, daysBetween, engagementBucket, fmtDay, isDraftEngagementStatus, normalizeStatus } from "@/lib/engagements/portal-model";
import { addDays } from "./agreements/model";
import { getEnvelopeView, listAgreements } from "./agreements/service";
import { intakesNeedingReview } from "@/lib/gut-check-intake/service";
import { isOverdue } from "./billing/model";
import { INBOUND_ACTIVITY } from "./lead-report";
import { contactName } from "./types";

// The Today screen: everything waiting on GBTN, in one list, worst first.
// Takes the service-role db, so the page must requireStaff() first. Each
// section loads on its own; one that fails says so instead of blanking the page.

type DB = SupabaseClient;

export type TodayItem = {
  id: string;
  title: string;
  detail: string;
  href: string | null;
  /** Short label on the right, such as "3 days late". */
  when: string | null;
  tone: "late" | "soon" | "calm";
  action?: { kind: "task"; taskId: string } | { kind: "lead"; contactId: string };
};
export type TodaySection = { key: string; title: string; items: TodayItem[]; more: number; moreHref: string | null; failed: boolean };
export type TodayMeeting = { id: string; subject: string; time: string; company: string | null; href: string | null; location: string | null; link: string | null };
export type Today = { /** Null when they failed to load. */ meetings: TodayMeeting[] | null; sections: TodaySection[]; openCount: number };

const DAY = 86_400_000;
const QUIET_DAYS = 14;
const TERM_NOTICE_DAYS = 45;
const LIMIT = 12;
const co = (id: string) => `/portal/crm/companies/${id}`;
const rank = { late: 0, soon: 1, calm: 2 } as const;

const arizonaDay = (iso: string) => arizonaToday(new Date(iso));
const days = (n: number) => `${n} day${n === 1 ? "" : "s"}`;

function dueLabel(day: string, today: string): Pick<TodayItem, "when" | "tone"> {
  const d = daysBetween(today, day);
  if (d < 0) return { when: `${days(-d)} late`, tone: "late" };
  return d === 0 ? { when: "Today", tone: "soon" } : { when: `In ${days(d)}`, tone: "calm" };
}

function ok<T>(res: { data: T | null; error: { message: string; code?: string } | null }): T {
  if (res.error) throw new Error(`${res.error.code ?? "no-code"} ${res.error.message}`);
  return res.data as T;
}

async function section(key: string, title: string, moreHref: string | null, load: () => Promise<TodayItem[]>): Promise<TodaySection> {
  try {
    const items = (await load()).sort((a, b) => rank[a.tone] - rank[b.tone]);
    return { key, title, items: items.slice(0, LIMIT), more: Math.max(0, items.length - LIMIT), moreHref, failed: false };
  } catch (e) {
    console.error("[crm-today]", key, e instanceof Error ? e.message : "failed");
    return { key, title, items: [], more: 0, moreHref, failed: true };
  }
}

// ── Sections ────────────────────────────────────────────────────────────────

async function tasks(db: DB, me: string, everyone: boolean, today: string): Promise<TodayItem[]> {
  // Everything due by the end of the day in Arizona, plus tasks with no date.
  const end = new Date(Date.parse(`${addDays(today, 1)}T07:00:00Z`)).toISOString();
  let q = db.from("crm_tasks")
    .select("id, title, due_at, priority, assignee, deal_id, contact_id, company:crm_companies(id, name), contact:crm_contacts(id, first_name, last_name, email, phone)")
    .eq("status", "open").or(`due_at.is.null,due_at.lt.${end}`).order("due_at", { ascending: true, nullsFirst: false }).limit(200);
  if (!everyone) q = q.or(`assignee.is.null,assignee.eq.${me}`);
  const rows = ok(await q) as unknown as {
    id: string; title: string; due_at: string | null; priority: string; deal_id: string | null;
    company: { id: string; name: string } | null; contact: Parameters<typeof contactName>[0] & { id: string } | null;
  }[];
  return rows.map((t) => ({
    id: t.id,
    title: t.title,
    detail: [t.company?.name, t.contact ? contactName(t.contact) : null, t.priority === "high" ? "High priority" : null].filter(Boolean).join(" · "),
    href: t.deal_id ? `/portal/crm/deals/${t.deal_id}` : t.contact ? `/portal/crm/contacts/${t.contact.id}` : t.company ? co(t.company.id) : null,
    ...(t.due_at ? dueLabel(arizonaDay(t.due_at), today) : { when: null, tone: "calm" as const }),
    action: { kind: "task" as const, taskId: t.id },
  }));
}

async function agreements(db: DB, isAdmin: boolean, today: string): Promise<TodayItem[]> {
  const rows = (await listAgreements(db)).filter((a) => a.status !== "signed");
  const envelopeOf = new Map<string, string>();
  const sent = rows.filter((a) => a.status === "sent" && a.envelope?.status === "in_progress").map((a) => a.id);
  if (sent.length) {
    for (const r of ok(await db.from("crm_agreements").select("id, envelope_id").in("id", sent))) {
      if (r.envelope_id) envelopeOf.set(r.id as string, r.envelope_id as string);
    }
  }
  const views = new Map(await Promise.all([...envelopeOf].map(async ([id, env]) => [id, await getEnvelopeView(db, env)] as const)));

  return rows.flatMap((a): TodayItem[] => {
    const base = { id: a.id, title: a.company?.name ?? "Agreement", href: `/portal/crm/deals/${a.deal_id}/agreement` };
    const age = daysBetween(arizonaDay(a.updated_at), today);
    if (a.status === "review") {
      return [{ ...base, detail: isAdmin ? "Agreement is ready for you to review and send" : "Agreement is waiting for review", when: age > 0 ? `${days(age)} waiting` : "New", tone: isAdmin ? "soon" : "calm" }];
    }
    if (a.status === "draft") {
      return [{ ...base, detail: "Agreement is still a draft", when: age > 0 ? `${days(age)} untouched` : null, tone: age >= 7 ? "soon" : "calm" }];
    }
    if (a.status === "sending") {
      return age >= 1 ? [{ ...base, detail: "Sending didn't finish. Open it and check.", when: null, tone: "late" }] : [];
    }
    const s = a.envelope?.status;
    if (s === "completed") return [{ ...base, detail: "Signed by both sides. Open it to finish the updates.", when: null, tone: "soon" }];
    if (s === "declined" || s === "expired" || s === "voided") {
      return [{ ...base, detail: s === "declined" ? "The signer declined" : s === "expired" ? "The signing link expired" : "This was voided", when: null, tone: "late" }];
    }
    const view = views.get(a.id);
    const next = view?.recipients.find((r) => r.status !== "signed");
    if (!view || !next) return [];
    if (next.kind === "staff") return [{ ...base, detail: `The client signed. ${next.name} signs next for GBTN.`, when: "Your turn", tone: "soon" }];
    const waited = daysBetween(arizonaDay(view.sentAt), today);
    const left = daysBetween(today, arizonaDay(view.expiresAt));
    return [{
      ...base, detail: `Waiting on ${next.name}${next.status === "viewed" ? ", who has opened it" : ""}`,
      when: left <= 5 ? `Expires in ${days(Math.max(0, left))}` : waited > 0 ? `${days(waited)} out` : "Sent today", tone: left <= 5 || waited >= 5 ? "soon" : "calm",
    }];
  });
}

async function leads(db: DB, today: string): Promise<TodayItem[]> {
  const rows = ok(await db.from("crm_contacts")
    .select("id, first_name, last_name, email, phone, created_at, company:crm_companies(id, name)")
    .eq("lifecycle_stage", "lead").is("last_attempt_at", null)
    .order("created_at", { ascending: false }).limit(200)) as unknown as {
      id: string; first_name: string | null; last_name: string | null; email: string | null; phone: string | null; created_at: string;
      company: { id: string; name: string } | null;
    }[];
  const latest = new Map<string, string>();
  if (rows.length) {
    const subs = ok(await db.from("crm_activities").select("contact_id, type, subject, body, occurred_at").or(INBOUND_ACTIVITY)
      .in("contact_id", rows.map((c) => c.id)).order("occurred_at", { ascending: false }).limit(500));
    for (const s of subs) if (!latest.has(s.contact_id as string)) {
      // A booking's subject says when the call is. A form's only says which form.
      latest.set(s.contact_id as string, ((s.type === "meeting" ? s.subject : s.body) as string | null) ?? "");
    }
  }
  // A lead is someone who wrote in or booked a call, not a contact staff typed in or imported.
  return rows.filter((c) => latest.has(c.id)).map((c) => {
    const age = daysBetween(arizonaDay(c.created_at), today);
    const message = (latest.get(c.id) ?? "").replace(/\s+/g, " ").trim();
    return {
      id: c.id, title: [contactName(c), c.company?.name].filter(Boolean).join(", "), href: `/portal/crm/contacts/${c.id}`,
      detail: message ? (message.length > 160 ? `${message.slice(0, 157)}…` : message) : c.email ?? "",
      when: age === 0 ? "Today" : `${days(age)} ago`, tone: age <= 7 ? "soon" as const : "calm" as const,
      action: { kind: "lead" as const, contactId: c.id },
    };
  });
}

async function quietDeals(db: DB, today: string): Promise<TodayItem[]> {
  const deals = ok(await db.from("crm_deals").select("id, title, company_id, updated_at, company:crm_companies(name)").eq("status", "open").limit(500)) as unknown as {
    id: string; title: string; company_id: string | null; updated_at: string; company: { name: string } | null;
  }[];
  if (!deals.length) return [];
  const since = new Date(Date.now() - QUIET_DAYS * DAY).toISOString();
  const [acts, out] = await Promise.all([
    db.from("crm_activities").select("deal_id, company_id").gte("occurred_at", since).limit(1000),
    db.from("crm_agreements").select("deal_id").in("status", ["sent", "sending"]),
  ]);
  const active = new Set<string>();
  for (const a of ok(acts)) for (const k of [a.deal_id, a.company_id]) if (k) active.add(k as string);
  for (const a of ok(out)) active.add(a.deal_id as string); // already listed under agreements
  return deals
    .filter((d) => d.updated_at < since && !active.has(d.id) && !(d.company_id && active.has(d.company_id)))
    .map((d) => {
      const n = daysBetween(arizonaDay(d.updated_at), today);
      return { id: d.id, title: d.title, detail: d.company?.name ?? "", href: `/portal/crm/deals/${d.id}`, when: `Quiet ${days(n)}`, tone: n >= 30 ? "late" as const : "soon" as const };
    });
}

/** Admins only: a Gut Check holds a prospect's numbers, which employees never see. */
async function gutChecks(db: DB, today: string): Promise<TodayItem[]> {
  const what = { review: "The assessment is ready for you to review", setup: "Their workspace needs you to finish it", failed: "The assessment didn't build" } as const;
  return (await intakesNeedingReview(db)).map((g) => {
    const left = g.callAt ? daysBetween(today, arizonaDay(g.callAt)) : null;
    return {
      id: `gut:${g.id}`, title: g.business, detail: what[g.what], href: `/portal/crm/gut-checks/${g.id}`,
      when: left == null || left < 0 ? null : left === 0 ? "Call today" : `Call in ${days(left)}`,
      tone: left != null && left >= 0 && left <= 1 ? "late" : "soon",
    };
  });
}

async function clients(db: DB, isAdmin: boolean, today: string): Promise<TodayItem[]> {
  const companies = ok(await db.from("crm_companies").select("id, name, client_id").not("client_id", "is", null).is("archived_at", null).limit(500)) as
    { id: string; name: string; client_id: string }[];
  if (!companies.length) return [];
  const ids = companies.map((c) => c.client_id);
  const [engs, items, members, invites] = await Promise.all([
    // Never fees: employees see this list.
    db.from("engagements").select("id, client_id, name, status, start_date, initial_term_end, auto_renew").in("client_id", ids).limit(500),
    db.from("onboarding_items").select("client_id, owner, due_on").in("client_id", ids).eq("status", "requested").limit(1000),
    db.from("memberships").select("client_id").in("client_id", ids).limit(1000),
    db.from("portal_invites").select("client_id").in("client_id", ids).is("accepted_at", null).is("revoked_at", null).gt("expires_at", new Date().toISOString()),
  ]);
  const hasLogin = new Set([...ok(members), ...ok(invites)].map((r) => r.client_id as string));
  const out: TodayItem[] = [];
  for (const c of companies) {
    const base = { title: c.name, href: co(c.id) };
    for (const e of ok(engs).filter((x) => x.client_id === c.client_id)) {
      const status = normalizeStatus(e.status as string), bucket = engagementBucket(status);
      if (bucket === "terminal" || isDraftEngagementStatus(status)) continue;
      const end = e.initial_term_end as string | null, start = e.start_date as string | null;
      if (status === "pending_signature" && start && start < today) {
        out.push({ ...base, id: `sig:${e.id}`, detail: "Work has started, but the agreement still shows as unsigned", when: null, tone: "late" });
      }
      if (end) {
        const left = daysBetween(today, end);
        if (left >= 0 && left <= TERM_NOTICE_DAYS) {
          out.push({ ...base, id: `end:${e.id}`, detail: `First term ends ${fmtDay(end)}${e.auto_renew ? ", then renews on its own" : ". Agree what comes next."}`, when: left === 0 ? "Today" : `In ${days(left)}`, tone: left <= 14 ? "soon" : "calm" });
        } else if (left < 0 && !e.auto_renew) {
          out.push({ ...base, id: `end:${e.id}`, detail: `First term ended ${fmtDay(end)} and nothing new is on file`, when: null, tone: "late" });
        }
      }
    }
    const open = ok(items).filter((i) => i.client_id === c.client_id);
    if (open.length) {
      const late = open.filter((i) => i.due_on && (i.due_on as string) < today).length;
      const ours = open.filter((i) => i.owner === "gbtn").length;
      out.push({
        ...base, id: `onb:${c.id}`, href: `${co(c.id)}#onboarding`,
        detail: `${open.length} onboarding item${open.length === 1 ? "" : "s"} open${ours ? `, ${ours} of them ours` : ""}`,
        when: late ? `${late} late` : null, tone: late ? "late" : "calm",
      });
    }
    if (isAdmin && !hasLogin.has(c.client_id)) {
      out.push({ ...base, id: `login:${c.id}`, href: `${co(c.id)}#portal`, detail: "Nobody there has a portal login yet", when: null, tone: "calm" });
    }
  }
  return out;
}

async function lateInvoices(db: DB, today: string): Promise<TodayItem[]> {
  const rows = ok(await db.from("crm_billing")
    .select("doc_key, kind, doc_number, due_date, balance, customer:crm_qbo_customers(name, ignored, company_id)")
    .eq("kind", "invoice").gt("balance", 0).lt("due_date", today).order("due_date").limit(200)) as unknown as {
      doc_key: string; kind: "invoice"; doc_number: string | null; due_date: string; balance: number; customer: { name: string; ignored: boolean; company_id: string | null } | null;
    }[];
  return rows.filter((r) => !r.customer?.ignored && isOverdue({ ...r, balance: Number(r.balance) }, today)).map((r) => ({
    id: r.doc_key, title: r.customer?.name ?? "Customer",
    detail: `Invoice ${r.doc_number ?? ""} has ${Number(r.balance).toLocaleString("en-US", { style: "currency", currency: "USD" })} unpaid`.replace("  ", " "),
    href: r.customer?.company_id ? co(r.customer.company_id) : "/portal/crm/profit", ...dueLabel(r.due_date, today),
  }));
}

async function meetings(db: DB, me: string, today: string): Promise<TodayMeeting[] | null> {
  const start = `${today}T07:00:00.000Z`, end = `${addDays(today, 1)}T07:00:00.000Z`;
  const { data, error } = await db.from("crm_calendar_events")
    .select("id, subject, location, web_link, is_all_day, starts_at, ends_at, contact_id, company:crm_companies(id, name)")
    .eq("user_id", me).lt("starts_at", end).gt("ends_at", `${today}T00:00:00.000Z`).order("starts_at").limit(50);
  if (error) {
    console.error("[crm-today] meetings", error.code ?? "no-code");
    return null;
  }
  const time = (iso: string) => new Date(iso).toLocaleTimeString("en-US", { timeZone: "America/Phoenix", hour: "numeric", minute: "2-digit" });
  return ((data ?? []) as unknown as {
    id: string; subject: string | null; location: string | null; web_link: string | null; is_all_day: boolean; starts_at: string; ends_at: string;
    contact_id: string | null; company: { id: string; name: string } | null;
  }[])
    // All day events are dates at midnight UTC; timed ones follow the Arizona day.
    .filter((m) => m.is_all_day ? m.starts_at.slice(0, 10) <= today && m.ends_at.slice(0, 10) > today : Date.parse(m.ends_at) > Date.parse(start))
    .map((m) => ({
      id: m.id, subject: m.subject ?? "Meeting", time: m.is_all_day ? "All day" : `${time(m.starts_at)} to ${time(m.ends_at)}`,
      company: m.company?.name ?? null, href: m.company ? co(m.company.id) : m.contact_id ? `/portal/crm/contacts/${m.contact_id}` : null,
      location: m.location, link: m.web_link,
    }));
}

/** Gate with requireStaff() first. `db` is the service-role client. */
export async function loadToday(db: DB, session: SessionContext, opts: { everyone: boolean }): Promise<Today> {
  const today = arizonaToday();
  const me = session.user.id;
  const [m, ...sections] = await Promise.all([
    meetings(db, me, today),
    ...(session.isAdmin ? [section("gut-checks", "Gut Checks", "/portal/crm/gut-checks", () => gutChecks(db, today))] : []),
    section("tasks", opts.everyone ? "Everyone's tasks" : "Your tasks", "/portal/crm/tasks", () => tasks(db, me, opts.everyone, today)),
    section("agreements", "Agreements", "/portal/crm/agreements", () => agreements(db, session.isAdmin, today)),
    section("clients", "Clients", "/portal/crm/companies", () => clients(db, session.isAdmin, today)),
    ...(session.isAdmin ? [section("invoices", "Late invoices", "/portal/crm/profit", () => lateInvoices(db, today))] : []),
    section("deals", "Deals gone quiet", "/portal/crm/deals", () => quietDeals(db, today)),
    section("leads", "New leads", "/portal/crm/contacts?stage=lead", () => leads(db, today)),
  ]);
  return { meetings: m, sections, openCount: sections.reduce((n, s) => n + s.items.length + s.more, 0) };
}
