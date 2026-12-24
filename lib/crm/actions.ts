"use server";

import { revalidatePath } from "next/cache";
import { assertStaff } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { sendContactEmail, sendContactSms } from "./comms";
import { placeCall, toE164, getTwilioConfig } from "./twilio";
import { getContact } from "./service";
import { appBaseUrl } from "./comms";
import type { ActionResult, CasePriority, CaseStatus, LifecycleStage } from "./types";
import { logCaseActivity, maybeCreateOnboardingCase, moveDealStageCore, recalcContactLifetime } from "./deal-stage";

function fail(e: unknown): { ok: false; error: string } {
  return { ok: false, error: e instanceof Error ? e.message : "Something went wrong." };
}

const CRM = "/portal/crm";

function pickAllowed(src: Record<string, unknown>, keys: readonly string[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const k of keys) {
    if (Object.prototype.hasOwnProperty.call(src, k) && src[k] !== undefined) out[k] = src[k];
  }
  return out;
}

const CONTACT_PATCH_KEYS = [
  "first_name",
  "last_name",
  "email",
  "phone",
  "title",
  "company_id",
  "lifecycle_stage",
  "source",
  "notes",
  "tags",
  "custom",
  "next_follow_up_at",
] as const;

const COMPANY_PATCH_KEYS = [
  "name",
  "legal_name",
  "entity_type",
  "domain",
  "website",
  "phone",
  "industry",
  "size",
  "address",
  "notes",
  "tags",
  "custom",
] as const;

const DEAL_PATCH_KEYS = [
  "title",
  "value",
  "value_type",
  "stage_id",
  "contact_id",
  "company_id",
  "expected_close",
  "notes",
  "currency",
  "lost_reason",
  "offer_rung",
  "start_date",
  "term_days",
  "custom",
] as const;

const CASE_PATCH_KEYS = [
  "title",
  "status",
  "priority",
  "assignee",
  "due_at",
  "notes",
  "company_id",
  "deal_id",
] as const;

// ── Contacts ─────────────────────────────────────────────────────────────────
export async function createContact(input: {
  first_name?: string;
  last_name?: string;
  email?: string;
  phone?: string;
  title?: string;
  company_id?: string | null;
  lifecycle_stage?: LifecycleStage;
  source?: string;
  notes?: string;
  tags?: string[];
}): Promise<ActionResult<{ id: string }>> {
  try {
    const session = await assertStaff();
    const db = await createClient();
    const email = input.email?.trim().toLowerCase() || null;
    const { data, error } = await db
      .from("crm_contacts")
      .insert({
        first_name: input.first_name?.trim() || null,
        last_name: input.last_name?.trim() || null,
        email,
        phone: toE164(input.phone) ?? input.phone?.trim() ?? null,
        title: input.title?.trim() || null,
        company_id: input.company_id || null,
        lifecycle_stage: input.lifecycle_stage ?? "lead",
        source: input.source ?? "manual",
        notes: input.notes?.trim() || null,
        tags: input.tags ?? [],
        owner: session.user.id,
      })
      .select("id")
      .single();
    if (error) {
      if (error.code === "23505") return { ok: false, error: "A contact with that email already exists." };
      throw error;
    }
    revalidatePath(`${CRM}/contacts`);
    return { ok: true, data: { id: data.id as string } };
  } catch (e) {
    return fail(e);
  }
}

export async function updateContact(
  id: string,
  patch: Record<string, unknown>
): Promise<ActionResult> {
  try {
    await assertStaff();
    const db = await createClient();
    const clean = pickAllowed(patch, CONTACT_PATCH_KEYS);
    for (const k of ["first_name", "last_name", "title", "phone", "email"]) {
      if (typeof clean[k] === "string") clean[k] = (clean[k] as string).trim() || null;
    }
    if (typeof clean.email === "string") {
      clean.email = clean.email.toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean.email as string)) {
        return { ok: false, error: "That email address doesn't look right." };
      }
    }
    if (typeof clean.phone === "string") clean.phone = toE164(clean.phone) ?? clean.phone;
    // A key that isn't on the list used to report success and save nothing.
    if (!Object.keys(clean).length) return { ok: false, error: "Nothing to save." };
    const { data, error } = await db.from("crm_contacts").update(clean).eq("id", id).select("id");
    if (error?.code === "23505") return { ok: false, error: "Another contact already uses that email." };
    if (error) throw error;
    if (!data?.length) return { ok: false, error: "That contact no longer exists." };
    revalidatePath(`${CRM}/contacts/${id}`);
    revalidatePath(`${CRM}/contacts`);
    revalidatePath(`${CRM}/companies`, "layout");
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

