import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { provisionClientFromName } from "@/lib/crm/engagements";
import { CONTACT_NOTIFY_TO, emailLayout, sendEmail } from "@/lib/email";
import { createInvite, findUserByEmail } from "@/lib/portal-invites/service";
import { site } from "@/lib/site";
import { createAdminClient } from "@/lib/supabase/admin";
import { assess, type SubmissionRow } from "./assess";
import { callTime, isOpen, type Intake } from "./model";

// From a Gut Check form to an assessment waiting for review (migration 0050).
//
//   form sent + review booked  ->  prospect workspace + portal invite
//   they connect or upload     ->  assessment due 15 minutes after the last change
//   assessment built           ->  one email to GBTN, and it shows in Acquire
//
// Everything is worked out again from what's saved (`reconcile`), so a Calendly
// delivery that comes twice, late or out of order can't make a second workspace.
//
// NOT a gate: this uses the service role. Pages and actions check first.
//
// Two rules that keep one client's data away from another:
//   1. A prospect always gets a NEW workspace. The company name on a public form
//      is whatever someone typed, so it never opens an existing one.
//   2. An email that already has a login is left for a person. Otherwise a public
//      form could quietly add a workspace to somebody's account.

type DB = SupabaseClient;
const TABLE = "gut_check_intakes";
const MISSING = new Set(["PGRST205", "42P01"]);
const COLUMNS =
  "id, submission_id, client_id, crm_contact_id, invitee_uri, call_at, call_status, setup_status, setup_error, setup_attempts, invited_at, owner_done_at, build_status, build_after, build_started_at, build_attempts, build_error, assessment, built_at, notified_at, reviewed_at, created_at";
const DAY = 86_400_000;
const MAX_TRIES = 3;
const STUCK_MS = 15 * 60_000;
const SETTLE_MIN = 15;

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const iso = (ms: number) => new Date(ms).toISOString();
const reviewUrl = (id: string) => `${site.canonicalUrl}/portal/crm/gut-checks/${id}`;

function ok<T>(what: string, res: { data: T | null; error: { message: string; code?: string } | null }): T {
  if (res.error) throw new Error(`${what}: ${res.error.code ?? "no-code"} ${res.error.message}`);
  return res.data as T;
}

/** A client's intake while it's still open, else null. Null too until migration 0050 is run. */
export async function openIntake(clientId: string): Promise<Intake | null> {
  const { data, error } = await createAdminClient().from(TABLE).select(COLUMNS).eq("client_id", clientId).maybeSingle();
  if (error) {
    if (!MISSING.has(error.code)) console.error("[gut-check-intake] read:", error.message);
    return null;
  }
  const row = data as unknown as Intake | null;
  return row && isOpen(row) ? row : null;
}

/** Where connecting a system should send someone back to. Staff always work from Vantage. */
export async function connectHome(clientId: string | null | undefined, isAdmin: boolean): Promise<string> {
  return clientId && !isAdmin && (await openIntake(clientId)) ? "/portal/get-started" : "/portal/vantage";
}

/** Something new came in, so build again once it goes quiet. Never throws. */
export async function touchIntake(clientId: string, minutes = SETTLE_MIN): Promise<void> {
  try {
    const intake = await openIntake(clientId);
    if (!intake) return;
    await createAdminClient().from(TABLE).update({ build_after: iso(Date.now() + minutes * 60_000), build_attempts: 0 }).eq("id", intake.id);
  } catch (e) {
    console.error("[gut-check-intake] touch:", e instanceof Error ? e.message : "failed");
  }
}

export async function markOwnerDone(clientId: string): Promise<boolean> {
  const intake = await openIntake(clientId);
  if (!intake) return false;
  const now = iso(Date.now());
  ok("intake", await createAdminClient().from(TABLE).update({ owner_done_at: now, build_after: now, build_attempts: 0 }).eq("id", intake.id));
  return true;
}

// ── Bookings ─────────────────────────────────────────────────────────────────

type Booking = { invitee_uri: string; contact_id: string; starts_at: string };

