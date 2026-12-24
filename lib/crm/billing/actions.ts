"use server";

import { revalidatePath } from "next/cache";
import { unstable_rethrow } from "next/navigation";
import { z } from "zod";
import { assertAdmin, assertStaff } from "@/lib/auth";
import { arizonaToday } from "@/lib/engagements/portal-model";
import { createAdminClient } from "@/lib/supabase/admin";
import type { ActionResult } from "../types";
import { disconnectFirm, syncFirmBilling } from "./service";

// Billing, cost and customer links are for admins. Hours are each person's own.
// These tables have no policies, so the gate at the top of each action IS the
// permission.

const Uuid = z.string().uuid();
function fail(e: unknown): { ok: false; error: string } {
  unstable_rethrow(e);
  return { ok: false, error: e instanceof Error ? e.message : "Couldn't save that." };
}
const refresh = () => {
  revalidatePath("/portal/crm/profit");
  revalidatePath("/portal/crm");
};

export async function refreshBillingAction(): Promise<ActionResult<{ documents: number }>> {
  try {
    await assertAdmin();
    const r = await syncFirmBilling(createAdminClient());
    refresh();
    return r.connected ? { ok: true, data: { documents: r.documents } } : { ok: false, error: "Connect QuickBooks first." };
  } catch (e) {
    return fail(e);
  }
}

export async function disconnectFirmAction(): Promise<ActionResult> {
  try {
    await assertAdmin();
    await disconnectFirm(createAdminClient());
    refresh();
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

/** Say which company a QuickBooks customer is, or that it isn't a client at all. */
export async function linkCustomerAction(customerId: string, companyId: string | null, ignored: boolean): Promise<ActionResult> {
  try {
    await assertAdmin();
    if (!/^[\w-]{1,40}$/.test(customerId) || (companyId !== null && !Uuid.safeParse(companyId).success)) return { ok: false, error: "Pick a company." };
    const { data, error } = await createAdminClient()
      .from("crm_qbo_customers").update({ company_id: ignored ? null : companyId, ignored }).eq("customer_id", customerId).select("customer_id");
    if (error || !data?.length) return { ok: false, error: "Couldn't save that link." };
    refresh();
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

export async function saveStaffCostAction(userId: string, hourlyCost: number | null): Promise<ActionResult> {
  try {
    const session = await assertAdmin();
    if (!Uuid.safeParse(userId).success) return { ok: false, error: "Person not found." };
    const db = createAdminClient();
    if (hourlyCost === null) {
      const { error } = await db.from("crm_staff_cost").delete().eq("user_id", userId);
      if (error) return { ok: false, error: "Couldn't save that." };
    } else {
      if (!Number.isFinite(hourlyCost) || hourlyCost < 0 || hourlyCost > 10_000) return { ok: false, error: "Enter a cost per hour between 0 and 10,000." };
      const { data: person } = await db.from("profiles").select("id").eq("id", userId).in("role", ["admin", "employee"]).maybeSingle();
      if (!person) return { ok: false, error: "Person not found." };
      const { error } = await db.from("crm_staff_cost").upsert({
        user_id: userId, hourly_cost: Math.round(hourlyCost * 100) / 100, updated_by: session.user.id, updated_at: new Date().toISOString(),
      });
      if (error) return { ok: false, error: "Couldn't save that." };
    }
    refresh();
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

const hoursSchema = z.object({
  month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])-01$/),
  rows: z.array(z.object({ companyId: Uuid, hours: z.number().min(0).max(744) })).max(500),
});

/** Save the signed-in person's own hours for one month. Zero clears a row. */
export async function saveHoursAction(input: z.infer<typeof hoursSchema>): Promise<ActionResult> {
  try {
    const session = await assertStaff();
    const parsed = hoursSchema.safeParse(input);
    if (!parsed.success) return { ok: false, error: "Hours need to be a number from 0 to 744." };
    const { month, rows } = parsed.data;
    if (month > arizonaToday()) return { ok: false, error: "That month hasn't started yet." };
    if (rows.reduce((n, r) => n + r.hours, 0) > 744) return { ok: false, error: "That's more hours than the month has." };
    const db = createAdminClient();
    const me = session.user.id, now = new Date().toISOString();
    const keep = rows.filter((r) => r.hours > 0), clear = rows.filter((r) => r.hours === 0).map((r) => r.companyId);
    if (keep.length) {
      const { error } = await db.from("crm_monthly_hours").upsert(
        keep.map((r) => ({ user_id: me, company_id: r.companyId, month, hours: Math.round(r.hours * 100) / 100, updated_at: now }))
      );
      if (error) return { ok: false, error: "Couldn't save your hours." };
    }
    if (clear.length) {
      const { error } = await db.from("crm_monthly_hours").delete().eq("user_id", me).eq("month", month).in("company_id", clear);
      if (error) return { ok: false, error: "Couldn't clear some hours. Try again." };
    }
    revalidatePath("/portal/crm/hours");
    refresh();
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}
