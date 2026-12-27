import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { companyName } from "@/lib/crm/company-name";
import { everyRow, loaded } from "@/lib/supabase/read";
import { dealMoney, type DealMoney } from "@/lib/crm/deal-money";
import type {
  CampaignStats,
  CrmActivity,
  CrmCampaign,
  CrmCampaignStep,
  CrmCase,
  CrmCaseJoined,
  CrmCompany,
  CrmContact,
  CrmContactWithCompany,
  CrmDeal,
  CrmDealJoined,
  CrmMessage,
  CrmSegment,
  CrmStage,
  CrmTask,
  CrmTaskJoined,
  CrmTemplate,
  CrmEnrollmentWithCampaign,
  LifecycleStage,
} from "./types";

// Data-access layer for the CRM. Every function takes a Supabase client so the
// caller decides the security context: pages/actions pass the RLS-bound server
// client (the admin satisfies the is_admin() policies), while webhooks and cron
// pass the service-role client (no cookie session, RLS bypassed).
//
// Reads throw when the query fails (see loaded()), so an outage never looks
// like an empty CRM. The findContactBy* lookups don't: webhooks use them and
// must keep going.

type DB = SupabaseClient;

// ── Stages ───────────────────────────────────────────────────────────────────
export async function getStages(db: DB): Promise<CrmStage[]> {
  const { data } = loaded("stages", await db.from("crm_stages").select("*").order("position"));
  return (data as CrmStage[]) ?? [];
}

// ── Contacts ─────────────────────────────────────────────────────────────────
export type ContactFilter = {
  search?: string;
  stage?: LifecycleStage;
  owner?: string;
  tag?: string;
  limit?: number;
  offset?: number;
};

export async function listContacts(
  db: DB,
  filter: ContactFilter = {}
): Promise<{ rows: CrmContactWithCompany[]; count: number }> {
  const limit = filter.limit ?? 50;
  const offset = filter.offset ?? 0;
  let q = db
    .from("crm_contacts")
    .select("*, company:crm_companies(id, name)", { count: "exact" })
    .order("updated_at", { ascending: false })
    .range(offset, offset + limit - 1);

  if (filter.stage) q = q.eq("lifecycle_stage", filter.stage);
  if (filter.owner) q = q.eq("owner", filter.owner);
  if (filter.tag) q = q.contains("tags", [filter.tag]);
  if (filter.search) {
    const s = filter.search.replace(/[%,]/g, " ").trim();
    q = q.or(
      `first_name.ilike.%${s}%,last_name.ilike.%${s}%,email.ilike.%${s}%,phone.ilike.%${s}%`
    );
  }
  const { data, count } = loaded("contacts", await q);
  return { rows: (data as CrmContactWithCompany[]) ?? [], count: count ?? 0 };
}

export async function getContact(
  db: DB,
  id: string
): Promise<CrmContactWithCompany | null> {
  const { data } = loaded("the contact", await db
    .from("crm_contacts")
    .select("*, company:crm_companies(id, name)")
    .eq("id", id)
    .maybeSingle());
  return (data as CrmContactWithCompany) ?? null;
}

/** Find a contact by email or phone — used to thread inbound comms. */
export async function findContactByEmail(db: DB, email: string): Promise<CrmContact | null> {
  // Emails are stored lowercased; use eq (not ilike) so an address containing
  // `_` or `%` isn't treated as a LIKE wildcard (which could match the wrong
  // contact or make .maybeSingle() throw on multiple matches).
  const { data } = await db
    .from("crm_contacts")
    .select("*")
    .eq("email", email.trim().toLowerCase())
    .maybeSingle();
  return (data as CrmContact) ?? null;
}

export async function findContactByPhone(db: DB, phone: string): Promise<CrmContact | null> {
  // Match on the last 10 digits to tolerate +1 / formatting differences.
  const digits = phone.replace(/\D/g, "").slice(-10);
  if (!digits) return null;
  const { data } = await db
    .from("crm_contacts")
    .select("*")
    .ilike("phone", `%${digits}%`)
    .limit(1);
  return ((data as CrmContact[]) ?? [])[0] ?? null;
}

