"use server";

import { revalidatePath } from "next/cache";
import { unstable_rethrow } from "next/navigation";
import { z } from "zod";
import { assertStaff } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { CHANNEL_KEY, CHANNELS } from "./channels";
import type { ActionResult } from "./types";

// Sorting new leads, and putting companies away. Nothing here deletes: junk is
// hidden and can be brought back.

const Uuid = z.string().uuid();
const CRM = "/portal/crm";

function fail(e: unknown): { ok: false; error: string } {
  unstable_rethrow(e);
  console.error("[crm-leads]", e instanceof Error ? e.message : "failed");
  return { ok: false, error: "Couldn't save that. Try again." };
}
function refresh() {
  revalidatePath(CRM);
  revalidatePath(`${CRM}/contacts`);
  revalidatePath(`${CRM}/companies`);
}

/** A real lead: move it on so it leaves the new list, owned by whoever picked it up. */
export async function keepLead(contactId: string): Promise<ActionResult> {
  try {
    const session = await assertStaff();
    if (!Uuid.safeParse(contactId).success) return { ok: false, error: "Contact not found." };
    const db = await createClient();
    const { error } = await db.from("crm_contacts").update({ lifecycle_stage: "prospect", owner: session.user.id }).eq("id", contactId).eq("lifecycle_stage", "lead");
    if (error) throw new Error(error.message);
    refresh();
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

/** Junk: disqualify the contact, and archive its company when nothing else there is live. */
export async function junkLead(contactId: string): Promise<ActionResult> {
  try {
    const session = await assertStaff();
    if (!Uuid.safeParse(contactId).success) return { ok: false, error: "Contact not found." };
    const db = await createClient();
    const { data, error } = await db.from("crm_contacts").update({ lifecycle_stage: "disqualified" })
      .eq("id", contactId).eq("lifecycle_stage", "lead").select("company_id").maybeSingle();
    if (error) throw new Error(error.message);
    if (data?.company_id) {
      const [people, deals] = await Promise.all([
        db.from("crm_contacts").select("id", { count: "exact", head: true }).eq("company_id", data.company_id).neq("lifecycle_stage", "disqualified"),
        db.from("crm_deals").select("id", { count: "exact", head: true }).eq("company_id", data.company_id),
      ]);
      // A failed count must not read as "nothing here".
      if (people.error || deals.error) throw new Error("count failed");
      if (people.count === 0 && deals.count === 0) {
        const { error: aErr } = await db.from("crm_companies").update({ archived_at: new Date().toISOString(), archived_by: session.user.id })
          .eq("id", data.company_id).is("client_id", null).is("archived_at", null);
        if (aErr) throw new Error(aErr.message);
      }
    }
    refresh();
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

/** Staff know how someone found us better than a link does. Null goes back to what was recorded. */
export async function setContactChannel(contactId: string, channel: string | null): Promise<ActionResult> {
  try {
    await assertStaff();
    if (!Uuid.safeParse(contactId).success) return { ok: false, error: "Contact not found." };
    if (channel !== null && !CHANNELS.includes(channel)) return { ok: false, error: "Pick one from the list." };
    const db = await createClient();
    const { data, error } = await db.from("crm_contacts").select("custom").eq("id", contactId).maybeSingle();
    if (error) throw new Error(error.message);
    if (!data) return { ok: false, error: "That contact no longer exists." };
    const custom = { ...((data.custom as Record<string, unknown> | null) ?? {}) };
    if (channel) custom[CHANNEL_KEY] = channel;
    else delete custom[CHANNEL_KEY];
    const { error: uErr } = await db.from("crm_contacts").update({ custom }).eq("id", contactId);
    if (uErr) throw new Error(uErr.message);
    refresh();
    revalidatePath(`${CRM}/contacts/${contactId}`);
    revalidatePath(`${CRM}/overview`);
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

export async function setCompanyArchived(companyId: string, archived: boolean): Promise<ActionResult> {
  try {
    const session = await assertStaff();
    if (!Uuid.safeParse(companyId).success) return { ok: false, error: "Company not found." };
    const db = await createClient();
    if (archived) {
      const [company, open] = await Promise.all([
        db.from("crm_companies").select("client_id").eq("id", companyId).maybeSingle(),
        db.from("crm_deals").select("id", { count: "exact", head: true }).eq("company_id", companyId).eq("status", "open"),
      ]);
      if (company.error || open.error) throw new Error("check failed");
      if (company.data?.client_id) return { ok: false, error: "This company has a client workspace, so it can't be archived." };
      if (open.count) return { ok: false, error: "Close this company's open deals first." };
    }
    const { error } = await db.from("crm_companies").update(
      archived ? { archived_at: new Date().toISOString(), archived_by: session.user.id } : { archived_at: null, archived_by: null }
    ).eq("id", companyId);
    if (error) throw new Error(error.message);
    refresh();
    revalidatePath(`${CRM}/companies/${companyId}`);
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}
