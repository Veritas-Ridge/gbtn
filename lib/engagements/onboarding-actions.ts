"use server";

import { revalidatePath } from "next/cache";
import { unstable_rethrow } from "next/navigation";
import { z } from "zod";
import { assertAdmin, assertCapability, getSession } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import type { ActionResult } from "@/lib/crm/types";
import { arizonaToday, parseEngagementRows, selectPrimaryEngagement } from "./portal-model";
import { startOnboarding } from "./onboarding";

// Item text can hold a client's financial detail, so the staff side is platform
// admins only and the client side needs that company's financials capability.

const Uuid = z.string().uuid();
const Day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable();

function fail(e: unknown): { ok: false; error: string } {
  unstable_rethrow(e);
  console.error("[onboarding]", e instanceof Error ? e.message : "failed");
  return { ok: false, error: "Couldn't save that. Try again." };
}
function refresh() {
  revalidatePath("/portal/onboarding");
  revalidatePath("/portal/crm", "layout");
  revalidatePath("/portal");
}

export async function startOnboardingAction(clientId: string): Promise<ActionResult> {
  try {
    await assertAdmin();
    if (!Uuid.safeParse(clientId).success) return { ok: false, error: "Client not found." };
    const db = createAdminClient();
    const lead = await leadEngagement(db, clientId);
    const n = await startOnboarding(db, { clientId, engagementId: lead?.id ?? null, startsOn: lead?.startDate ?? null });
    if (n === 0) return { ok: false, error: "This client already has a list." };
    refresh();
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

const itemSchema = z.object({
  category: z.string().trim().min(1, "Add a group.").max(120),
  item: z.string().trim().min(1, "Say what's needed.").max(500),
  owner: z.enum(["client", "gbtn"]),
  due_on: Day,
});

export async function addOnboardingItem(clientId: string, input: z.infer<typeof itemSchema>): Promise<ActionResult> {
  try {
    await assertAdmin();
    const p = itemSchema.safeParse(input);
    if (!Uuid.safeParse(clientId).success || !p.success) return { ok: false, error: p.success ? "Client not found." : p.error.issues[0]?.message ?? "Check the item." };
    const db = createAdminClient();
    const lead = await leadEngagement(db, clientId);
    const { error } = await db.from("onboarding_items").insert({
      ...p.data, client_id: clientId, engagement_id: lead?.id ?? null, status: "requested", requested_on: arizonaToday(),
    });
    if (error?.code === "23505") return { ok: false, error: "That's already on the list." };
    if (error) throw new Error(error.message);
    refresh();
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

export async function setOnboardingItem(id: string, patch: { status?: "requested" | "received" | "waived"; due_on?: string | null; owner?: "client" | "gbtn" }): Promise<ActionResult> {
  try {
    const session = await assertAdmin();
    const p = z.object({ status: z.enum(["requested", "received", "waived"]), due_on: Day, owner: z.enum(["client", "gbtn"]) }).partial().safeParse(patch);
    if (!Uuid.safeParse(id).success || !p.success) return { ok: false, error: "Couldn't read that change." };
    const done = p.data.status === "received";
    const { error } = await createAdminClient().from("onboarding_items").update({
      ...p.data,
      ...(p.data.status ? { received_on: done ? arizonaToday() : null, received_by: done ? session.user.id : null } : {}),
    }).eq("id", id);
    if (error) throw new Error(error.message);
    refresh();
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

export async function deleteOnboardingItem(id: string): Promise<ActionResult> {
  try {
    await assertAdmin();
    if (!Uuid.safeParse(id).success) return { ok: false, error: "Item not found." };
    const { error } = await createAdminClient().from("onboarding_items").delete().eq("id", id);
    if (error) throw new Error(error.message);
    refresh();
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

/** The client ticks off their own item, or takes back a tick they made themselves. */
export async function clientMarkOnboarding(id: string, done: boolean): Promise<ActionResult> {
  try {
    if (!(await getSession())) return { ok: false, error: "Sign in again." };
    if (!Uuid.safeParse(id).success) return { ok: false, error: "Item not found." };
    const db = createAdminClient();
    // The row says which company it belongs to; the gate runs on that, never on anything the browser sent.
    const { data: row, error } = await db.from("onboarding_items").select("client_id, owner").eq("id", id).maybeSingle();
    if (error) throw new Error(error.message);
    if (!row) return { ok: false, error: "Item not found." };
    const session = await assertCapability(row.client_id as string, "financials");
    if (row.owner !== "client") return { ok: false, error: "GBTN is handling that one." };
    let q = db.from("onboarding_items")
      .update(done ? { status: "received", received_on: arizonaToday(), received_by: session.user.id } : { status: "requested", received_on: null, received_by: null })
      .eq("id", id).eq("owner", "client").eq("status", done ? "requested" : "received");
    if (!done) q = q.eq("received_by", session.user.id);
    const { data: changed, error: uErr } = await q.select("id");
    if (uErr) throw new Error(uErr.message);
    if (!changed?.length) return { ok: false, error: done ? "That one is already done." : "GBTN confirmed that one. Ask us if it needs reopening." };
    if (done) {
      const { data: company } = await db.from("crm_companies").select("id").eq("client_id", row.client_id).maybeSingle();
      if (company) {
        // No item text: employees read this history and must not see client detail.
        await db.from("crm_activities").insert({ company_id: company.id, type: "system", subject: "The client marked an onboarding item done", meta: { onboarding_item_id: id } });
      }
    }
    refresh();
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

/** The same engagement the client's home page shows, so the two never disagree. */
async function leadEngagement(db: ReturnType<typeof createAdminClient>, clientId: string) {
  const { data, error } = await db.from("engagements")
    .select("id, client_id, name, engagement_type, status, start_date, initial_term_end, created_at, offer_rung, crm_deal_id").eq("client_id", clientId).limit(50);
  if (error) throw new Error(error.message);
  return selectPrimaryEngagement(parseEngagementRows(data, clientId, true), { today: arizonaToday() }).primary;
}
