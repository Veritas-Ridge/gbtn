import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { ActionResult, ValueType } from "./types";
import { STAGE_NEXT_STEP_PREFIX } from "./types";
import { addWeekdays, completeOpenStageNextSteps, createStageNextStepTask } from "./stage-automation";

// Moving a deal, with everything that follows from it. Takes an injected `db`
// so the staff action (RLS client) and the after-signing path (service role,
// no session) run the same rules. Callers authorize and revalidate.

/**
 * Recompute contact lifetime columns from every won deal on that contact.
 *   lifetime_value = sum of one_time values
 *   mrr            = monthly values + annual / 12
 *   ARR            = mrr * 12 (not stored)
 * Recalc also runs when a deal leaves won. If any won deals remain, lifecycle
 * is set to customer; we do not auto-churn when the last won deal is reversed.
 */
export async function recalcContactLifetime(
  db: SupabaseClient,
  contactId: string | null | undefined
): Promise<void> {
  if (!contactId) return;
  const { data: deals } = await db
    .from("crm_deals")
    .select("value, value_type, closed_at, created_at")
    .eq("contact_id", contactId)
    .eq("status", "won");

  let lifetime_value = 0;
  let mrr = 0;
  const wonMs: number[] = [];
  for (const d of deals ?? []) {
    const v = Number(d.value) || 0;
    const vt = (d.value_type as ValueType) ?? "one_time";
    if (vt === "monthly") mrr += v;
    else if (vt === "annual") mrr += v / 12;
    else lifetime_value += v;
    const stamp = (d.closed_at as string | null) ?? (d.created_at as string | null);
    if (stamp) wonMs.push(new Date(stamp).getTime());
  }
  const count = deals?.length ?? 0;
  const patch: Record<string, unknown> = {
    won_deal_count: count,
    lifetime_value,
    mrr,
    first_won_at: count && wonMs.length ? new Date(Math.min(...wonMs)).toISOString() : null,
    last_won_at: count && wonMs.length ? new Date(Math.max(...wonMs)).toISOString() : null,
  };
  if (count > 0) patch.lifecycle_stage = "customer";
  const { error } = await db.from("crm_contacts").update(patch).eq("id", contactId);
  if (error) throw error;
}

export async function logCaseActivity(
  db: SupabaseClient,
  input: {
    contactId: string;
    companyId?: string | null;
    dealId?: string | null;
    caseId: string;
    subject: string;
    createdBy: string;
  }
): Promise<void> {
  const { error } = await db.from("crm_activities").insert({
    contact_id: input.contactId,
    company_id: input.companyId ?? null,
    deal_id: input.dealId ?? null,
    type: "system",
    subject: input.subject,
    created_by: input.createdBy,
    meta: { case_id: input.caseId },
  });
  if (error) throw error;
}

export async function maybeCreateOnboardingCase(
  db: SupabaseClient,
  deal: {
    id: string;
    title: string;
    contact_id: string | null;
    company_id: string | null;
    owner: string | null;
  },
  createdBy: string
): Promise<void> {
  if (!deal.contact_id) return;
  const { data: existing } = await db
    .from("crm_cases")
    .select("id")
    .eq("deal_id", deal.id)
    .eq("status", "open")
    .limit(1)
    .maybeSingle();
  if (existing?.id) return;
  const title = `Onboarding — ${deal.title}`;
  const { data, error } = await db
    .from("crm_cases")
    .insert({
      contact_id: deal.contact_id,
      company_id: deal.company_id ?? null,
      deal_id: deal.id,
      title,
      status: "open",
      priority: "normal",
      assignee: deal.owner ?? createdBy,
      due_at: addWeekdays(new Date(), 5).toISOString(),
      created_by: createdBy,
    })
    .select("id")
    .single();
  if (error) throw error;
  await logCaseActivity(db, {
    contactId: deal.contact_id,
    companyId: deal.company_id,
    dealId: deal.id,
    caseId: data.id as string,
    subject: `Case opened: ${title}`,
    createdBy,
  });
}

export async function moveDealStageCore(
  db: SupabaseClient,
  input: { dealId: string; stageId: string; lostReason?: string; actorId: string }
): Promise<ActionResult<{ moved: boolean; contactId: string | null }>> {
  const { dealId, stageId, actorId } = input;
  const { data: deal } = await db
    .from("crm_deals")
    .select("stage_id, contact_id, company_id, title, owner")
    .eq("id", dealId)
    .maybeSingle();
  if (!deal) return { ok: false, error: "Deal not found." };
  const contactId = (deal.contact_id as string | null) ?? null;
  if (deal.stage_id === stageId) return { ok: true, data: { moved: false, contactId } };

  const [{ data: toStage }, fromStage] = await Promise.all([
    db.from("crm_stages").select("name, is_won, is_lost").eq("id", stageId).maybeSingle(),
    deal.stage_id
      ? db.from("crm_stages").select("name").eq("id", deal.stage_id).maybeSingle()
      : Promise.resolve({ data: null }),
  ]);
  if (!toStage) return { ok: false, error: "Stage not found." };

  const reason = input.lostReason?.trim() ?? "";
  if (toStage.is_lost && !reason) return { ok: false, error: "Lost reason is required." };

  const patch: Record<string, unknown> = { stage_id: stageId };
  if (toStage.is_won) {
    patch.status = "won";
    patch.closed_at = new Date().toISOString();
  } else if (toStage.is_lost) {
    patch.status = "lost";
    patch.closed_at = new Date().toISOString();
    patch.lost_reason = reason;
  } else {
    patch.status = "open";
    patch.closed_at = null;
  }
  const { error } = await db.from("crm_deals").update(patch).eq("id", dealId);
  if (error) throw error;

  await recalcContactLifetime(db, contactId);
  await completeOpenStageNextSteps(db, dealId);

  const companyId = (deal.company_id as string | null) ?? null;
  const owner = (deal.owner as string | null) ?? null;
  if (toStage.is_won) {
    await maybeCreateOnboardingCase(
      db,
      { id: dealId, title: deal.title as string, contact_id: contactId, company_id: companyId, owner },
      actorId
    );
  } else if (!toStage.is_lost) {
    let assignee = owner ?? actorId;
    if (!owner && contactId) {
      const { data: contact } = await db.from("crm_contacts").select("owner").eq("id", contactId).maybeSingle();
      if (contact?.owner) assignee = contact.owner as string;
    }
    await createStageNextStepTask(db, {
      dealId,
      title: `${STAGE_NEXT_STEP_PREFIX} ${toStage.name} — ${deal.title as string}`,
      contactId,
      companyId,
      assignee,
      createdBy: actorId,
    });
  }

  await db.from("crm_activities").insert({
    contact_id: contactId,
    company_id: companyId,
    deal_id: dealId,
    type: "stage_change",
    subject: `Moved to ${toStage.name ?? "stage"}`,
    created_by: actorId,
    meta: { from: (fromStage?.data as { name?: string } | null)?.name ?? null, to: toStage.name ?? null },
  });
  return { ok: true, data: { moved: true, contactId } };
}