/** Match booked reviews to Gut Check submissions, and keep call times current. */
async function reconcile(db: DB): Promise<void> {
  const since = iso(Date.now() - 3_600_000);
  const bookings = ok("bookings", await db.from("crm_bookings").select("invitee_uri, contact_id, starts_at")
    .eq("status", "scheduled").gt("starts_at", since).not("contact_id", "is", null).order("starts_at").limit(200)) as Booking[];
  const next = new Map<string, Booking>();
  for (const b of bookings) if (!next.has(b.contact_id)) next.set(b.contact_id, b);

  const intakes = ok("intakes", await db.from(TABLE).select("id, submission_id, crm_contact_id, invitee_uri, call_at, call_status")
    .or(`call_at.gt.${since},call_at.is.null${next.size ? `,crm_contact_id.in.(${[...next.keys()].join(",")})` : ""}`).limit(500)) as
    Pick<Intake, "id" | "submission_id" | "crm_contact_id" | "invitee_uri" | "call_at" | "call_status">[];
  const mine = new Map(intakes.map((i) => [i.crm_contact_id, i]));

  const subs = next.size
    ? (ok("submissions", await db.from("gut_check_submissions").select("id, crm_contact_id")
        .in("crm_contact_id", [...next.keys()]).neq("status", "declined").gt("created_at", iso(Date.now() - 90 * DAY))
        .order("created_at", { ascending: false }).limit(500)) as { id: string; crm_contact_id: string }[])
    : [];

  for (const [contactId, b] of next) {
    const sub = subs.find((s) => s.crm_contact_id === contactId);
    const have = mine.get(contactId);
    const call = { invitee_uri: b.invitee_uri, call_at: b.starts_at, call_status: "scheduled" };
    if (have) {
      const moved = have.invitee_uri !== b.invitee_uri || Date.parse(have.call_at ?? "") !== Date.parse(b.starts_at) || have.call_status !== "scheduled";
      // They sent the form again: the newest answers are the ones to assess.
      const again = sub && sub.id !== have.submission_id;
      if (moved || again) ok("intake", await db.from(TABLE).update({ ...call, ...(again ? { submission_id: sub.id, build_after: iso(Date.now()) } : {}) }).eq("id", have.id));
    } else if (sub) {
      // Two runs at once: the unique contact and submission let only one through.
      const { error } = await db.from(TABLE).insert({ submission_id: sub.id, crm_contact_id: contactId, ...call });
      if (error && error.code !== "23505") throw new Error(`intake: ${error.message}`);
    }
  }
  for (const i of intakes) {
    if (i.call_status !== "scheduled" || !i.invitee_uri || !i.crm_contact_id || next.has(i.crm_contact_id)) continue;
    if (Date.parse(i.call_at ?? "") > Date.now()) ok("intake", await db.from(TABLE).update({ call_status: "cancelled" }).eq("id", i.id));
  }
}

// ── Workspace and invite ─────────────────────────────────────────────────────

/** A reason that a retry can't fix, written for the person who will. */
class NeedsPerson extends Error {}