// ── Timeline ─────────────────────────────────────────────────────────────────
export async function getContactTimeline(
  db: DB,
  contactId: string,
  limit = 200
): Promise<CrmActivity[]> {
  const { data } = loaded("the timeline", await db
    .from("crm_activities")
    .select("*")
    .eq("contact_id", contactId)
    .order("occurred_at", { ascending: false })
    .limit(limit));
  return (data as CrmActivity[]) ?? [];
}

export async function getContactMessages(
  db: DB,
  contactId: string,
  limit = 100
): Promise<CrmMessage[]> {
  const { data } = loaded("messages", await db
    .from("crm_messages")
    .select("*")
    .eq("contact_id", contactId)
    .order("created_at", { ascending: false })
    .limit(limit));
  return (data as CrmMessage[]) ?? [];
}

// ── Companies ────────────────────────────────────────────────────────────────
/** Archived companies are left out unless asked for. */
export async function listCompanies(db: DB, search?: string, opts: { archived?: boolean } = {}): Promise<CrmCompany[]> {
  let q = db.from("crm_companies").select("*").order("name").limit(500);
  if (search) q = q.ilike("name", `%${search}%`);
  const { data } = loaded("companies", await q);
  return ((data as CrmCompany[]) ?? []).filter((c) => Boolean(c.archived_at) === Boolean(opts.archived));
}

export async function getCompany(db: DB, id: string): Promise<CrmCompany | null> {
  const { data } = loaded("the company", await db.from("crm_companies").select("*").eq("id", id).maybeSingle());
  return (data as CrmCompany) ?? null;
}

export async function getCompanyContacts(db: DB, companyId: string): Promise<CrmContact[]> {
  const { data } = loaded("contacts", await db
    .from("crm_contacts")
    .select("*")
    .eq("company_id", companyId)
    .order("updated_at", { ascending: false }));
  return (data as CrmContact[]) ?? [];
}

// ── Deals ────────────────────────────────────────────────────────────────────
export async function listDeals(db: DB, status = "open"): Promise<CrmDealJoined[]> {
  let q = db
    .from("crm_deals")
    .select(
      "*, company:crm_companies(id, name), contact:crm_contacts(id, first_name, last_name)"
    )
    .order("updated_at", { ascending: false });
  if (status !== "all") q = q.eq("status", status);
  const { data } = loaded("deals", await q);
  return (data as CrmDealJoined[]) ?? [];
}

export async function getCompanyDeals(db: DB, companyId: string): Promise<(CrmDeal & { stage: { name: string } | null })[]> {
  const { data } = loaded("deals", await db
    .from("crm_deals")
    .select("*, stage:crm_stages(name)")
    .eq("company_id", companyId)
    .order("updated_at", { ascending: false }));
  return (data as (CrmDeal & { stage: { name: string } | null })[]) ?? [];
}

export async function getDealTasks(db: DB, dealId: string): Promise<CrmTask[]> {
  const { data } = loaded("tasks", await db
    .from("crm_tasks")
    .select("*")
    .eq("deal_id", dealId)
    .eq("status", "open")
    .order("due_at", { ascending: true, nullsFirst: false }));
  return (data as CrmTask[]) ?? [];
}

/** Newest first, for a deal or a company page. */
export async function getActivities(
  db: DB,
  by: { dealId: string } | { companyId: string },
  limit = 60
): Promise<CrmActivity[]> {
  const q = db.from("crm_activities").select("*").order("occurred_at", { ascending: false }).limit(limit);
  const { data } = loaded("activity", await ("dealId" in by ? q.eq("deal_id", by.dealId) : q.eq("company_id", by.companyId)));
  return (data as CrmActivity[]) ?? [];
}

export async function getDeal(db: DB, id: string): Promise<CrmDealJoined | null> {
  const { data } = loaded("the deal", await db
    .from("crm_deals")
    .select(
      "*, company:crm_companies(id, name), contact:crm_contacts(id, first_name, last_name)"
    )
    .eq("id", id)
    .maybeSingle());
  return (data as CrmDealJoined) ?? null;
}

