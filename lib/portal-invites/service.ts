import "server-only";
import { createHash, randomBytes } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { emailLayout, sendEmail } from "@/lib/email";
import type { ClientRole } from "@/lib/permissions";

// Portal invites. The person picks their own password from a private link, so
// nobody at GBTN ever sets or sends one. The account is created only when they
// accept. Only a hash of the link's token is stored.
//
// Takes the service-role db and does not check access; callers gate first. The
// one public path, acceptInvite, is gated by the token itself.

type DB = SupabaseClient;
export const INVITE_DAYS = 14;
const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;
const hash = (t: string) => createHash("sha256").update(t).digest("hex");
const site = () => (process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000").replace(/\/$/, "");
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export type PortalLogin = { userId: string; name: string; email: string; role: ClientRole; lastSignIn: string | null };
export type PendingInvite = { id: string; name: string; email: string; role: ClientRole; expiresAt: string; expired: boolean };

export async function findUserByEmail(db: DB, email: string) {
  for (let page = 1; ; page++) {
    const { data, error } = await db.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) throw new Error("Couldn't check for an existing login.");
    const hit = data.users.find((u) => u.email?.toLowerCase() === email);
    if (hit || data.users.length < 1000) return hit ?? null;
  }
}

export async function listPortalAccess(db: DB, clientId: string): Promise<{ logins: PortalLogin[]; invites: PendingInvite[] }> {
  const [members, invites] = await Promise.all([
    db.from("memberships").select("user_id, role").eq("client_id", clientId),
    db.from("portal_invites").select("id, full_name, email, role, expires_at").eq("client_id", clientId)
      .is("accepted_at", null).is("revoked_at", null).order("created_at", { ascending: false }),
  ]);
  if (members.error || invites.error) throw new Error("Couldn't load portal logins.");
  const logins = (await Promise.all((members.data ?? []).map(async (m) => {
    const { data } = await db.auth.admin.getUserById(m.user_id as string);
    const u = data?.user;
    return u ? {
      userId: u.id, email: u.email ?? "", name: (u.user_metadata?.full_name as string | undefined) || u.email || "No name",
      role: m.role as ClientRole, lastSignIn: u.last_sign_in_at ?? null,
    } : null;
  }))).filter((x): x is PortalLogin => x !== null);
  const now = Date.now();
  return {
    logins,
    invites: (invites.data ?? []).map((i) => ({
      id: i.id as string, name: i.full_name as string, email: i.email as string, role: i.role as ClientRole,
      expiresAt: i.expires_at as string, expired: Date.parse(i.expires_at as string) <= now,
    })),
  };
}

export type InviteResult =
  | { kind: "added" }                                  // they already had a login; this company was added to it
  | { kind: "invited"; url: string; emailed: boolean };

export async function createInvite(db: DB, input: {
  clientId: string; email: string; fullName: string; role: ClientRole; crmContactId: string | null;
  /** Null when the Gut Check flow sends it and nobody at GBTN pressed a button. */
  actorId: string | null;
  /** Replaces the usual client portal wording. bodyHtml must already be escaped. */
  copy?: { subject: string; bodyHtml: string; ctaLabel: string };
}): Promise<InviteResult> {
  const { data: client, error } = await db.from("clients").select("id, name").eq("id", input.clientId).maybeSingle();
  if (error || !client) throw new Error("Client workspace not found.");
  const existing = await findUserByEmail(db, input.email);
  if (existing) {
    const { data: p, error: pErr } = await db.from("profiles").select("role").eq("id", existing.id).maybeSingle();
    if (pErr) throw new Error("Couldn't check for an existing login.");
    if (p?.role === "admin" || p?.role === "employee") throw new Error("That email belongs to someone at GBTN.");
    const { error: mErr } = await db.from("memberships").upsert(
      { user_id: existing.id, client_id: input.clientId, role: input.role }, { onConflict: "user_id,client_id" });
    if (mErr) throw new Error("Couldn't add this company to their login.");
    return { kind: "added" };
  }

  const token = randomBytes(32).toString("base64url");
  const now = new Date();
  // One live link per person per company: a new one replaces the last.
  const { error: rErr } = await db.from("portal_invites").update({ revoked_at: now.toISOString() })
    .eq("client_id", input.clientId).eq("email", input.email).is("accepted_at", null).is("revoked_at", null);
  if (rErr) throw new Error("Couldn't replace the earlier invite.");
  const { error: iErr } = await db.from("portal_invites").insert({
    client_id: input.clientId, crm_contact_id: input.crmContactId, email: input.email, full_name: input.fullName, role: input.role,
    token_hash: hash(token), expires_at: new Date(now.getTime() + INVITE_DAYS * 86_400_000).toISOString(), created_by: input.actorId,
  });
  if (iErr) throw new Error("Couldn't create the invite.");
  const url = `${site()}/welcome/${token}`;
  const sent = await sendEmail({
    to: input.email,
    subject: input.copy?.subject ?? "Your Growth by the Numbers client portal",
    html: emailLayout({
      heading: `Welcome, ${esc(input.fullName.split(" ")[0] || input.fullName)}`,
      bodyHtml: input.copy?.bodyHtml ?? `Your client portal for <strong>${esc(client.name as string)}</strong> is ready. It's where you'll find your numbers, your documents and what we need from you to get started. Choose a password to sign in.`,
      ctaLabel: input.copy?.ctaLabel ?? "Set up your login",
      ctaUrl: url,
      footnote: `This link works for ${INVITE_DAYS} days and is only for you. If you weren't expecting it, you can ignore this email.`,
    }),
  });
  return { kind: "invited", url, emailed: sent.ok };
}