async function setUp(db: DB, id: string): Promise<void> {
  const now = iso(Date.now());
  const claim = ok("intake", await db.from(TABLE).update({ setup_lock_until: iso(Date.now() + 5 * 60_000) })
    .eq("id", id).eq("setup_status", "pending").or(`setup_lock_until.is.null,setup_lock_until.lt.${now}`).select(COLUMNS).maybeSingle()) as Intake | null;
  if (!claim) return;
  const save = async (row: Record<string, unknown>) => ok("intake", await db.from(TABLE).update(row).eq("id", id));

  const sub = ok("submission", await db.from("gut_check_submissions").select("id, name, business_name, email, status, created_at").eq("id", claim.submission_id).single()) as
    { id: string; name: string; business_name: string; email: string; status: string; created_at: string };
  try {
    const login = await findUserByEmail(db, sub.email.toLowerCase());
    if (login && claim.client_id) {
      // An earlier try sent the invite and they've already used it, so this is done.
      const joined = ok("membership", await db.from("memberships").select("user_id").eq("user_id", login.id).eq("client_id", claim.client_id).maybeSingle());
      if (joined) return void (await save({ setup_status: "done", setup_error: null, setup_lock_until: null, invited_at: claim.invited_at ?? now }));
    }
    if (login) {
      throw new NeedsPerson("This email already has a portal login, so nothing was created. If they're a client, use their own workspace.");
    }
    let clientId = claim.client_id;
    if (!clientId) {
      clientId = await provisionClientFromName(db, sub.business_name);
      await save({ client_id: clientId });
    }
    await linkCompany(db, claim.crm_contact_id, clientId, sub.created_at);
    const invite = await createInvite(db, {
      clientId, email: sub.email.toLowerCase(), fullName: sub.name, role: "admin", crmContactId: claim.crm_contact_id, actorId: null,
      copy: {
        subject: "Get ready for your Gut Check review",
        ctaLabel: "Set up your login",
        bodyHtml: `
          <p style="margin:0 0 12px">${claim.call_at ? `Your 30 minute review is ${esc(callTime(claim.call_at))}. ` : ""}Connect your numbers before then and we'll have your Gut Check ready when we talk.</p>
          <p style="margin:0 0 12px">Set up a login, then connect whatever you use: QuickBooks, Jobber, Housecall Pro or GoHighLevel. You can also upload Excel files. It takes about ten minutes.</p>
          <p style="margin:0">Every connection is read only. We can't change anything in your systems.</p>`,
      },
    });
    if (invite.kind === "invited" && !invite.emailed) throw new Error("The invite email didn't send.");
    await save({ setup_status: "done", setup_error: null, setup_lock_until: null, invited_at: iso(Date.now()) });
    if (sub.status === "new") await db.from("gut_check_submissions").update({ status: "snapshot_pending" }).eq("id", sub.id).eq("status", "new");
  } catch (e) {
    const attempts = claim.setup_attempts + 1;
    const message = (e instanceof Error ? e.message : "Setup failed.").slice(0, 300);
    const stop = e instanceof NeedsPerson || attempts >= MAX_TRIES;
    console.error("[gut-check-intake] setup:", message);
    await save({ setup_status: stop ? "needs_person" : "pending", setup_error: message, setup_attempts: attempts, setup_lock_until: null });
    if (stop) {
      await tell(`Gut Check needs you: ${sub.business_name}`, "A Gut Check needs you", `<p style="margin:0">${esc(sub.business_name)} booked a review, but their workspace isn't set up. ${esc(message)}</p>`, id);
    }
  }
}

/**
 * Tie the workspace to the CRM company, only when this form created that company.
 * Forms match companies by name, so an older one may be a different business.
 */
async function linkCompany(db: DB, contactId: string | null, clientId: string, submittedAt: string): Promise<void> {
  if (!contactId) return;
  const contact = ok("contact", await db.from("crm_contacts").select("company_id").eq("id", contactId).maybeSingle()) as { company_id: string | null } | null;
  if (!contact?.company_id) return;
  const others = await db.from("crm_contacts").select("id", { count: "exact", head: true }).eq("company_id", contact.company_id).neq("id", contactId);
  if (others.error || others.count) return;
  await db.from("crm_companies").update({ client_id: clientId }).eq("id", contact.company_id).is("client_id", null).gte("created_at", submittedAt);
}

async function tell(subject: string, heading: string, bodyHtml: string, id: string): Promise<boolean> {
  const sent = await sendEmail({ to: CONTACT_NOTIFY_TO, subject, html: emailLayout({ heading, bodyHtml, ctaLabel: "Open it", ctaUrl: reviewUrl(id) }) });
  if (!sent.ok) console.error("[gut-check-intake] email failed");
  return sent.ok;
}

/** Match bookings and set up any workspace still waiting. Safe to run at any time. */
export async function runIntake(db: DB = createAdminClient()): Promise<number> {
  await reconcile(db);
  const waiting = ok("intakes", await db.from(TABLE).select("id").eq("setup_status", "pending").eq("call_status", "scheduled")
    .order("created_at").limit(5)) as { id: string }[];
  for (const w of waiting) await setUp(db, w.id);
  return waiting.length;
}

/** After a booking arrives. Never throws: the cron does the same work every few minutes. */
export async function intakeAfterBooking(): Promise<void> {
  try {
    await runIntake();
  } catch (e) {
    // Until migration 0050 is run this is the missing table, every time.
    console.error("[gut-check-intake] booking:", e instanceof Error ? e.message : "failed");
  }
}