// ── Tasks ────────────────────────────────────────────────────────────────────
export async function listTasks(
  db: DB,
  opts: { status?: string; limit?: number } = {}
): Promise<CrmTaskJoined[]> {
  let q = db
    .from("crm_tasks")
    .select("*, contact:crm_contacts(id, first_name, last_name)")
    .order("due_at", { ascending: true, nullsFirst: false })
    .limit(opts.limit ?? 200);
  if (opts.status && opts.status !== "all") q = q.eq("status", opts.status);
  const { data } = loaded("tasks", await q);
  return (data as CrmTaskJoined[]) ?? [];
}

export async function getContactTasks(db: DB, contactId: string): Promise<CrmTask[]> {
  const { data } = loaded("tasks", await db
    .from("crm_tasks")
    .select("*")
    .eq("contact_id", contactId)
    .order("due_at", { ascending: true, nullsFirst: false }));
  return (data as CrmTask[]) ?? [];
}

export async function getContactDeals(db: DB, contactId: string): Promise<CrmDeal[]> {
  const { data } = loaded("deals", await db
    .from("crm_deals")
    .select("*")
    .eq("contact_id", contactId)
    .order("updated_at", { ascending: false }));
  return (data as CrmDeal[]) ?? [];
}

// ── Cases ────────────────────────────────────────────────────────────────────
export async function listCases(
  db: DB,
  opts: { status?: string; contactId?: string; limit?: number } = {}
): Promise<CrmCaseJoined[]> {
  let q = db
    .from("crm_cases")
    .select("*, contact:crm_contacts(id, first_name, last_name)")
    .order("due_at", { ascending: true, nullsFirst: false })
    .limit(opts.limit ?? 200);
  if (opts.status && opts.status !== "all") q = q.eq("status", opts.status);
  if (opts.contactId) q = q.eq("contact_id", opts.contactId);
  const { data } = loaded("cases", await q);
  return (data as CrmCaseJoined[]) ?? [];
}

export async function getCase(db: DB, id: string): Promise<CrmCaseJoined | null> {
  const { data } = loaded("the case", await db
    .from("crm_cases")
    .select("*, contact:crm_contacts(id, first_name, last_name)")
    .eq("id", id)
    .maybeSingle());
  return (data as CrmCaseJoined) ?? null;
}

export async function getContactCases(db: DB, contactId: string): Promise<CrmCase[]> {
  const { data } = loaded("cases", await db
    .from("crm_cases")
    .select("*")
    .eq("contact_id", contactId)
    .order("opened_at", { ascending: false }));
  return (data as CrmCase[]) ?? [];
}

export async function getLastEnrollment(
  db: DB,
  contactId: string
): Promise<CrmEnrollmentWithCampaign | null> {
  const { data } = loaded("the last campaign", await db
    .from("crm_enrollments")
    .select("*, campaign:crm_campaigns(id, name, status, channel)")
    .eq("contact_id", contactId)
    .order("enrolled_at", { ascending: false })
    .limit(1)
    .maybeSingle());
  return (data as CrmEnrollmentWithCampaign) ?? null;
}

// ── Campaigns ────────────────────────────────────────────────────────────────
export async function listCampaigns(db: DB): Promise<CrmCampaign[]> {
  const { data } = loaded("campaigns", await db
    .from("crm_campaigns")
    .select("*")
    .order("created_at", { ascending: false }));
  return (data as CrmCampaign[]) ?? [];
}

export async function getCampaign(db: DB, id: string): Promise<CrmCampaign | null> {
  const { data } = loaded("the campaign", await db.from("crm_campaigns").select("*").eq("id", id).maybeSingle());
  return (data as CrmCampaign) ?? null;
}

export async function getCampaignSteps(db: DB, campaignId: string): Promise<CrmCampaignStep[]> {
  const { data } = loaded("campaign steps", await db
    .from("crm_campaign_steps")
    .select("*")
    .eq("campaign_id", campaignId)
    .order("position"));
  return (data as CrmCampaignStep[]) ?? [];
}

export async function listSegments(db: DB): Promise<CrmSegment[]> {
  const { data } = loaded("segments", await db.from("crm_segments").select("*").order("name"));
  return (data as CrmSegment[]) ?? [];
}

