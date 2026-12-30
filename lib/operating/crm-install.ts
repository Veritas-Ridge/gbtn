import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { sessionCan, type SessionContext } from "@/lib/auth";
import { provisionClientFromName } from "@/lib/crm/engagements";
import { emailLayout, sendEmail } from "@/lib/email";
import { findUserByEmail } from "@/lib/portal-invites/service";
import { createAdminClient } from "@/lib/supabase/admin";
import { OperatingError } from "./clockify";
import type { CrmInstall } from "./crm-app";
import { ghlLocation } from "./gohighlevel";
import { connectCrm, LocationTaken, locationHolder, sealed, syncOperating } from "./service";

// An install from the HighLevel Marketplace whose owner may not have a Vantage
// login yet (migration 0052). The tokens wait here, sealed, for up to an hour.
//
//   callback  ->  pending install + a claim value in this browser's cookie
//   new here  ->  an emailed link proves the address and makes the login
//   signed in ->  they see the location's name, pick a workspace and confirm
//
// What finishes an install is the claim cookie AND a signed in person who is an
// admin of the workspace. Company names, location names and any email HighLevel
// sends are never used to decide who someone is or which workspace is theirs.
//
// Uses the service role. finishInstall checks access itself; everything else is
// gated by a secret only that browser, or that inbox, has.

