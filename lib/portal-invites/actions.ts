"use server";

import { revalidatePath } from "next/cache";
import { redirect, unstable_rethrow } from "next/navigation";
import { z } from "zod";
import { assertAdmin } from "@/lib/auth";
import type { ActionResult } from "@/lib/crm/types";
import { CLIENT_ROLES } from "@/lib/permissions";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { acceptInvite, createInvite, revokeInvite, type InviteResult } from "./service";

const inviteSchema = z.object({
  companyId: z.string().uuid(),
  contactId: z.string().uuid().nullable(),
  fullName: z.string().trim().min(1, "Add their name.").max(120),
  email: z.string().trim().toLowerCase().email("Enter a valid email."),
  role: z.enum(CLIENT_ROLES),
});

function fail(e: unknown): { ok: false; error: string } {
  unstable_rethrow(e);
  return { ok: false, error: e instanceof Error ? e.message : "Couldn't do that." };
}

export async function invitePortalUser(input: z.infer<typeof inviteSchema>): Promise<ActionResult<InviteResult>> {
  try {
    const session = await assertAdmin();
    const p = inviteSchema.safeParse(input);
    if (!p.success) return { ok: false, error: p.error.issues[0]?.message ?? "Check the details." };
    const db = createAdminClient();
    // The workspace comes from the company on file, so an invite can't land in another client's portal.
    const { data: company, error } = await db.from("crm_companies").select("id, client_id").eq("id", p.data.companyId).maybeSingle();
    if (error || !company?.client_id) return { ok: false, error: "This company has no client workspace yet. It gets one when its agreement is sent." };
    const data = await createInvite(db, {
      clientId: company.client_id as string, email: p.data.email, fullName: p.data.fullName, role: p.data.role, crmContactId: p.data.contactId, actorId: session.user.id,
    });
    await db.from("crm_activities").insert({
      company_id: company.id, contact_id: p.data.contactId, type: "system", created_by: session.user.id, meta: {},
      subject: data.kind === "added" ? `${p.data.fullName} can now open this company's portal` : `Invited ${p.data.fullName} to the portal`,
    });
    revalidatePath(`/portal/crm/companies/${company.id}`);
    return { ok: true, data };
  } catch (e) {
    return fail(e);
  }
}

export async function cancelPortalInvite(id: string, companyId: string): Promise<ActionResult> {
  try {
    await assertAdmin();
    if (!z.string().uuid().safeParse(id).success) return { ok: false, error: "Invite not found." };
    await revokeInvite(createAdminClient(), id);
    revalidatePath(`/portal/crm/companies/${companyId}`);
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

/** Public: the token in the link is the permission. */
export async function acceptInviteAction(token: string, _prev: { error?: string }, form: FormData): Promise<{ error?: string }> {
  const password = String(form.get("password") ?? "");
  if (password.length < 8 || password.length > 72) return { error: "Use 8 to 72 characters." };
  if (password !== String(form.get("confirm") ?? "")) return { error: "Those passwords don't match." };
  let to = "/login";
  try {
    const res = await acceptInvite(createAdminClient(), String(token), password);
    if (!res.ok) return { error: res.error };
    const { error } = await (await createClient()).auth.signInWithPassword({ email: res.email, password });
    // The account exists either way; without a session they simply sign in.
    if (!error) to = "/portal";
  } catch (e) {
    unstable_rethrow(e);
    console.error("[portal-invites] accept", e instanceof Error ? e.message : "failed");
    return { error: "Something went wrong. Try again in a minute." };
  }
  redirect(to);
}