export async function listTemplates(db: DB, channel?: "email" | "sms"): Promise<CrmTemplate[]> {
  let q = db.from("crm_templates").select("*").order("name");
  if (channel) q = q.eq("channel", channel);
  const { data } = loaded("templates", await q);
  return (data as CrmTemplate[]) ?? [];
}

export async function getCampaignStats(db: DB, campaignId: string): Promise<CampaignStats> {
  const countOf = (status?: string) => {
    let q = db.from("crm_messages").select("id", { count: "exact", head: true }).eq("campaign_id", campaignId);
    if (status) q = q.eq("status", status);
    return q;
  };
  const [
    { count: enrolled },
    { count: active },
    { count: completed },
    { count: messages },
    { count: sent },
    { count: delivered },
    { count: opened },
    { count: clicked },
    { count: bounced },
  ] = (
    await Promise.all([
    db.from("crm_enrollments").select("id", { count: "exact", head: true }).eq("campaign_id", campaignId),
    db.from("crm_enrollments").select("id", { count: "exact", head: true }).eq("campaign_id", campaignId).eq("status", "active"),
    db.from("crm_enrollments").select("id", { count: "exact", head: true }).eq("campaign_id", campaignId).eq("status", "completed"),
    countOf(),
    countOf("sent"),
    countOf("delivered"),
    countOf("opened"),
    countOf("clicked"),
    countOf("bounced"),
    ])
  ).map((r) => loaded("campaign results", r));
  return {
    enrolled: enrolled ?? 0,
    active: active ?? 0,
    completed: completed ?? 0,
    messages: messages ?? 0,
    sent: sent ?? 0,
    delivered: delivered ?? 0,
    opened: opened ?? 0,
    clicked: clicked ?? 0,
    bounced: bounced ?? 0,
  };
}

// ── Ingest ───────────────────────────────────────────────────────────────────
/**
 * Upsert a website contact-form submission into the CRM: find/create the
 * company, find/create the contact (by email), and append a form_submission
 * activity. Best-effort — call with the service-role client from the public
 * contact action. Never throws to the caller; returns the contact id or null.
 */
export async function ingestFormSubmission(
  db: DB,
  input: {
    name: string;
    email: string;
    company?: string | null;
    revenue?: string | null;
    message: string;
    submissionId?: string | null;
    /** CRM source tag. Defaults to the contact form; other public forms pass their own. */
    source?: string;
    /** Activity subject line. Defaults to the contact form's. */
    subject?: string;
    /** Extra activity meta, merged after the defaults. */
    meta?: Record<string, unknown>;
  }
): Promise<string | null> {
  try {
    const email = input.email.trim().toLowerCase();
    const source = input.source ?? "contact_form";
    let companyId: string | null = null;
    const name = companyName(input.company);
    if (name) {
      const { data: existing } = await db
        .from("crm_companies")
        .select("id")
        .ilike("name", name)
        .limit(1)
        .maybeSingle();
      if (existing?.id) companyId = existing.id as string;
      else {
        const { data: created } = await db
          .from("crm_companies")
          .insert({ name, source })
          .select("id")
          .single();
        companyId = (created?.id as string) ?? null;
      }
    }

    let contact = await findContactByEmail(db, email);
    if (!contact) {
      const first = input.name.split(" ")[0] || null;
      const last = input.name.split(" ").slice(1).join(" ") || null;
      const { data: created } = await db
        .from("crm_contacts")
        .insert({
          first_name: first,
          last_name: last,
          email,
          company_id: companyId,
          lifecycle_stage: "lead",
          source,
          notes: input.message,
        })
        .select("*")
        .single();
      contact = (created as CrmContact) ?? null;
    } else if (companyId && !contact.company_id) {
      await db.from("crm_contacts").update({ company_id: companyId }).eq("id", contact.id);
    }

    if (!contact) return null;

    await db.from("crm_activities").insert({
      contact_id: contact.id,
      company_id: companyId,
      type: "form_submission",
      direction: "inbound",
      subject: input.subject ?? "Website contact form",
      body: input.message,
      meta: {
        revenue_stage: input.revenue ?? null,
        source_id: input.submissionId ?? null,
        ...(input.meta ?? {}),
      },
    });
    return contact.id;
  } catch (e) {
    console.error("ingestFormSubmission:", e);
    return null;
  }
}