/** An admin sets one up by hand, for someone who never booked or booked with another email. */
export async function startByHand(submissionId: string): Promise<string> {
  const db = createAdminClient();
  const sub = ok("submission", await db.from("gut_check_submissions").select("id, crm_contact_id").eq("id", submissionId).single()) as { id: string; crm_contact_id: string | null };
  let { data: row } = await db.from(TABLE).select("id").eq("submission_id", sub.id).maybeSingle();
  if (!row && sub.crm_contact_id) ({ data: row } = await db.from(TABLE).select("id").eq("crm_contact_id", sub.crm_contact_id).maybeSingle());
  row ??= ok("intake", await db.from(TABLE).insert({ submission_id: sub.id, crm_contact_id: sub.crm_contact_id }).select("id").single());
  const id = row!.id as string;
  ok("intake", await db.from(TABLE).update({ setup_status: "pending", setup_attempts: 0, setup_error: null }).eq("id", id).neq("setup_status", "done"));
  await setUp(db, id);
  return id;
}

// ── Assessments ──────────────────────────────────────────────────────────────

/** Build one now. `force` is an admin's button, and skips the wait. Returns why not, or null when built. */
export async function buildOne(id: string, force: boolean, db: DB = createAdminClient()): Promise<string | null> {
  const current = ok("intake", await db.from(TABLE).select(COLUMNS).eq("id", id).maybeSingle()) as Intake | null;
  if (!current?.client_id) return "There's no workspace to read yet.";
  if (current.build_status === "building" && Date.now() - Date.parse(current.build_started_at ?? "") < STUCK_MS) return "It's already being built. Give it a few minutes.";

  const started = iso(Date.now());
  const attempts = force ? 1 : current.build_attempts + 1;
  let claim = db.from(TABLE).update({ build_status: "building", build_started_at: started, build_after: null, build_attempts: attempts }).eq("id", id).eq("build_status", current.build_status);
  claim = current.build_started_at ? claim.eq("build_started_at", current.build_started_at) : claim.is("build_started_at", null);
  if (!(ok("intake", await claim.select("id")) as unknown[]).length) return "It's already being built. Give it a few minutes.";
  // Only the run that still holds the claim may save, so a stuck one can't come back and overwrite a newer build.
  const save = async (row: Record<string, unknown>) =>
    (ok("intake", await db.from(TABLE).update(row).eq("id", id).eq("build_started_at", started).select("id")) as unknown[]).length > 0;

  try {
    const sub = ok("submission", await db.from("gut_check_submissions").select("*").eq("id", current.submission_id).single()) as SubmissionRow;
    const assessment = await assess(db, sub, current.client_id, Date.now() + 120_000);
    const saved = await save({ assessment, built_at: iso(Date.now()), build_status: "ready", build_error: null, build_attempts: 0, reviewed_at: null, reviewed_by: null });
    if (saved && !current.notified_at) {
      const read = assessment.sources.filter((s) => s.state === "read" || s.state === "attached").map((s) => s.name);
      const sent = await tell(
        `Gut Check ready to review: ${sub.business_name}`,
        "A Gut Check is ready for you",
        `<p style="margin:0 0 12px">${esc(String(sub.business_name))}${current.call_at && current.call_status === "scheduled" ? `, on ${esc(callTime(current.call_at))}` : ""}.</p>
         <p style="margin:0">They sent: ${read.length ? esc([...new Set(read)].join(", ")) : "only their form answers so far"}. It's a draft for you. The owner can't see it.</p>`,
        id
      );
      if (sent) await db.from(TABLE).update({ notified_at: iso(Date.now()) }).eq("id", id);
    }
    return null;
  } catch (e) {
    const message = (e instanceof Error ? e.message : "The build failed.").slice(0, 300);
    console.error("[gut-check-intake] build:", message);
    const again = !force && attempts < MAX_TRIES;
    await save({ build_status: again ? "waiting" : "failed", build_error: message, ...(again ? { build_after: iso(Date.now() + 10 * 60_000) } : {}) });
    return "The build failed. The reason is on the page.";
  }
}