export async function revokeInvite(db: DB, id: string): Promise<void> {
  const { error } = await db.from("portal_invites").update({ revoked_at: new Date().toISOString() }).eq("id", id).is("accepted_at", null);
  if (error) throw new Error("Couldn't cancel the invite.");
}

export async function openInvite(db: DB, token: string): Promise<{ name: string; email: string; company: string } | null> {
  if (!TOKEN_RE.test(token)) return null;
  const { data, error } = await db.from("portal_invites").select("full_name, email, client:clients(name)")
    .eq("token_hash", hash(token)).is("accepted_at", null).is("revoked_at", null).gt("expires_at", new Date().toISOString()).maybeSingle();
  if (error) throw new Error("Couldn't open the invite.");
  return data ? { name: data.full_name, email: data.email, company: (data.client as unknown as { name: string } | null)?.name ?? "your company" } : null;
}

/** Create the login. The invite is claimed first, so one link can only ever make one account. */
export async function acceptInvite(db: DB, token: string, password: string): Promise<{ ok: true; email: string } | { ok: false; error: string }> {
  const gone = { ok: false as const, error: "This link has expired or was already used. Ask GBTN for a new one." };
  if (!TOKEN_RE.test(token)) return gone;
  const now = new Date().toISOString();
  const { data: inv, error } = await db.from("portal_invites").update({ accepted_at: now })
    .eq("token_hash", hash(token)).is("accepted_at", null).is("revoked_at", null).gt("expires_at", now)
    .select("id, client_id, crm_contact_id, email, full_name, role").maybeSingle();
  if (error) return { ok: false, error: "Something went wrong. Try again in a minute." };
  if (!inv) return gone;
  const release = () => db.from("portal_invites").update({ accepted_at: null }).eq("id", inv.id);

  const { data: made, error: uErr } = await db.auth.admin.createUser({
    email: inv.email, password, email_confirm: true, user_metadata: { full_name: inv.full_name },
  });
  if (uErr || !made.user) {
    await release();
    if (/already.*(registered|exists)|exists/i.test(uErr?.message ?? "")) return { ok: false, error: "This email already has a login. Sign in, or ask GBTN to add you." };
    if (/password/i.test(uErr?.message ?? "")) return { ok: false, error: "Choose a stronger password." };
    return { ok: false, error: "Something went wrong. Try again in a minute." };
  }
  const { error: mErr } = await db.from("memberships").upsert(
    { user_id: made.user.id, client_id: inv.client_id, role: inv.role }, { onConflict: "user_id,client_id" });
  if (mErr) {
    // Only ever removes the account made a moment ago, so the link can be used again.
    await db.auth.admin.deleteUser(made.user.id);
    await release();
    return { ok: false, error: "Something went wrong. Try again in a minute." };
  }
  await db.from("portal_invites").update({ accepted_by: made.user.id }).eq("id", inv.id);
  const { data: company } = await db.from("crm_companies").select("id").eq("client_id", inv.client_id).maybeSingle();
  if (company) {
    await db.from("crm_activities").insert({
      company_id: company.id, contact_id: inv.crm_contact_id, type: "system", subject: `${inv.full_name} set up their portal login`, meta: {},
    });
  }
  return { ok: true, email: inv.email };
}