// ── Dashboard ────────────────────────────────────────────────────────────────
export type CrmDashboard = {
  contactsTotal: number;
  contactsByStage: Record<string, number>;
  openDeals: number;
  /** Open deal counts keyed by stage_id (deals with no stage are not keyed). */
  openDealsByStage: Record<string, number>;
  pipelineValue: DealMoney;
  /** Each deal counted at its stage's chance of closing. */
  weightedPipeline: DealMoney;
  wonThisMonth: number;
  wonValueThisMonth: DealMoney;
  tasksOpen: number;
  tasksOverdue: number;
  msgsSent30d: number;
  needsAttention: CrmContactWithCompany[];
};

export async function getDashboard(db: DB): Promise<CrmDashboard> {
  const now = new Date();
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).toISOString();
  const thirtyAgo = new Date(now.getTime() - 30 * 864e5).toISOString();

  const [
    stages,
    contactsRes,
    openDealsRes,
    wonRes,
    tasksOpenRes,
    tasksOverdueRes,
    msgsRes,
    stageCounts,
    attention,
  ] = await Promise.all([
    getStages(db),
    db.from("crm_contacts").select("id", { count: "exact", head: true }),
    db.from("crm_deals").select("value, value_type, stage_id, status").eq("status", "open"),
    db.from("crm_deals").select("value, value_type").eq("status", "won").gte("closed_at", monthStart),
    db.from("crm_tasks").select("id", { count: "exact", head: true }).eq("status", "open"),
    db.from("crm_tasks").select("id", { count: "exact", head: true }).eq("status", "open").lt("due_at", now.toISOString()),
    db.from("crm_messages").select("id", { count: "exact", head: true }).eq("direction", "outbound").gte("created_at", thirtyAgo),
    everyRow("contacts by stage", (from, to) =>
      db.from("crm_contacts").select("lifecycle_stage").order("id").range(from, to)
    ),
    db
      .from("crm_contacts")
      .select("*, company:crm_companies(id, name)")
      .not("next_follow_up_at", "is", null)
      .lte("next_follow_up_at", now.toISOString())
      .order("next_follow_up_at", { ascending: true })
      .limit(10),
  ]);
  for (const r of [contactsRes, openDealsRes, wonRes, tasksOpenRes, tasksOverdueRes, msgsRes, attention]) {
    loaded("the CRM overview", r);
  }

  const probByStage = new Map(stages.map((s) => [s.id, Number(s.probability)]));
  type Row = { value: number; value_type: string | null; stage_id: string | null };
  const openRows = (openDealsRes.data as Row[]) ?? [];
  const openByStage: Record<string, number> = {};
  for (const d of openRows) {
    if (d.stage_id) openByStage[d.stage_id] = (openByStage[d.stage_id] ?? 0) + 1;
  }

  const weighted = openRows.map((d) => ({
    ...d,
    value: (Number(d.value) || 0) * (d.stage_id ? probByStage.get(d.stage_id) ?? 0 : 0),
  }));

  const byStage: Record<string, number> = {};
  for (const r of stageCounts as { lifecycle_stage: string }[]) {
    byStage[r.lifecycle_stage] = (byStage[r.lifecycle_stage] ?? 0) + 1;
  }

  return {
    contactsTotal: contactsRes.count ?? 0,
    contactsByStage: byStage,
    openDeals: (openDealsRes.data ?? []).length,
    openDealsByStage: openByStage,
    pipelineValue: dealMoney(openRows),
    weightedPipeline: dealMoney(weighted),
    wonThisMonth: (wonRes.data ?? []).length,
    wonValueThisMonth: dealMoney((wonRes.data as Row[]) ?? []),
    tasksOpen: tasksOpenRes.count ?? 0,
    tasksOverdue: tasksOverdueRes.count ?? 0,
    msgsSent30d: msgsRes.count ?? 0,
    needsAttention: (attention.data as CrmContactWithCompany[]) ?? [],
  };
}