export const CLAIM_COOKIE = "gbtn_crm_claim";
export const CLAIM_PATH = "/connect/crm";
export const CLAIM_TTL_MS = 60 * 60 * 1000;
const MAX_SENDS = 3;
const SECRET_RE = /^[A-Za-z0-9_-]{43}$/;
const TABLE = "crm_pending_installs";
const hash = (v: string) => createHash("sha256").update(v).digest("hex");
const secret = () => randomBytes(32).toString("base64url");
const table = () => createAdminClient().from(TABLE);
const now = () => new Date().toISOString();
const siteUrl = () => (process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000").replace(/\/$/, "");
const OOPS = "Something went wrong. Try again in a minute.";
const oops = (what: string, e: { message?: string } | null) => {
  console.error(`[crm-install] ${what}:`, e?.message ?? "failed");
  return { ok: false as const, error: OOPS };
};
const TIMED_OUT = "This connection timed out. Start again from Connect.";

/** The location's name, to show which one is connected. Never worth failing an install over. */
export const locationName = (i: CrmInstall): Promise<string | null> => ghlLocation(i.access, i.locationId).then((l) => l.name, () => null);

export const asConnection = (i: CrmInstall, name: string | null) => {
  const s = sealed(i);
  return { locationId: i.locationId, locationName: name, companyId: i.companyId, secret: s.secret, accessToken: s.access_token, accessExpiresAt: s.access_expires_at };
};

export async function deleteExpired(): Promise<void> {
  const { error } = await table().delete().lt("expires_at", now());
  if (error) console.error("[crm-install] cleanup:", error.message);
}

/** The claim value for the cookie. Only its hash is kept. */
export async function savePending(i: CrmInstall, userId: string | null): Promise<string> {
  await deleteExpired();
  const claim = secret();
  const c = asConnection(i, await locationName(i));
  const { error } = await table().insert({
    claim_hash: hash(claim), location_id: c.locationId, location_name: c.locationName, company_id: c.companyId,
    secret: c.secret, access_token: c.accessToken, access_expires_at: c.accessExpiresAt,
    user_id: userId, expires_at: new Date(Date.now() + CLAIM_TTL_MS).toISOString(),
  });
  if (error) throw new Error(`${TABLE}: ${error.message}`);
  return claim;
}

export type Pending = { id: string; locationId: string; locationName: string | null; userId: string | null; signupCompany: string | null; loginMade: boolean; sends: number };

const COLUMNS = "id, location_id, location_name, user_id, signup_company, signup_used_at, signup_sends";
type PendingRow = { id: string; location_id: string; location_name: string | null; user_id: string | null; signup_company: string | null; signup_used_at: string | null; signup_sends: number };

export async function openPending(claim: string | undefined): Promise<Pending | null> {
  if (!claim || !SECRET_RE.test(claim)) return null;
  const { data, error } = await table().select(COLUMNS).eq("claim_hash", hash(claim)).is("claimed_at", null).gt("expires_at", now()).maybeSingle();
  if (error) throw new Error(`${TABLE}: ${error.message}`);
  const r = data as PendingRow | null;
  return r && {
    id: r.id, locationId: r.location_id, locationName: r.location_name, userId: r.user_id,
    signupCompany: r.signup_company, loginMade: Boolean(r.signup_used_at), sends: r.signup_sends,
  };
}

/** HighLevel uninstalled it before anyone finished here. */
export async function dropPending(u: { locationId: string | null; companyId: string | null; at: string | null }): Promise<void> {
  let q = table().delete();
  q = u.locationId ? q.eq("location_id", u.locationId) : q.eq("company_id", u.companyId ?? "");
  if (u.at) q = q.lte("created_at", u.at);
  const { error } = await q;
  if (error) throw new Error(`${TABLE}: ${error.message}`);
}

// ── A new person's login ─────────────────────────────────────────────────────

type Done = { ok: true } | { ok: false; error: string };

/**
 * Email a link that proves the address. The answer is the same whether or not the
 * address already has a login, so this can't be used to find out who does.
 */
export async function requestSignup(claim: string | undefined, input: { name: string; email: string; company: string }): Promise<Done> {
  const p = await openPending(claim);
  if (!p) return { ok: false, error: TIMED_OUT };
  if (p.loginMade || p.userId) return { ok: false, error: "This connection already has a login. Sign in to finish." };
  if (p.sends >= MAX_SENDS) return { ok: false, error: "We've sent as many emails as we can for this connection. Check your spam folder, or start again from Connect." };

  const db = createAdminClient();
  const token = secret();
  // Claims this send first, so pressing the button many times can't send many emails.
  const { data: mine, error } = await table()
    .update({ signup_email: input.email, signup_name: input.name, signup_company: input.company, signup_hash: hash(token), signup_sends: p.sends + 1 })
    .eq("id", p.id).eq("signup_sends", p.sends).is("signup_used_at", null).select("id");
  if (error) return oops("signup", error);
  if (!mine.length) return { ok: false, error: "An email is already on its way." };

  const existing = await findUserByEmail(db, input.email);
  const sent = await sendEmail(existing ? hasLoginEmail(input.email) : confirmEmail(input.email, token));
  return sent.ok ? { ok: true } : { ok: false, error: "The email didn't send. Check the address and try again." };
}

// Nothing the person typed goes in either email, so neither can carry someone else's message.
const confirmEmail = (to: string, token: string) => ({
  to,
  subject: "Confirm your email for Vantage",
  html: emailLayout({
    heading: "Confirm your email",
    bodyHtml: `<p style="margin:0 0 12px">You're connecting your CRM to Vantage, the client portal from Growth by the Numbers. Confirm this is your email and choose a password.</p>
      <p style="margin:0">Then go back to the browser where you started. Your connection is waiting there.</p>`,
    ctaLabel: "Confirm and choose a password",
    ctaUrl: `${siteUrl()}${CLAIM_PATH}/confirm/${token}`,
    footnote: "This link works for up to an hour. If you didn't ask for it, you can ignore this email and nothing will happen.",
  }),
});
const hasLoginEmail = (to: string) => ({
  to,
  subject: "You already have a Vantage login",
  html: emailLayout({
    heading: "You already have a login",
    bodyHtml: `<p style="margin:0">Someone, hopefully you, asked to set up Vantage with this email. It already has a login. Go back to the browser where you started and choose Sign in.</p>`,
    footnote: "If this wasn't you, you can ignore this email. Nothing about your login has changed.",
  }),
});

export async function openSignup(token: string): Promise<{ email: string } | null> {
  if (!SECRET_RE.test(token)) return null;
  const { data, error } = await table().select("signup_email").eq("signup_hash", hash(token)).is("signup_used_at", null).is("claimed_at", null).gt("expires_at", now()).maybeSingle();
  if (error) throw new Error(`${TABLE}: ${error.message}`);
  return data ? { email: data.signup_email as string } : null;
}

/**
 * Make the login. This doesn't attach anything: the person who has this inbox
 * might not be the one who started the install.
 */
export async function acceptSignup(token: string, password: string): Promise<{ ok: true; email: string; pendingId: string } | { ok: false; error: string }> {
  const gone = { ok: false as const, error: "This link has expired or was already used. Start again from Connect." };
  if (!SECRET_RE.test(token)) return gone;
  const { data: p, error } = await table().update({ signup_used_at: now() })
    .eq("signup_hash", hash(token)).is("signup_used_at", null).is("claimed_at", null).gt("expires_at", now())
    .select("id, signup_email, signup_name").maybeSingle();
  if (error) return oops("password", error);
  if (!p) return gone;

  const db = createAdminClient();
  const { data: made, error: uErr } = await db.auth.admin.createUser({
    email: p.signup_email, password, email_confirm: true, user_metadata: { full_name: p.signup_name },
  });
  if (uErr || !made.user) {
    await table().update({ signup_used_at: null }).eq("id", p.id);
    if (/already.*(registered|exists)|exists/i.test(uErr?.message ?? "")) return { ok: false, error: "This email already has a login. Go back to the browser where you started and sign in." };
    if (/password/i.test(uErr?.message ?? "")) return { ok: false, error: "Choose a stronger password." };
    return oops("login", uErr);
  }
  // From here only this person can finish the install.
  const { error: bErr } = await table().update({ user_id: made.user.id }).eq("id", p.id);
  if (bErr) console.error("[crm-install] bind:", bErr.message);
  return { ok: true, email: p.signup_email, pendingId: p.id };
}

// ── Finishing ────────────────────────────────────────────────────────────────

/** Someone else signed in on this browser after the install was tied to a person. */
export const isTheirs = (p: Pending, userId: string) => p.userId === null || p.userId === userId;

export type FinishResult = { ok: true; clientId: string } | { ok: false; error: string };

/**
 * Attach a waiting install to a workspace: one this person is an admin of, or a
 * new one. The claim works once.
 */
export async function finishInstall(claim: string | undefined, session: SessionContext, target: { clientId: string } | { newName: string }): Promise<FinishResult> {
  // GBTN employees work the CRM and hold no client data.
  if (session.isEmployee) return { ok: false, error: "Staff logins can't connect a location. Sign in as the client." };
  if ("clientId" in target && !sessionCan(session, target.clientId, "manage_users")) return { ok: false, error: "You need to be an admin of that workspace." };
  const p = await openPending(claim);
  if (!p) return { ok: false, error: TIMED_OUT };
  if (!isTheirs(p, session.user.id)) return { ok: false, error: "Someone else started this connection. Start again from Connect." };

  const holder = await locationHolder(p.locationId);
  if (holder && !("clientId" in target && target.clientId === holder)) {
    return { ok: false, error: sessionCan(session, holder, "manage_users") ? "This location is already connected to another of your workspaces. Choose that one, or disconnect it there first." : TAKEN };
  }

  const take = table().update({ claimed_at: now(), user_id: session.user.id }).eq("id", p.id).is("claimed_at", null).gt("expires_at", now());
  const { data: row, error } = await (p.userId ? take.eq("user_id", p.userId) : take.is("user_id", null))
    .select("location_id, location_name, company_id, secret, access_token, access_expires_at").maybeSingle();
  if (error) return oops("claim", error);
  if (!row) return { ok: false, error: TIMED_OUT };

  const db = createAdminClient();
  let made: string | null = null;
  try {
    if ("newName" in target) {
      made = await provisionClientFromName(db, target.newName, "crm_marketplace");
      const { error: mErr } = await db.from("memberships").insert({ user_id: session.user.id, client_id: made, role: "admin" });
      if (mErr) throw new Error(`memberships: ${mErr.message}`);
    }
    const clientId = "clientId" in target ? target.clientId : made!;
    await connectCrm(clientId, {
      locationId: row.location_id, locationName: row.location_name, companyId: row.company_id,
      secret: row.secret, accessToken: row.access_token, accessExpiresAt: row.access_expires_at,
    }, session.user.id);
    // Used. The tokens now live on the connection and nowhere else.
    const { error: dErr } = await table().delete().eq("id", p.id);
    if (dErr) console.error("[crm-install] delete:", dErr.message);
    // A first read that fails is recorded on the connection and shown on the page.
    await syncOperating(clientId, "gohighlevel").catch(() => null);
    return { ok: true, clientId };
  } catch (e) {
    // Only ever removes the empty workspace made a moment ago.
    if (made) await db.from("clients").delete().eq("id", made);
    await table().update({ claimed_at: null }).eq("id", p.id);
    if (e instanceof LocationTaken) return { ok: false, error: TAKEN };
    if (e instanceof OperatingError) return { ok: false, error: e.message };
    console.error("[crm-install] finish:", e instanceof Error ? e.message : "failed");
    return { ok: false, error: OOPS };
  }
}

export const TAKEN = "This location is already connected to a workspace you can't open, so nothing was changed. Ask whoever set it up to add you, or to disconnect it.";