/** The cron: finish setups, then build whatever is due while there's time. */
export async function runDue(budgetMs = 100_000): Promise<{ setups: number; built: number; failed: number }> {
  const db = createAdminClient();
  const start = Date.now();
  const setups = await runIntake(db);
  const now = iso(start);

  // A build that never finished, such as one the platform cut off.
  const stuck = ok("intakes", await db.from(TABLE).select("id, build_attempts, build_started_at").eq("build_status", "building").lt("build_started_at", iso(start - STUCK_MS)).limit(20)) as
    Pick<Intake, "id" | "build_attempts" | "build_started_at">[];
  for (const s of stuck) {
    const retry = s.build_attempts < MAX_TRIES;
    ok("intake", await db.from(TABLE).update(retry ? { build_status: "waiting", build_after: now } : { build_status: "failed", build_error: "It ran out of time." })
      .eq("id", s.id).eq("build_started_at", s.build_started_at!));
  }
  // The call is tomorrow and nothing came in: a draft from the answers beats none.
  ok("intakes", await db.from(TABLE).update({ build_after: now }).eq("setup_status", "done").eq("build_status", "waiting").eq("call_status", "scheduled")
    .is("build_after", null).gt("call_at", now).lt("call_at", iso(start + DAY)));

  const due = ok("intakes", await db.from(TABLE).select("id").lte("build_after", now).not("client_id", "is", null).neq("build_status", "building").order("build_after").limit(10)) as { id: string }[];
  let built = 0, failed = 0;
  for (const d of due) {
    if (Date.now() - start > budgetMs) break;
    if (await buildOne(d.id, false, db)) failed++;
    else built++;
  }
  return { setups, built, failed };
}

// ── The review queue ─────────────────────────────────────────────────────────

export type QueueRow = {
  submissionId: string; name: string; business: string; revenueBand: string; submittedAt: string;
  intake: Omit<Intake, "assessment"> | null;
};
const LIST_COLUMNS = COLUMNS.replace(", assessment", "");

/** Every recent submission with where it's up to. Null until migration 0050 is run. */
export async function listQueue(): Promise<QueueRow[] | null> {
  const db = createAdminClient();
  const subs = await db.from("gut_check_submissions").select("id, name, business_name, revenue_band, created_at").neq("status", "declined").order("created_at", { ascending: false }).limit(100);
  const rows = ok("submissions", subs) as { id: string; name: string; business_name: string; revenue_band: string; created_at: string }[];
  const res = await db.from(TABLE).select(LIST_COLUMNS).in("submission_id", rows.length ? rows.map((r) => r.id) : ["00000000-0000-0000-0000-000000000000"]);
  if (res.error && MISSING.has(res.error.code)) return null;
  const by = new Map((ok("intakes", res) as unknown as Omit<Intake, "assessment">[]).map((i) => [i.submission_id, i]));
  return rows.map((r) => ({
    submissionId: r.id, name: r.name, business: r.business_name, revenueBand: r.revenue_band, submittedAt: r.created_at, intake: by.get(r.id) ?? null,
  }));
}

export async function getIntake(id: string): Promise<{ intake: Intake; submission: SubmissionRow } | null> {
  const db = createAdminClient();
  const res = await db.from(TABLE).select(COLUMNS).eq("id", id).maybeSingle();
  if (res.error && (MISSING.has(res.error.code) || res.error.code === "22P02")) return null;
  const intake = ok("intake", res) as unknown as Intake | null;
  if (!intake) return null;
  return { intake, submission: ok("submission", await db.from("gut_check_submissions").select("*").eq("id", intake.submission_id).single()) as SubmissionRow };
}

export async function setReviewed(id: string, userId: string, reviewed: boolean): Promise<void> {
  ok("intake", await createAdminClient().from(TABLE).update({ reviewed_at: reviewed ? iso(Date.now()) : null, reviewed_by: reviewed ? userId : null }).eq("id", id));
}

/** What needs Tyler, for the Today screen. */
export async function intakesNeedingReview(db: DB): Promise<{ id: string; business: string; callAt: string | null; what: "review" | "setup" | "failed" }[]> {
  const res = await db.from(TABLE).select("id, call_at, setup_status, build_status, reviewed_at, submission:gut_check_submissions(business_name)")
    .or("setup_status.eq.needs_person,build_status.eq.failed,and(build_status.eq.ready,reviewed_at.is.null)").order("call_at", { nullsFirst: false }).limit(50);
  if (res.error && MISSING.has(res.error.code)) return [];
  return (ok("intakes", res) as unknown as { id: string; call_at: string | null; setup_status: string; build_status: string; submission: { business_name: string } | null }[]).map((r) => ({
    id: r.id, business: r.submission?.business_name ?? "Gut Check", callAt: r.call_at,
    what: r.setup_status === "needs_person" ? "setup" : r.build_status === "failed" ? "failed" : "review",
  }));
}
