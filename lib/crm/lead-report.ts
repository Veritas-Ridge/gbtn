import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  foundThrough, summarizeLeads,
  type FoundThrough, type LeadActivity, type LeadContact, type LeadDeal, type LeadReport,
} from "./channels";

// Loads what lib/crm/channels.ts adds up. Callers authorize first.

type DB = SupabaseClient;
type Page = PromiseLike<{ data: unknown; error: { message: string } | null }>;

/** Someone writing in or booking a call. Meetings synced from Outlook don't count. */
export const INBOUND_ACTIVITY = "type.eq.form_submission,meta->>provider.eq.calendly";

const PAGE = 1000;

/** Supabase stops at 1,000 rows without saying so, which would skew the totals. */
async function all<T>(page: (from: number, to: number) => Page): Promise<T[]> {
  const out: T[] = [];
  for (;;) {
    const { data, error } = await page(out.length, out.length + PAGE - 1);
    if (error) throw new Error(error.message);
    const rows = (data as T[] | null) ?? [];
    out.push(...rows);
    if (rows.length < PAGE) return out;
  }
}

/** Null when it couldn't load, so the rest of the page still shows. */
export async function loadLeadReport(db: DB, since: string | null): Promise<LeadReport | null> {
  try {
    const [contacts, activities, deals] = await Promise.all([
      all<LeadContact>((a, b) => db.from("crm_contacts").select("id, source, lifecycle_stage, created_at, custom").order("id").range(a, b)),
      all<LeadActivity>((a, b) => db.from("crm_activities").select("contact_id, occurred_at, meta").or(INBOUND_ACTIVITY).order("id").range(a, b)),
      all<LeadDeal>((a, b) => db.from("crm_deals").select("id, contact_id, status, value, value_type, created_at").order("id").range(a, b)),
    ]);
    return summarizeLeads({ contacts, activities, deals }, since);
  } catch (e) {
    console.error("[crm-leads] report", e instanceof Error ? e.message : "failed");
    return null;
  }
}

export async function getFoundThrough(db: DB, contact: LeadContact): Promise<FoundThrough | null> {
  const { data, error } = await db.from("crm_activities").select("contact_id, occurred_at, meta")
    .eq("contact_id", contact.id).or(INBOUND_ACTIVITY).order("occurred_at").limit(200);
  if (error) {
    console.error("[crm-leads] channel", error.code ?? "no-code");
    return null;
  }
  return foundThrough(contact, data as LeadActivity[]);
}
