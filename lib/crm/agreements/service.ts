import "server-only";
import { startOnboarding } from "@/lib/engagements/onboarding";
import type { SupabaseClient } from "@supabase/supabase-js";
import { effectiveEnvelopeStatus, type EnvelopeStatus, type RecipientStatus } from "@/lib/esign/types";
import { moveDealStageCore } from "../deal-stage";
import { contactName } from "../types";
import {
  EMPTY_ADVISOR,
  arizonaToday,
  changedFromStandard,
  checkAgreement,
  hasMsa,
  listLines,
  parseMoney,
  splitDeliverable,
  type Advisor,
  type AgreementContent,
  type AgreementOptions,
  type AgreementPerson,
  type AgreementKind,
  type AgreementStatus,
  type Check,
  type CheckContext,
  type Details,
  type MsaContent,
  type MsaTemplate,
  type SowContent,
  type SowTemplate,
  type TemplateKind,
} from "./model";

// Data layer for agreement packets. Every function takes the service-role
// client: the two tables have no write policies by design, and the reads join
// signature tables. Callers assertStaff()/requireStaff() first.

type DB = SupabaseClient;

export type TemplateRow<K extends TemplateKind = TemplateKind> = {
  id: string;
  kind: K;
  version: number;
  body: K extends "msa" ? MsaTemplate : SowTemplate;
  note: string | null;
  created_at: string;
};

export type AgreementRow = {
  id: string;
  deal_id: string;
  company_id: string;
  kind: AgreementKind;
  status: AgreementStatus;
  revision: number;
  sow_number: number | null;
  parent_id: string | null;
  msa_template_id: string | null;
  sow_template_id: string | null;
  advisor: Advisor;
  details: Details;
  msa: MsaContent | null;
  sow: SowContent | null;
  client_id: string | null;
  engagement_id: string | null;
  document_id: string | null;
  envelope_id: string | null;
  sent_by: string | null;
  sent_at: string | null;
  signed_at: string | null;
  updated_at: string;
};

export type EnvelopeView = {
  id: string;
  clientId: string;
  status: EnvelopeStatus;
  sentAt: string;
  expiresAt: string;
  completedAt: string | null;
  recipients: { id: string; name: string; email: string; kind: string; order: number; status: RecipientStatus; signedAt: string | null }[];
};

function must<T>(res: { data: T; error: { message: string; code?: string } | null }, what: string): T {
  if (res.error) {
    console.error("[agreements]", what, res.error.code ?? "no-code");
    if (res.error.code === "42P01" || res.error.code === "42703" || res.error.code === "PGRST205" || res.error.code === "PGRST204") {
      throw new Error("Agreements aren't set up in the database yet (migration 0042).");
    }
    throw new Error(`Couldn't load or save ${what}.`);
  }
  return res.data;
}

// ── Templates ───────────────────────────────────────────────────────────────

export async function currentTemplate<K extends TemplateKind>(db: DB, kind: K): Promise<TemplateRow<K> | null> {
  const res = await db
    .from("crm_agreement_templates")
    .select("id, kind, version, body, note, created_at")
    .eq("kind", kind)
    .order("version", { ascending: false })
    .limit(1)
    .maybeSingle();
  return (must(res, "the standard wording") as TemplateRow<K> | null) ?? null;
}

async function templateById<K extends TemplateKind>(db: DB, id: string | null): Promise<TemplateRow<K> | null> {
  if (!id) return null;
  const res = await db.from("crm_agreement_templates").select("id, kind, version, body, note, created_at").eq("id", id).maybeSingle();
  return (must(res, "the standard wording") as TemplateRow<K> | null) ?? null;
}

// ── Reads ───────────────────────────────────────────────────────────────────

const COLUMNS =
  "id, deal_id, company_id, kind, status, revision, sow_number, parent_id, msa_template_id, sow_template_id, advisor, details, msa, sow, client_id, engagement_id, document_id, envelope_id, sent_by, sent_at, signed_at, updated_at";

export async function getAgreement(db: DB, id: string): Promise<AgreementRow | null> {
  return must(await db.from("crm_agreements").select(COLUMNS).eq("id", id).maybeSingle(), "the agreement") as AgreementRow | null;
}

export async function getAgreementForDeal(db: DB, dealId: string): Promise<AgreementRow | null> {
  return must(await db.from("crm_agreements").select(COLUMNS).eq("deal_id", dealId).maybeSingle(), "the agreement") as AgreementRow | null;
}