/**
 * Staff setting or clearing "do not contact". `unsubscribed_at` stays reserved
 * for the person's own opt out, which staff can't undo from here.
 */
export async function setContactOptOut(
  id: string,
  channel: "email" | "sms",
  optedOut: boolean
): Promise<ActionResult> {
  try {
    await assertStaff();
    const db = await createClient();
    const column = channel === "sms" ? "do_not_sms" : "do_not_email";
    let q = db.from("crm_contacts").update({ [column]: Boolean(optedOut) }).eq("id", id);
    if (!optedOut) q = q.is("unsubscribed_at", null);
    const { data, error } = await q.select("id");
    if (error) throw error;
    if (!data?.length) {
      return {
        ok: false,
        error: optedOut ? "That contact no longer exists." : "They opted out themselves, so this can't be turned off here.",
      };
    }
    revalidatePath(`${CRM}/contacts/${id}`);
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

export async function deleteContact(id: string): Promise<ActionResult> {
  try {
    await assertStaff();
    const db = await createClient();
    const { error } = await db.from("crm_contacts").delete().eq("id", id);
    if (error) throw error;
    revalidatePath(`${CRM}/contacts`);
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

// ── Companies ────────────────────────────────────────────────────────────────
export async function createCompany(input: {
  name: string;
  domain?: string;
  website?: string;
  phone?: string;
  industry?: string;
  notes?: string;
}): Promise<ActionResult<{ id: string }>> {
  try {
    const session = await assertStaff();
    const db = await createClient();
    if (!input.name?.trim()) return { ok: false, error: "Company name is required." };
    const { data, error } = await db
      .from("crm_companies")
      .insert({
        name: input.name.trim(),
        domain: input.domain?.trim() || null,
        website: input.website?.trim() || null,
        phone: input.phone?.trim() || null,
        industry: input.industry?.trim() || null,
        notes: input.notes?.trim() || null,
        source: "manual",
        owner: session.user.id,
      })
      .select("id")
      .single();
    if (error) throw error;
    revalidatePath(`${CRM}/companies`);
    return { ok: true, data: { id: data.id as string } };
  } catch (e) {
    return fail(e);
  }
}

export async function updateCompany(id: string, patch: Record<string, unknown>): Promise<ActionResult> {
  try {
    await assertStaff();
    const db = await createClient();
    const clean = pickAllowed(patch, COMPANY_PATCH_KEYS);
    const { error } = await db.from("crm_companies").update(clean).eq("id", id);
    if (error) throw error;
    revalidatePath(`${CRM}/companies/${id}`);
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

// ── Deals ────────────────────────────────────────────────────────────────────
export async function createDeal(input: {
  title: string;
  value?: number;
  value_type?: string;
  stage_id?: string | null;
  contact_id?: string | null;
  company_id?: string | null;
  expected_close?: string | null;
}): Promise<ActionResult<{ id: string }>> {
  try {
    const session = await assertStaff();
    const db = await createClient();
    if (!input.title?.trim()) return { ok: false, error: "Deal title is required." };
    let stageId = input.stage_id ?? null;
    if (!stageId) {
      const { data: first } = await db
        .from("crm_stages")
        .select("id")
        .order("position")
        .limit(1)
        .maybeSingle();
      stageId = (first?.id as string) ?? null;
    }
    const { data, error } = await db
      .from("crm_deals")
      .insert({
        title: input.title.trim(),
        value: input.value ?? 0,
        value_type: input.value_type ?? "one_time",
        stage_id: stageId,
        contact_id: input.contact_id || null,
        company_id: input.company_id || null,
        expected_close: input.expected_close || null,
        owner: session.user.id,
      })
      .select("id")
      .single();
    if (error) throw error;
    revalidatePath(`${CRM}/deals`);
    return { ok: true, data: { id: data.id as string } };
  } catch (e) {
    return fail(e);
  }
}

export async function moveDealStage(
  dealId: string,
  stageId: string,
  lost_reason?: string
): Promise<ActionResult> {
  try {
    const session = await assertStaff();
    const db = await createClient();
    const res = await moveDealStageCore(db, { dealId, stageId, lostReason: lost_reason, actorId: session.user.id });
    if (!res.ok || !res.data?.moved) return res.ok ? { ok: true } : res;
    revalidatePath(`${CRM}/deals`);
    revalidatePath(`${CRM}/deals/${dealId}`);
    revalidatePath(`${CRM}/tasks`);
    revalidatePath(`${CRM}/cases`);
    if (res.data.contactId) revalidatePath(`${CRM}/contacts/${res.data.contactId}`);
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

export async function markDealWon(id: string): Promise<ActionResult> {
  try {
    const session = await assertStaff();
    const db = await createClient();
    const { data: won } = await db.from("crm_stages").select("id").eq("is_won", true).limit(1).maybeSingle();
    if (won?.id) return moveDealStage(id, won.id as string);
    const { data: deal } = await db
      .from("crm_deals")
      .select("id, title, contact_id, company_id, owner")
      .eq("id", id)
      .maybeSingle();
    const { error } = await db
      .from("crm_deals")
      .update({ status: "won", closed_at: new Date().toISOString() })
      .eq("id", id);
    if (error) throw error;
    await recalcContactLifetime(db, deal?.contact_id as string | null);
    if (deal) {
      await maybeCreateOnboardingCase(
        db,
        {
          id: deal.id as string,
          title: deal.title as string,
          contact_id: (deal.contact_id as string | null) ?? null,
          company_id: (deal.company_id as string | null) ?? null,
          owner: (deal.owner as string | null) ?? null,
        },
        session.user.id
      );
    }
    revalidatePath(`${CRM}/deals`);
    revalidatePath(`${CRM}/cases`);
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

export async function markDealLost(id: string, lost_reason?: string): Promise<ActionResult> {
  try {
    await assertStaff();
    const db = await createClient();
    if (!lost_reason?.trim()) return { ok: false, error: "Lost reason is required." };
    const { data: lost } = await db.from("crm_stages").select("id").eq("is_lost", true).limit(1).maybeSingle();
    if (lost?.id) {
      return moveDealStage(id, lost.id as string, lost_reason);
    }
    const { data: deal } = await db.from("crm_deals").select("contact_id").eq("id", id).maybeSingle();
    const { error } = await db
      .from("crm_deals")
      .update({ status: "lost", closed_at: new Date().toISOString(), lost_reason: lost_reason ?? null })
      .eq("id", id);
    if (error) throw error;
    await recalcContactLifetime(db, deal?.contact_id as string | null);
    revalidatePath(`${CRM}/deals`);
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

export async function updateDeal(id: string, patch: Record<string, unknown>): Promise<ActionResult> {
  try {
    await assertStaff();
    const db = await createClient();
    const stageId = typeof patch.stage_id === "string" ? patch.stage_id : null;
    const clean = pickAllowed(patch, DEAL_PATCH_KEYS);
    delete clean.stage_id;
    if (Object.keys(clean).length) {
      const { data: before } = await db.from("crm_deals").select("contact_id, company_id").eq("id", id).maybeSingle();
      // An agreement names the company, so the deal can't move out from under it.
      if ("company_id" in clean && (clean.company_id ?? null) !== (before?.company_id ?? null)) {
        const { data: agreement } = await db.from("crm_agreements").select("id").eq("deal_id", id).maybeSingle();
        if (agreement) return { ok: false, error: "This deal already has an agreement for its company." };
      }
      const { error } = await db.from("crm_deals").update(clean).eq("id", id);
      if (error) throw error;
      const contactId = (clean.contact_id as string | null | undefined) ?? (before?.contact_id as string | null);
      await recalcContactLifetime(db, contactId);
      if (before?.contact_id && before.contact_id !== clean.contact_id) {
        await recalcContactLifetime(db, before.contact_id as string);
      }
    }
    if (stageId) return moveDealStage(id, stageId);
    revalidatePath(`${CRM}/deals`);
    revalidatePath(`${CRM}/deals/${id}`);
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

// ── Activities (manual log) ──────────────────────────────────────────────────
export async function logActivity(input: {
  contact_id?: string | null;
  company_id?: string | null;
  deal_id?: string | null;
  type: "note" | "call" | "meeting";
  direction?: "inbound" | "outbound";
  subject?: string;
  body?: string;
  connected?: boolean;
  occurred_at?: string;
}): Promise<ActionResult> {
  try {
    const session = await assertStaff();
    const db = await createClient();
    const meta: Record<string, unknown> = {};
    if (input.type === "call") meta.connected = input.connected ? "true" : "false";
    const { error } = await db.from("crm_activities").insert({
      contact_id: input.contact_id ?? null,
      company_id: input.company_id ?? null,
      deal_id: input.deal_id ?? null,
      type: input.type,
      direction: input.direction ?? (input.type === "note" ? null : "outbound"),
      subject: input.subject ?? null,
      body: input.body ?? null,
      occurred_at: input.occurred_at ?? new Date().toISOString(),
      created_by: session.user.id,
      meta,
    });
    if (error) throw error;
    if (input.contact_id) revalidatePath(`${CRM}/contacts/${input.contact_id}`);
    if (input.deal_id) revalidatePath(`${CRM}/deals/${input.deal_id}`);
    if (input.company_id) revalidatePath(`${CRM}/companies/${input.company_id}`);
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

// ── Tasks ────────────────────────────────────────────────────────────────────
export async function createTask(input: {
  title: string;
  contact_id?: string | null;
  deal_id?: string | null;
  company_id?: string | null;
  due_at?: string | null;
  reminder_at?: string | null;
  remind_channel?: "none" | "email" | "sms";
  priority?: "low" | "normal" | "high";
  notes?: string;
}): Promise<ActionResult> {
  try {
    const session = await assertStaff();
    const db = await createClient();
    if (!input.title?.trim()) return { ok: false, error: "Task title is required." };
    const { error } = await db.from("crm_tasks").insert({
      title: input.title.trim(),
      contact_id: input.contact_id || null,
      deal_id: input.deal_id || null,
      company_id: input.company_id || null,
      due_at: input.due_at || null,
      reminder_at: input.reminder_at || null,
      remind_channel: input.remind_channel ?? "none",
      priority: input.priority ?? "normal",
      notes: input.notes?.trim() || null,
      assignee: session.user.id,
      created_by: session.user.id,
    });
    if (error) throw error;
    revalidatePath(`${CRM}/tasks`);
    revalidatePath(CRM);
    if (input.contact_id) revalidatePath(`${CRM}/contacts/${input.contact_id}`);
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

export async function setTaskStatus(
  id: string,
  status: "open" | "done" | "cancelled"
): Promise<ActionResult> {
  try {
    await assertStaff();
    const db = await createClient();
    const { error } = await db
      .from("crm_tasks")
      .update({ status, completed_at: status === "done" ? new Date().toISOString() : null })
      .eq("id", id);
    if (error) throw error;
    revalidatePath(`${CRM}/tasks`);
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

// ── Cases ────────────────────────────────────────────────────────────────────
export async function createCase(input: {
  title: string;
  contact_id: string;
  company_id?: string | null;
  deal_id?: string | null;
  priority?: CasePriority;
  due_at?: string | null;
  notes?: string;
  assignee?: string | null;
}): Promise<ActionResult<{ id: string }>> {
  try {
    const session = await assertStaff();
    const db = await createClient();
    if (!input.title?.trim()) return { ok: false, error: "Case title is required." };
    if (!input.contact_id) return { ok: false, error: "A contact is required." };
    let companyId = input.company_id || null;
    if (!companyId) {
      const contact = await getContact(db, input.contact_id);
      companyId = contact?.company_id ?? null;
    }
    const { data, error } = await db
      .from("crm_cases")
      .insert({
        title: input.title.trim(),
        contact_id: input.contact_id,
        company_id: companyId,
        deal_id: input.deal_id || null,
        priority: input.priority ?? "normal",
        due_at: input.due_at || null,
        notes: input.notes?.trim() || null,
        assignee: input.assignee || session.user.id,
        created_by: session.user.id,
      })
      .select("id")
      .single();
    if (error) throw error;
    await logCaseActivity(db, {
      contactId: input.contact_id,
      companyId,
      dealId: input.deal_id || null,
      caseId: data.id as string,
      subject: `Case opened: ${input.title.trim()}`,
      createdBy: session.user.id,
    });
    revalidatePath(`${CRM}/cases`);
    revalidatePath(`${CRM}/contacts/${input.contact_id}`);
    return { ok: true, data: { id: data.id as string } };
  } catch (e) {
    return fail(e);
  }
}

export async function updateCase(id: string, patch: Record<string, unknown>): Promise<ActionResult> {
  try {
    const session = await assertStaff();
    const db = await createClient();
    const clean = pickAllowed(patch, CASE_PATCH_KEYS);
    if (clean.status === "closed") clean.closed_at = new Date().toISOString();
    if (clean.status && clean.status !== "closed") clean.closed_at = null;
    const { data: before } = await db
      .from("crm_cases")
      .select("contact_id, company_id, deal_id, status, title")
      .eq("id", id)
      .maybeSingle();
    if (!before) return { ok: false, error: "Case not found." };
    const { error } = await db.from("crm_cases").update(clean).eq("id", id);
    if (error) throw error;
    if (clean.status === "closed" && before.status !== "closed") {
      await logCaseActivity(db, {
        contactId: before.contact_id as string,
        companyId: before.company_id as string | null,
        dealId: before.deal_id as string | null,
        caseId: id,
        subject: `Case closed: ${before.title as string}`,
        createdBy: session.user.id,
      });
    }
    revalidatePath(`${CRM}/cases`);
    if (before.contact_id) revalidatePath(`${CRM}/contacts/${before.contact_id}`);
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

export async function closeCase(id: string): Promise<ActionResult> {
  return updateCase(id, { status: "closed" as CaseStatus });
}

// ── Comms (from a contact record) ────────────────────────────────────────────
export async function emailContact(input: {
  contact_id: string;
  subject: string;
  body: string;
}): Promise<ActionResult> {
  try {
    const session = await assertStaff();
    const db = await createClient();
    const contact = await getContact(db, input.contact_id);
    if (!contact?.email) return { ok: false, error: "This contact has no email address." };
    if (contact.do_not_email) return { ok: false, error: "This contact is marked do-not-email." };
    const html = input.body.replace(/\n/g, "<br>");
    const res = await sendContactEmail(
      db,
      { contactId: input.contact_id, createdBy: session.user.id },
      { to: contact.email, subject: input.subject, html }
    );
    if (!res.ok) return { ok: false, error: res.error ?? "Email failed." };
    revalidatePath(`${CRM}/contacts/${input.contact_id}`);
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

export async function smsContact(input: {
  contact_id: string;
  body: string;
}): Promise<ActionResult> {
  try {
    const session = await assertStaff();
    const db = await createClient();
    const contact = await getContact(db, input.contact_id);
    if (!contact?.phone) return { ok: false, error: "This contact has no phone number." };
    if (contact.do_not_sms) return { ok: false, error: "This contact is marked do-not-SMS." };
    const res = await sendContactSms(
      db,
      { contactId: input.contact_id, createdBy: session.user.id },
      { to: contact.phone, body: input.body }
    );
    if (!res.ok) return { ok: false, error: res.error ?? "SMS failed." };
    revalidatePath(`${CRM}/contacts/${input.contact_id}`);
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

// Click-to-call: rings the agent's phone, then bridges to the contact.
export async function callContact(input: {
  contact_id: string;
  agent_number: string;
}): Promise<ActionResult> {
  try {
    const session = await assertStaff();
    const db = await createClient();
    const contact = await getContact(db, input.contact_id);
    if (!contact?.phone) return { ok: false, error: "This contact has no phone number." };
    const agent = toE164(input.agent_number);
    if (!agent) return { ok: false, error: "Enter a valid number to call you on." };
    const contactE164 = toE164(contact.phone);
    const cfg = await getTwilioConfig();
    if (!cfg?.fromNumber) return { ok: false, error: "No Twilio caller-ID number configured." };
    const twiml = `<?xml version="1.0" encoding="UTF-8"?><Response><Say>Connecting your Growth by the Numbers call.</Say><Dial callerId="${cfg.fromNumber}">${contactE164}</Dial></Response>`;
    const res = await placeCall({
      to: agent,
      twiml,
      statusCallback: `${appBaseUrl()}/api/twilio/status`,
    });
    if (!res.ok) return { ok: false, error: res.error ?? "Call failed." };
    await db.from("crm_activities").insert({
      contact_id: input.contact_id,
      type: "call",
      direction: "outbound",
      subject: "Outbound call placed",
      created_by: session.user.id,
      meta: { sid: res.sid ?? null, connected: "false" },
    });
    revalidatePath(`${CRM}/contacts/${input.contact_id}`);
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}