export type AgreementListRow = Pick<
  AgreementRow,
  "id" | "deal_id" | "company_id" | "kind" | "status" | "sow_number" | "details" | "sent_at" | "signed_at" | "updated_at"
> & { company: { id: string; name: string } | null; deal: { id: string; title: string } | null; envelope: { status: EnvelopeStatus } | null };

export async function listAgreements(db: DB, opts: { companyId?: string } = {}): Promise<AgreementListRow[]> {
  let q = db
    .from("crm_agreements")
    .select(
      "id, deal_id, company_id, kind, status, sow_number, details, sent_at, signed_at, updated_at, company:crm_companies(id, name), deal:crm_deals(id, title), envelope:signature_envelope(status, expires_at)"
    )
    .order("updated_at", { ascending: false })
    .limit(300);
  if (opts.companyId) q = q.eq("company_id", opts.companyId);
  const rows = (must(await q, "agreements") ?? []) as unknown as (Omit<AgreementListRow, "envelope"> & {
    envelope: { status: string; expires_at: string } | null;
  })[];
  const now = new Date();
  return rows.map((r) => ({
    ...r,
    envelope: r.envelope ? { status: effectiveEnvelopeStatus({ status: r.envelope.status, expiresAt: r.envelope.expires_at }, now) } : null,
  }));
}

export async function getEnvelopeView(db: DB, envelopeId: string | null): Promise<EnvelopeView | null> {
  if (!envelopeId) return null;
  const [env, recs] = await Promise.all([
    db.from("signature_envelope").select("id, client_id, status, sent_at, expires_at, completed_at").eq("id", envelopeId).maybeSingle(),
    db.from("signature_recipient").select("id, name, email, kind, routing_order, status, signed_at").eq("envelope_id", envelopeId).order("routing_order"),
  ]);
  const e = must(env, "the signing status");
  if (!e) return null;
  return {
    id: e.id as string,
    clientId: e.client_id as string,
    status: effectiveEnvelopeStatus({ status: e.status as string, expiresAt: e.expires_at as string }, new Date()),
    sentAt: e.sent_at as string,
    expiresAt: e.expires_at as string,
    completedAt: (e.completed_at as string | null) ?? null,
    recipients: ((must(recs, "the signing status") ?? []) as Record<string, unknown>[]).map((r) => ({
      id: r.id as string,
      name: r.name as string,
      email: r.email as string,
      kind: r.kind as string,
      order: r.routing_order as number,
      status: r.status as RecipientStatus,
      signedAt: (r.signed_at as string | null) ?? null,
    })),
  };
}

/** The newest signed packet for this company that contains an MSA. */
export async function signedMsaFor(db: DB, companyId: string): Promise<AgreementRow | null> {
  const res = await db
    .from("crm_agreements")
    .select(COLUMNS)
    .eq("company_id", companyId)
    .eq("status", "signed")
    .in("kind", ["msa_sow", "msa"])
    .order("signed_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  return must(res, "the signed MSA") as AgreementRow | null;
}

export function toContent(a: AgreementRow): AgreementContent {
  return {
    kind: a.kind, sow_number: a.sow_number, advisor: { ...EMPTY_ADVISOR, ...a.advisor }, details: a.details ?? {}, msa: a.msa, sow: a.sow,
  };
}

export type CheckBase = Omit<CheckContext, "changed"> & { std: { msa: MsaContent | null; sow: SowContent | null } };

/** What the checks need besides the content; the builder re-runs them as staff type. */
export async function loadCheckBase(db: DB, a: AgreementRow): Promise<CheckBase> {
  const [msaT, sowT, parent] = await Promise.all([
    templateById<"msa">(db, a.msa_template_id),
    templateById<"sow">(db, a.sow_template_id),
    a.parent_id ? getAgreement(db, a.parent_id) : Promise.resolve(null),
  ]);
  return {
    today: arizonaToday(),
    hasParent: Boolean(parent),
    parentFee: parent ? parseMoney(parent.details?.monthly_fee) : null,
    std: { msa: msaT?.body ?? null, sow: sowT?.body ?? null },
  };
}

export async function runChecks(db: DB, a: AgreementRow): Promise<Check[]> {
  const base = await loadCheckBase(db, a);
  const content = toContent(a);
  return checkAgreement(content, { ...base, changed: changedFromStandard(content, base.std) });
}

// ── Choices ─────────────────────────────────────────────────────────────────

type ContactRow = { id: string; first_name: string | null; last_name: string | null; title: string | null; email: string | null };
export const toPerson = (c: ContactRow): AgreementPerson => ({
  id: c.id, name: contactName(c), title: c.title?.trim() ?? "", email: c.email?.trim() ?? "",
});

/** Facts about one client. An earlier answer for someone else is never a useful choice. */
const clientOnly = (key: string) =>
  /^(client|signer|msa)_/.test(key) || key === "effective_date" || key === "monthly_fee";

/** What the CRM can offer while writing. Choices are a convenience, so a failed read just offers fewer. */
export async function loadOptions(db: DB, a: AgreementRow): Promise<AgreementOptions> {
  const [contacts, company, others] = await Promise.all([
    db.from("crm_contacts").select("id, first_name, last_name, title, email").eq("company_id", a.company_id).order("first_name").limit(200),
    db.from("crm_companies").select("legal_name, entity_type, address").eq("id", a.company_id).maybeSingle(),
    db.from("crm_agreements").select("details, company:crm_companies(name)").neq("id", a.id).order("updated_at", { ascending: false }).limit(50),
  ]);
  for (const r of [contacts, company, others]) if (r.error) console.error("[agreements] choices", r.error.code ?? "no-code");
  const past: Record<string, string[]> = {};
  for (const o of (others.data ?? []) as unknown as { details: Details | null; company: { name: string } | null }[]) {
    const other = o.company?.name.trim().toLowerCase();
    for (const [k, raw] of Object.entries(o.details ?? {})) {
      const v = String(raw ?? "").trim();
      // A title or blank written around another client by name stays theirs.
      if (!v || clientOnly(k) || (other && v.toLowerCase().includes(other))) continue;
      const list = (past[k] ??= []);
      if (list.length < 10 && !list.includes(v)) list.push(v);
    }
  }
  return {
    people: ((contacts.data as ContactRow[] | null) ?? []).filter((c) => c.first_name || c.last_name).map(toPerson),
    company: {
      client_legal_name: (company.data?.legal_name as string | null)?.trim() ?? "",
      client_entity: (company.data?.entity_type as string | null)?.trim() ?? "",
      client_address: addressLine(company.data?.address),
    },
    past,
  };
}

// ── Start ───────────────────────────────────────────────────────────────────

const addressLine = (a: unknown): string => {
  if (typeof a === "string") return a.trim();
  if (!a || typeof a !== "object") return "";
  const o = a as Record<string, unknown>;
  if (typeof o.line === "string") return o.line.trim();
  return ["street", "city", "state", "zip"].map((k) => o[k]).filter((v): v is string => typeof v === "string" && v.trim() !== "").join(", ");
};
export { addressLine };

function freshSow(t: SowTemplate): SowContent {
  // The library's workstreams and the platform ownership terms are opt-in.
  return { ...t, workstreams: [], ownership: "", fee_basis: "same" };
}

function msaContentOf(t: MsaTemplate): MsaContent {
  return { intro: t.intro, sections: t.sections, signature_line: t.signature_line, exhibits: t.exhibits };
}

export async function startAgreement(db: DB, input: { dealId: string; actorId: string }): Promise<string> {
  const existing = await getAgreementForDeal(db, input.dealId);
  if (existing) return existing.id;

  const deal = must(
    await db
      .from("crm_deals")
      .select("id, title, value, value_type, status, start_date, term_days, company_id, contact:crm_contacts(first_name, last_name, email, title)")
      .eq("id", input.dealId)
      .maybeSingle(),
    "the deal"
  ) as unknown as {
    id: string; title: string; value: number; value_type: string; start_date: string | null; term_days: number | null;
    company_id: string | null; contact: { first_name: string | null; last_name: string | null; email: string | null; title: string | null } | null;
  } | null;
  if (!deal) throw new Error("Deal not found.");
  if (!deal.company_id) throw new Error("Link this deal to a company first.");

  const [companyRes, msaT, sowT, parent, prior, staffed] = await Promise.all([
    db.from("crm_companies").select("id, name, legal_name, entity_type, address").eq("id", deal.company_id).maybeSingle(),
    currentTemplate(db, "msa"),
    currentTemplate(db, "sow"),
    signedMsaFor(db, deal.company_id),
    db.from("crm_agreements").select("sow_number").eq("company_id", deal.company_id).not("sow_number", "is", null)
      .order("sow_number", { ascending: false }).limit(1).maybeSingle(),
    db.from("crm_contacts").select("first_name, last_name, email, title").eq("company_id", deal.company_id).limit(2),
  ]);
  // A deal with no contact still has an obvious one when the company has exactly one.
  const contact = deal.contact ?? (staffed.data?.length === 1 ? staffed.data[0] : null);
  const company = must(companyRes, "the company");
  if (!company) throw new Error("Company not found.");
  if (!msaT || !sowT) throw new Error("Add the standard MSA and SOW wording first, under Agreements.");

  const name = [contact?.first_name, contact?.last_name].filter(Boolean).join(" ").trim();
  const carried = parent?.details ?? {};
  const details: Details = {
    ...carried,
    client_legal_name: (company.legal_name as string | null) ?? carried.client_legal_name ?? "",
    client_entity: (company.entity_type as string | null) ?? carried.client_entity ?? "",
    client_address: addressLine(company.address) || carried.client_address || "",
    client_contact: carried.client_contact || name,
    signer_name: carried.signer_name || name,
    signer_title: carried.signer_title || contact?.title || "",
    signer_email: carried.signer_email || contact?.email || "",
    signer_for: carried.signer_for ?? "",
    effective_date: deal.start_date ?? "",
    initial_term_days: deal.term_days ? String(deal.term_days) : "",
    monthly_fee: deal.value_type === "monthly" && Number(deal.value) > 0 ? String(deal.value) : carried.monthly_fee ?? "",
    sow_title: deal.title,
    msa_date: parent?.details?.effective_date ?? "",
    msa_fee: "",
  };
  const kind: AgreementKind = parent ? "sow" : "msa_sow";
  const lastNo = Number((must(prior, "earlier SOWs") as { sow_number: number } | null)?.sow_number ?? 0);

  const res = await db
    .from("crm_agreements")
    .insert({
      deal_id: deal.id,
      company_id: deal.company_id,
      kind,
      sow_number: lastNo + 1,
      parent_id: parent?.id ?? null,
      msa_template_id: msaT.id,
      sow_template_id: sowT.id,
      advisor: msaT.body.advisor,
      details,
      msa: kind === "msa_sow" ? msaContentOf(msaT.body) : null,
      sow: freshSow(sowT.body),
      created_by: input.actorId,
      updated_by: input.actorId,
    })
    .select("id")
    .single();
  if (res.error?.code === "23505") {
    const again = await getAgreementForDeal(db, input.dealId);
    if (again) return again.id;
  }
  return (must(res, "the agreement") as { id: string }).id;
}

/** Fields to write when staff switch what this packet contains. */
export async function kindPatch(db: DB, a: AgreementRow, kind: AgreementKind): Promise<Record<string, unknown>> {
  const [msaT, sowT, parent] = await Promise.all([
    a.msa ? Promise.resolve(null) : currentTemplate(db, "msa"),
    a.sow ? Promise.resolve(null) : currentTemplate(db, "sow"),
    kind === "sow" ? signedMsaFor(db, a.company_id) : Promise.resolve(null),
  ]);
  const patch: Record<string, unknown> = { kind, parent_id: parent?.id ?? null };
  if (hasMsa(kind) && !a.msa) {
    if (!msaT) throw new Error("Add the standard MSA wording first.");
    patch.msa = msaContentOf(msaT.body);
    patch.msa_template_id = msaT.id;
  }
  if (kind !== "msa" && !a.sow) {
    if (!sowT) throw new Error("Add the standard SOW wording first.");
    patch.sow = freshSow(sowT.body);
    patch.sow_template_id = sowT.id;
  }
  if (kind !== "msa" && !a.sow_number) patch.sow_number = 1;
  if (parent) patch.details = { ...a.details, msa_date: parent.details?.effective_date ?? "" };
  return patch;
}

// ── After signing ───────────────────────────────────────────────────────────

/** Turn the SOW's workstreams and deliverables into the delivery checklist, only on an empty engagement. */
async function seedFromSow(db: DB, engagementId: string, sow: SowContent, startsOn: string | null): Promise<void> {
  const { count, error } = await db
    .from("engagement_phases").select("id", { count: "exact", head: true }).eq("engagement_id", engagementId);
  if (error) throw new Error("Couldn't read the delivery checklist.");
  if ((count ?? 0) > 0 || sow.workstreams.length === 0) return;
  const { data: phases, error: phaseErr } = await db
    .from("engagement_phases")
    .upsert(
      sow.workstreams.map((w, i) => ({
        engagement_id: engagementId, sequence: i + 1, name: w.name.trim().slice(0, 200), purpose: w.purpose.trim() || null, starts_on: startsOn,
      })),
      { onConflict: "engagement_id,sequence", ignoreDuplicates: true }
    )
    .select("id, sequence");
  if (phaseErr) throw new Error("Couldn't create the delivery checklist.");
  const rows = (phases ?? []).flatMap((p) =>
    listLines(sow.workstreams[(p.sequence as number) - 1]?.deliverables ?? "").map((line, k) => ({
      phase_id: p.id as string, sequence: k + 1, ...splitDeliverable(line),
    }))
  );
  if (!rows.length) return;
  const { error: delErr } = await db.from("engagement_deliverables").insert(rows);
  if (delErr) {
    // Without this the zero-phases guard would block every retry.
    await db.from("engagement_phases").delete().in("id", (phases ?? []).map((p) => p.id as string));
    throw new Error("Couldn't create the delivery checklist.");
  }
}

/**
 * Everything that follows both signatures: the delivery checklist, the client
 * workspace, the deal moving to Won, then the packet itself marked signed.
 * Idempotent, and the packet is marked last, so a failure part way is retried
 * by the "Finish updates" button. Returns false when there is nothing to do.
 */
export async function applyCompletedEnvelope(db: DB, envelopeId: string): Promise<boolean> {
  const { data, error } = await db.from("crm_agreements").select(COLUMNS).eq("envelope_id", envelopeId).maybeSingle();
  // Not every envelope comes from the builder, and 0042 may not be applied yet.
  if (error || !data) return false;
  const a = data as unknown as AgreementRow;
  if (a.status !== "sent" && a.status !== "sending") return false;
  const env = await getEnvelopeView(db, envelopeId);
  if (!env || env.status !== "completed") return false;

  if (a.engagement_id && a.sow && a.kind !== "msa") {
    await seedFromSow(db, a.engagement_id, a.sow, a.details.effective_date || null);
  }
  if (a.client_id) {
    const { error: cErr } = await db.from("clients").update({ status: "active" }).eq("id", a.client_id).eq("status", "prospect");
    if (cErr) throw new Error("Couldn't activate the client workspace.");
    // The list is a head start, not part of the agreement: if it fails, staff can add it by hand.
    await startOnboarding(db, { clientId: a.client_id, engagementId: a.engagement_id, startsOn: a.details.effective_date || null })
      .catch((e) => console.error("[agreements] onboarding", e instanceof Error ? e.message : "failed"));
  }
  const { data: won } = await db.from("crm_stages").select("id").eq("is_won", true).order("position").limit(1).maybeSingle();
  if (won?.id && a.sent_by) {
    const moved = await moveDealStageCore(db, { dealId: a.deal_id, stageId: won.id as string, actorId: a.sent_by });
    if (!moved.ok) throw new Error(moved.error);
  }
  const { data: done, error: sErr } = await db
    .from("crm_agreements")
    .update({ status: "signed", signed_at: env.completedAt ?? new Date().toISOString() })
    .eq("id", a.id)
    .in("status", ["sent", "sending"])
    .select("id");
  if (sErr) throw new Error("Couldn't mark the agreement signed.");
  if (done?.length) {
    await db.from("crm_activities").insert({
      company_id: a.company_id, deal_id: a.deal_id, type: "system", subject: "Agreement signed by both sides", meta: { agreement_id: a.id },
    });
    // Nobody is emailed on their own: a person decides who at the client gets a login.
    const { count } = !a.client_id ? { count: null } : await db.from("memberships").select("user_id", { count: "exact", head: true }).eq("client_id", a.client_id);
    if (count === 0) {
      await db.from("crm_tasks").insert({
        title: "Invite the new client to their portal", company_id: a.company_id, deal_id: a.deal_id, priority: "high",
        due_at: new Date().toISOString(), assignee: a.sent_by, created_by: a.sent_by,
      });
    }
  }
  return true;
}
