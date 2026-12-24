"use server";

import { createHash, randomUUID } from "crypto";
import { revalidatePath } from "next/cache";
import { unstable_rethrow } from "next/navigation";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { assertAdmin, assertStaff, type SessionContext } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { createEnvelope, listStaffSigners } from "@/lib/esign/engine";
import { EsignStaffError, staffMessage } from "@/lib/esign/errors";
import { inspectSourcePdf } from "@/lib/esign/seal";
import { draftSowFromNotes, improveSowText, type SowDraft } from "./agreements/ai";
import {
  FEE_BASES, addDays, hasMsa, hasSow, isEditable, isIsoDate, packetTitle, parseMoney, renderDocs, termDays,
  type AgreementKind, type AgreementPerson,
} from "./agreements/model";
import { buildPacketPdf } from "./agreements/pdf";
import {
  applyCompletedEnvelope, currentTemplate, getAgreement, getEnvelopeView, kindPatch, runChecks, startAgreement, toContent, toPerson,
  type AgreementRow,
} from "./agreements/service";
import { moveDealStageCore } from "./deal-stage";
import { provisionClientFromName } from "./engagements";
import type { ActionResult } from "./types";

// Agreement packets. Writes use the service role (0042 has no write policies),
// so the gate at the top of each action IS the permission:
//   assertStaff  write, check, draft with AI, hand over for review
//   assertAdmin  send, revise what was sent, change the standard wording
// Sending needs an admin because it opens a client's workspace and emails them.

const CRM = "/portal/crm";
const BUCKET = "client-files";

class UserError extends Error {}

function fail(e: unknown): { ok: false; error: string } {
  unstable_rethrow(e);
  if (e instanceof EsignStaffError) return { ok: false, error: staffMessage(e) };
  return { ok: false, error: e instanceof Error ? e.message : "Something went wrong." };
}

function refresh(a: { deal_id: string; company_id: string }) {
  revalidatePath(`${CRM}/deals`);
  revalidatePath(`${CRM}/deals/${a.deal_id}`);
  revalidatePath(`${CRM}/deals/${a.deal_id}/agreement`);
  revalidatePath(`${CRM}/companies/${a.company_id}`);
  revalidatePath(`${CRM}/agreements`);
}

const Uuid = z.string().uuid();
const Text = z.string().max(40_000);
const sectionSchema = z.object({ id: z.string().min(1).max(60), heading: z.string().max(200), body: Text });
const msaSchema = z.object({
  intro: Text, sections: z.array(sectionSchema).max(60), signature_line: z.string().max(1000), exhibits: z.array(sectionSchema).max(10),
});
const advisorSchema = z.object({
  legal_name: z.string().max(200), short_name: z.string().max(200), entity: z.string().max(200), address: z.string().max(300),
  email: z.string().max(254), signer_name: z.string().max(120), signer_title: z.string().max(120),
});
const workstreamSchema = z.object({
  id: z.string().min(1).max(60), name: z.string().max(200), timing: z.string().max(200), purpose: z.string().max(2000),
  activities: Text, deliverables: Text,
});
const sowSchema = z.object({
  intro: Text, situation: Text, objective: Text, approach: Text, workstreams: z.array(workstreamSchema).max(26),
  ownership: Text, rhythm: Text, access: Text, assumptions: Text, out_of_scope: Text, term_fee: Text,
  fee_basis: z.enum(FEE_BASES),
  fee_basis_text: z.object({ same: z.string().max(2000), replaces: z.string().max(2000), adds: z.string().max(2000) }),
  signature_line: z.string().max(1000),
});
const saveSchema = z.object({
  id: Uuid,
  revision: z.number().int().min(1),
  sow_number: z.number().int().min(1).max(999).nullable(),
  details: z.record(z.string().regex(/^[a-z0-9_]{1,60}$/), z.string().max(4000)),
  msa: msaSchema.nullable(),
  sow: sowSchema.nullable(),
});
export type SaveAgreementInput = z.infer<typeof saveSchema>;

const STALE = "Someone else changed this agreement since you opened it. Copy anything you need, then refresh.";

async function load(db: SupabaseClient, id: string): Promise<AgreementRow> {
  if (!Uuid.safeParse(id).success) throw new UserError("Agreement not found.");
  const a = await getAgreement(db, id);
  if (!a) throw new UserError("Agreement not found.");
  return a;
}

/** Write to an editable packet at a known revision; bumps the revision. */
async function writeDraft(
  db: SupabaseClient, a: { id: string; revision: number }, actorId: string, patch: Record<string, unknown>
): Promise<number> {
  const { data, error } = await db
    .from("crm_agreements")
    .update({ ...patch, revision: a.revision + 1, updated_by: actorId })
    .eq("id", a.id)
    .eq("revision", a.revision)
    .in("status", ["draft", "review"])
    .select("revision")
    .maybeSingle();
  if (error) {
    console.error("[agreements] save", error.code ?? "no-code");
    throw new UserError("Couldn't save. Try again.");
  }
  if (!data) throw new UserError(STALE);
  return data.revision as number;
}

export async function startAgreementAction(dealId: string): Promise<ActionResult<{ id: string }>> {
  try {
    const session = await assertStaff();
    if (!Uuid.safeParse(dealId).success) return { ok: false, error: "Deal not found." };
    const id = await startAgreement(createAdminClient(), { dealId, actorId: session.user.id });
    revalidatePath(`${CRM}/deals/${dealId}`);
    revalidatePath(`${CRM}/agreements`);
    return { ok: true, data: { id } };
  } catch (e) {
    return fail(e);
  }
}

const personSchema = z.object({
  name: z.string().trim().min(1).max(120),
  title: z.string().trim().max(120),
  email: z.string().trim().toLowerCase().max(254).email().or(z.literal("")),
});

/**
 * Add someone at the client while writing. No revalidatePath: refreshing the
 * page would restart the builder in the middle of an edit.
 */
export async function addAgreementContactAction(
  agreementId: string, input: { name: string; title: string; email: string }
): Promise<ActionResult<AgreementPerson>> {
  try {
    const session = await assertStaff();
    const parsed = personSchema.safeParse(input);
    if (!parsed.success) return { ok: false, error: "Check the name and email address." };
    const db = createAdminClient();
    const a = await load(db, agreementId);
    const { name, title, email } = parsed.data;
    const [first, ...rest] = name.split(/\s+/);
    const { data, error } = await db
      .from("crm_contacts")
      .insert({
        company_id: a.company_id, first_name: first, last_name: rest.join(" ") || null, title: title || null, email: email || null,
        lifecycle_stage: "opportunity", source: "manual", owner: session.user.id,
      })
      .select("id, first_name, last_name, title, email")
      .single();
    if (error?.code === "23505") return { ok: false, error: "A contact with that email already exists. Link them to this company in Contacts." };
    if (error) throw new UserError("Couldn't add them. Try again.");
    return { ok: true, data: toPerson(data) };
  } catch (e) {
    return fail(e);
  }
}

export async function saveAgreementAction(input: SaveAgreementInput): Promise<ActionResult<{ revision: number }>> {
  try {
    const session = await assertStaff();
    const parsed = saveSchema.safeParse(input);
    if (!parsed.success) return { ok: false, error: "Something in the form is too long or not valid." };
    const db = createAdminClient();
    const p = parsed.data;
    const a = await load(db, p.id);
    if (hasMsa(a.kind) && !p.msa) return { ok: false, error: "The MSA text is missing." };
    if (hasSow(a.kind) && (!p.sow || !p.sow_number)) return { ok: false, error: "The SOW text is missing." };
    // Keep whichever document this packet isn't using, in case staff switch back.
    const revision = await writeDraft(db, { id: a.id, revision: p.revision }, session.user.id, {
      details: p.details,
      sow_number: p.sow_number ?? a.sow_number,
      msa: p.msa ?? a.msa,
      sow: p.sow ?? a.sow,
    });
    return { ok: true, data: { revision } };
  } catch (e) {
    return fail(e);
  }
}

export async function setAgreementKindAction(id: string, revision: number, kind: AgreementKind): Promise<ActionResult> {
  try {
    const session = await assertStaff();
    if (!["msa_sow", "msa", "sow"].includes(kind)) return { ok: false, error: "Pick what to include." };
    const db = createAdminClient();
    const a = await load(db, id);
    await writeDraft(db, { id, revision }, session.user.id, await kindPatch(db, a, kind));
    refresh(a);
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

/** Hand over for review (creates one open task), or take it back to draft. */
export async function setAgreementReviewAction(id: string, revision: number, ready: boolean): Promise<ActionResult<{ revision: number }>> {
  try {
    const session = await assertStaff();
    const db = createAdminClient();
    const a = await load(db, id);
    const next = await writeDraft(db, { id, revision }, session.user.id, { status: ready ? "review" : "draft" });
    if (ready && a.status === "draft") {
      const { data: admins } = await db.from("profiles").select("id").eq("role", "admin");
      const { data: deal } = await db.from("crm_deals").select("title, owner, contact_id").eq("id", a.deal_id).maybeSingle();
      const ids = (admins ?? []).map((r) => r.id as string);
      const assignee = ids.includes(deal?.owner as string) ? (deal?.owner as string) : ids[0] ?? null;
      const title = `${REVIEW_TASK} ${(deal?.title as string | undefined) ?? "deal"}`;
      const { data: open } = await db.from("crm_tasks").select("id").eq("deal_id", a.deal_id).eq("status", "open").eq("title", title).limit(1);
      if (!open?.length) {
        const { error } = await db.from("crm_tasks").insert({
          title, deal_id: a.deal_id, company_id: a.company_id, contact_id: deal?.contact_id ?? null,
          assignee, priority: "high", created_by: session.user.id, due_at: new Date(Date.now() + 86_400_000).toISOString(),
        });
        if (error) console.error("[agreements] review task", error.code ?? "no-code");
      }
      revalidatePath(`${CRM}/tasks`);
    }
    refresh(a);
    return { ok: true, data: { revision: next } };
  } catch (e) {
    return fail(e);
  }
}

// ── Writing help ────────────────────────────────────────────────────────────

export async function aiDraftSowAction(id: string, notes: string): Promise<ActionResult<SowDraft>> {
  try {
    await assertStaff();
    const n = String(notes ?? "").trim();
    if (n.length < 20) return { ok: false, error: "Add a few sentences about the client and what they need." };
    if (n.length > 30_000) return { ok: false, error: "Those notes are too long. Trim them to the parts that matter." };
    const db = createAdminClient();
    const a = await load(db, id);
    if (!isEditable(a.status)) return { ok: false, error: "This agreement can't be edited now." };
    const std = await currentTemplate(db, "sow");
    if (!std) return { ok: false, error: "Add the standard SOW wording first." };
    const res = await draftSowFromNotes({
      notes: n, clientName: a.details.client_legal_name ?? "", contactName: a.details.client_contact ?? "",
      library: std.body.workstreams, standardRhythm: std.body.rhythm,
    });
    return res;
  } catch (e) {
    return fail(e);
  }
}

export async function aiImproveSowAction(
  id: string, input: { section: string; current: string; instruction: string }
): Promise<ActionResult<{ text: string }>> {
  try {
    await assertStaff();
    const db = createAdminClient();
    const a = await load(db, id);
    if (!isEditable(a.status)) return { ok: false, error: "This agreement can't be edited now." };
    const res = await improveSowText({
      section: String(input.section).slice(0, 80), current: String(input.current).slice(0, 12_000),
      instruction: String(input.instruction).slice(0, 1000),
      clientName: a.details.client_legal_name ?? "", contactName: a.details.client_contact ?? "",
    });
    return res.ok ? { ok: true, data: { text: res.data } } : res;
  } catch (e) {
    return fail(e);
  }
}

// ── Send ────────────────────────────────────────────────────────────────────

/** Find or create the client workspace this company signs under. */
async function resolveClient(db: SupabaseClient, a: AgreementRow, choice: string | null): Promise<string> {
  const { data: company, error } = await db.from("crm_companies").select("id, name, client_id").eq("id", a.company_id).maybeSingle();
  if (error || !company) throw new UserError("Company not found.");
  let clientId = (company.client_id as string | null) ?? null;
  if (!clientId) {
    if (choice) {
      const { data: chosen } = await db.from("clients").select("id").eq("id", choice).maybeSingle();
      if (!chosen) throw new UserError("That client workspace wasn't found.");
      clientId = chosen.id as string;
    } else {
      clientId = await provisionClientFromName(db, company.name as string);
    }
    const { data: linked, error: linkErr } = await db
      .from("crm_companies").update({ client_id: clientId }).eq("id", company.id).is("client_id", null).select("id");
    if (linkErr?.code === "23505") throw new UserError("That client workspace is already linked to another company.");
    if (linkErr || !linked?.length) throw new UserError("Couldn't link the client workspace. Refresh and try again.");
  }
  // The consent the signer agrees to names clients.legal_name, so it must match the contract.
  const { error: nameErr } = await db.from("clients").update({
    legal_name: a.details.client_legal_name.trim(),
    ...(a.details.client_entity?.trim() ? { entity_type: a.details.client_entity.trim() } : {}),
    ...(a.details.client_address?.trim() ? { address: a.details.client_address.trim() } : {}),
  }).eq("id", clientId);
  if (nameErr) throw new UserError("Couldn't update the client's legal name.");
  await db.from("crm_companies").update({ legal_name: a.details.client_legal_name.trim() }).eq("id", company.id).is("legal_name", null);
  if (a.details.client_entity?.trim()) {
    await db.from("crm_companies").update({ entity_type: a.details.client_entity.trim() }).eq("id", company.id).is("entity_type", null);
  }
  return clientId;
}

async function resolveSigner(db: SupabaseClient, a: AgreementRow, clientId: string): Promise<string> {
  const name = a.details.signer_name.trim();
  const email = a.details.signer_email.trim().toLowerCase();
  const { data: deal } = await db.from("crm_deals").select("contact:crm_contacts(id, email)").eq("id", a.deal_id).maybeSingle();
  const crm = (deal?.contact as unknown as { id: string; email: string | null } | null) ?? null;
  const crmContactId = crm?.email?.trim().toLowerCase() === email ? crm.id : null;
  const row = { title: a.details.signer_title.trim(), email, ...(crmContactId ? { crm_contact_id: crmContactId } : {}) };
  // Name is the natural key on client_contacts, so match on it.
  const { data: found, error } = await db.from("client_contacts").select("id").eq("client_id", clientId).eq("full_name", name).maybeSingle();
  if (error) throw new UserError("Couldn't read the client's contacts.");
  if (found) {
    const { error: uErr } = await db.from("client_contacts").update(row).eq("id", found.id);
    if (uErr) throw new UserError("Couldn't update the signer's contact.");
    return found.id as string;
  }
  const { count } = await db.from("client_contacts").select("id", { count: "exact", head: true }).eq("client_id", clientId);
  const { data: made, error: iErr } = await db
    .from("client_contacts")
    .insert({ client_id: clientId, full_name: name, ...row, is_primary: (count ?? 0) === 0, is_decision_maker: true })
    .select("id")
    .single();
  if (iErr || !made) throw new UserError("Couldn't add the signer as a client contact.");
  return made.id as string;
}

const REVIEW_TASK = "Review and send agreement:";

/**
 * The admin whose name is printed under GBTN's signature line, the sender when
 * that is them. First and last name decide, so a middle initial doesn't matter.
 */
async function resolveCountersigner(session: SessionContext, a: AgreementRow): Promise<string> {
  const key = (s: string) => {
    const w = s.toLowerCase().replace(/[^\p{L}\s'-]/gu, "").split(/\s+/).filter(Boolean);
    return w.length ? `${w[0]} ${w[w.length - 1]}` : "";
  };
  const printed = a.advisor.signer_name ?? "";
  const matches = (await listStaffSigners("")).filter((s) => key(s.name) !== "" && key(s.name) === key(printed));
  const pick = matches.find((s) => s.userId === session.user.id) ?? matches[0];
  if (!pick) {
    throw new UserError(`This agreement names ${printed || "nobody"} to sign for GBTN, and no admin account has that name. Fix the name in Admin or in Standard wording.`);
  }
  return pick.userId;
}

async function resolveEngagement(db: SupabaseClient, a: AgreementRow, clientId: string): Promise<string | null> {
  if (!hasSow(a.kind)) return null;
  const { data: deal } = await db.from("crm_deals").select("offer_rung").eq("id", a.deal_id).maybeSingle();
  const rung = (deal?.offer_rung as string | null) ?? null;
  const fee = parseMoney(a.details.monthly_fee);
  const start = isIsoDate(a.details.effective_date) ? a.details.effective_date : null;
  const days = termDays(a.details);
  const terms = {
    start_date: start,
    initial_term_end: start && days ? addDays(start, days) : null,
    monthly_fee_cents: fee === null ? null : Math.round(fee * 100),
  };
  const { data: existing, error } = await db
    .from("engagements").select("id, client_id").eq("crm_deal_id", a.deal_id).maybeSingle();
  if (error) throw new UserError("Couldn't read this deal's engagement.");
  if (existing) {
    if (existing.client_id !== clientId) throw new UserError("This deal's engagement belongs to a different client workspace.");
    const { error: uErr } = await db.from("engagements").update(terms).eq("id", existing.id);
    if (uErr) throw new UserError("Couldn't update the engagement.");
    return existing.id as string;
  }
  const base = `SOW No. ${a.sow_number}: ${a.details.sow_title.trim()}`.slice(0, 180);
  for (const name of [base, `${base} (${a.deal_id.slice(0, 4)})`]) {
    const { data, error: iErr } = await db.from("engagements").insert({
      client_id: clientId, crm_deal_id: a.deal_id, name, status: "pending_signature",
      ...(rung ? { offer_rung: rung, engagement_type: rung } : {}), ...terms,
    }).select("id").single();
    if (data) return data.id as string;
    if (iErr?.code !== "23505") break;
  }
  throw new UserError("Couldn't create the engagement.");
}

export type SendAgreementResult = { emailed: boolean; links: { name: string; url: string; emailed: boolean }[]; notes: string[] };

/**
 * Build the final PDF from the saved packet, file it under the client, and
 * send it: client first, GBTN last. The packet is claimed ("sending") before
 * anything is emailed, so a double click cannot send twice.
 */
export async function sendAgreementAction(input: {
  id: string; revision: number; clientId: string | null;
}): Promise<ActionResult<SendAgreementResult>> {
  let db: SupabaseClient | null = null;
  let claimed: AgreementRow | null = null;
  let documentId: string | null = null;
  let storagePath: string | null = null;
  let prior: "draft" | "review" = "draft";
  try {
    const session: SessionContext = await assertAdmin();
    db = createAdminClient();
    if (input.clientId !== null && !Uuid.safeParse(input.clientId).success) return { ok: false, error: "Pick a client workspace." };

    const before = await load(db, input.id);
    if (!isEditable(before.status)) return { ok: false, error: "This agreement has already been sent." };
    if (before.revision !== input.revision) return { ok: false, error: STALE };
    prior = before.status as "draft" | "review";
    const blocks = (await runChecks(db, before)).filter((c) => c.level === "block");
    if (blocks.length) return { ok: false, error: `Fix this first: ${blocks[0].text}` };

    const countersignerId = await resolveCountersigner(session, before);

    // Build and verify the file before touching anything.
    const content = toContent(before);
    const title = packetTitle(content);
    const pdf = await buildPacketPdf(renderDocs(content), { title, draft: false });
    const inspected = await inspectSourcePdf(pdf.bytes);
    if (!inspected.ok) return { ok: false, error: inspected.error };

    const { data: claim, error: claimErr } = await db.from("crm_agreements")
      .update({ status: "sending", sent_by: session.user.id })
      .eq("id", before.id).eq("revision", before.revision).in("status", ["draft", "review"])
      .select("id");
    if (claimErr || !claim?.length) return { ok: false, error: STALE };
    claimed = before;

    const clientId = await resolveClient(db, before, input.clientId);
    const contactId = await resolveSigner(db, before, clientId);
    const engagementId = await resolveEngagement(db, before, clientId);

    const docType = hasMsa(before.kind) ? "msa" : "sow";
    const fileName = `${title}.pdf`;
    storagePath = `${clientId}/agreements/${before.id}/${randomUUID()}.pdf`;
    const { error: upErr } = await db.storage.from(BUCKET)
      .upload(storagePath, pdf.bytes, { contentType: "application/pdf", upsert: false });
    if (upErr) { storagePath = null; throw new UserError("Couldn't store the PDF. Nothing was sent."); }
    const { data: doc, error: docErr } = await db.from("documents").insert({
      client_id: clientId, uploaded_by: session.user.id, storage_path: storagePath, file_name: fileName,
      byte_size: pdf.bytes.byteLength, content_type: "application/pdf", category: "Contracts",
      title, doc_type: docType, status: "draft", effective_date: before.details.effective_date, engagement_id: engagementId,
    }).select("id").single();
    if (docErr || !doc) throw new UserError("Couldn't file the PDF. Nothing was sent.");
    documentId = doc.id as string;
    // Recorded before the send, so an interrupted send can always be traced.
    const { error: linkErr } = await db.from("crm_agreements")
      .update({ client_id: clientId, engagement_id: engagementId, document_id: documentId }).eq("id", before.id);
    if (linkErr) throw new UserError("Couldn't record the PDF. Nothing was sent.");

    const sent = await createEnvelope(session, {
      clientId, documentId, documentType: docType, engagementId, routing: "sequential",
      recipients: [
        { key: "r1", kind: "client_contact", order: 1, contactId },
        { key: "r2", kind: "staff", order: 2, staffUserId: countersignerId },
      ],
      fields: pdf.fields,
      sourceSha256: createHash("sha256").update(pdf.bytes).digest("hex"),
      pages: inspected.pages,
      supersedeSiblings: false,
      replaceOpen: false,
    });
    const notes = await finishSend(db, before, sent.envelopeId, session.user.id);
    refresh(before);
    const links = sent.links.flatMap((l) => (l.url ? [{ name: l.name, url: l.url, emailed: l.emailed }] : []));
    return { ok: true, data: { emailed: links.every((l) => l.emailed), links, notes } };
  } catch (e) {
    if (db && claimed) {
      const recovered = await recoverSend(db, claimed, prior, documentId, storagePath);
      refresh(claimed);
      if (recovered === "sent") {
        return { ok: true, data: { emailed: false, links: [], notes: ["It was sent, but the confirmation was interrupted. Check the signing status below."] } };
      }
      if (recovered === "unknown") {
        return { ok: false, error: "We couldn't confirm whether it was sent. Refresh and use Check status before trying again." };
      }
    }
    return fail(e);
  }
}

/** Bookkeeping once the envelope exists. Problems are reported, never undone. */
async function finishSend(db: SupabaseClient, a: AgreementRow, envelopeId: string, actorId: string): Promise<string[]> {
  const notes: string[] = [];
  const { error } = await db.from("crm_agreements")
    .update({ status: "sent", envelope_id: envelopeId, sent_at: new Date().toISOString(), sent_by: actorId }).eq("id", a.id);
  if (error) notes.push("Sent, but the agreement's status didn't update. Refresh and use Check status.");
  try {
    const fee = parseMoney(a.details.monthly_fee);
    const { error: dErr } = await db.from("crm_deals").update({
      ...(fee === null ? {} : { value: fee, value_type: "monthly" }),
      start_date: isIsoDate(a.details.effective_date) ? a.details.effective_date : null,
      term_days: termDays(a.details),
    }).eq("id", a.deal_id);
    if (dErr) throw dErr;
    const { data: stage } = await db.from("crm_stages").select("id").eq("is_signature", true).maybeSingle();
    if (stage?.id) {
      const moved = await moveDealStageCore(db, { dealId: a.deal_id, stageId: stage.id as string, actorId });
      if (!moved.ok) throw new Error(moved.error);
    }
    await db.from("crm_tasks").update({ status: "done", completed_at: new Date().toISOString() })
      .eq("deal_id", a.deal_id).eq("status", "open").like("title", `${REVIEW_TASK}%`);
    await db.from("crm_activities").insert({
      company_id: a.company_id, deal_id: a.deal_id, type: "system", created_by: actorId,
      subject: `${packetTitle(toContent(a))} sent to ${a.details.signer_name} for signature`, meta: { agreement_id: a.id },
    });
  } catch (e) {
    console.error("[agreements] after send", e instanceof Error ? e.name : "error");
    notes.push("Sent, but the deal card didn't update. Move it to Out for signature by hand.");
  }
  return notes;
}

/** The truth is whether an envelope exists for this document. */
async function recoverSend(
  db: SupabaseClient, a: AgreementRow, prior: "draft" | "review", documentId: string | null, storagePath: string | null
): Promise<"sent" | "reverted" | "unknown"> {
  if (documentId) {
    const { data, error } = await db.from("signature_envelope").select("id, created_by").eq("document_id", documentId).limit(1).maybeSingle();
    if (error) return "unknown";
    if (data) {
      await finishSend(db, a, data.id as string, data.created_by as string);
      return "sent";
    }
  }
  const { error } = await db.from("crm_agreements").update({ status: prior, document_id: null }).eq("id", a.id).eq("status", "sending");
  if (error) return "unknown";
  if (documentId) await db.from("documents").delete().eq("id", documentId);
  if (storagePath) await db.storage.from(BUCKET).remove([storagePath]);
  return "reverted";
}

/** Catch the packet up with its envelope: finish a stuck send, or the updates after signing. */
export async function syncAgreementAction(id: string): Promise<ActionResult<{ message: string }>> {
  try {
    await assertAdmin();
    const db = createAdminClient();
    const a = await load(db, id);
    let envelopeId = a.envelope_id;
    if (a.status === "sending") {
      // A live send finishes in seconds; don't step on one.
      if (Date.now() - Date.parse(a.updated_at) < 6 * 60_000) return { ok: false, error: "Still sending. Try again in a few minutes." };
      const outcome = await recoverSend(db, a, "draft", a.document_id, null);
      if (outcome === "unknown") return { ok: false, error: "Couldn't check. Try again." };
      refresh(a);
      if (outcome === "reverted") return { ok: true, data: { message: "It was never sent. It's back to draft." } };
      envelopeId = (await load(db, id)).envelope_id;
    }
    const applied = envelopeId ? await applyCompletedEnvelope(db, envelopeId) : false;
    refresh(a);
    return { ok: true, data: { message: applied ? "Everything is up to date. The deal is Won." : "Status refreshed." } };
  } catch (e) {
    return fail(e);
  }
}

/** Reopen a packet whose envelope was declined, voided or expired. */
export async function reviseAgreementAction(id: string): Promise<ActionResult> {
  try {
    const session = await assertAdmin();
    const db = createAdminClient();
    const a = await load(db, id);
    if (a.status !== "sent") return { ok: false, error: "This agreement isn't out for signature." };
    const env = await getEnvelopeView(db, a.envelope_id);
    if (!env) return { ok: false, error: "The signing record wasn't found." };
    if (!["declined", "voided", "expired"].includes(env.status)) {
      return { ok: false, error: env.status === "completed" ? "Both sides have signed this." : "Void it first, so the old link stops working." };
    }
    const { data, error } = await db.from("crm_agreements")
      .update({ status: "draft", envelope_id: null, document_id: null, sent_at: null, revision: a.revision + 1, updated_by: session.user.id })
      .eq("id", a.id).eq("status", "sent").eq("envelope_id", env.id).select("id");
    if (error || !data?.length) return { ok: false, error: STALE };
    // The unsigned copy stays as a record but leaves the client's Documents list.
    if (a.document_id) {
      const { error: hideErr } = await db.from("documents").update({ visible_to_client: false }).eq("id", a.document_id).is("signed_at", null);
      if (hideErr) console.error("[agreements] hide old copy", hideErr.code ?? "no-code");
    }
    await db.from("crm_activities").insert({
      company_id: a.company_id, deal_id: a.deal_id, type: "system", created_by: session.user.id,
      subject: `Agreement reopened after it was ${env.status}`, meta: { agreement_id: a.id, envelope_id: env.id },
    });
    refresh(a);
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

// ── Standard wording ────────────────────────────────────────────────────────

const templateSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("msa"), version: z.number().int().min(0), body: msaSchema.extend({ advisor: advisorSchema }), note: z.string().max(300) }),
  z.object({ kind: z.literal("sow"), version: z.number().int().min(0), body: sowSchema, note: z.string().max(300) }),
]);

/** Saves a NEW version. Packets already started keep the wording they started with. */
export async function saveTemplateAction(input: z.infer<typeof templateSchema>): Promise<ActionResult<{ version: number }>> {
  try {
    const session = await assertAdmin();
    const parsed = templateSchema.safeParse(input);
    if (!parsed.success) return { ok: false, error: "Something in the wording is too long or not valid." };
    const { kind, version, body, note } = parsed.data;
    const db = createAdminClient();
    const current = await currentTemplate(db, kind);
    if ((current?.version ?? 0) !== version) return { ok: false, error: "Someone else saved a newer version. Refresh first." };
    const { error } = await db.from("crm_agreement_templates")
      .insert({ kind, version: version + 1, body, note: note.trim() || null, created_by: session.user.id });
    if (error?.code === "23505") return { ok: false, error: "Someone else saved a newer version. Refresh first." };
    if (error) return { ok: false, error: "Couldn't save the wording." };
    revalidatePath(`${CRM}/agreements/wording`);
    return { ok: true, data: { version: version + 1 } };
  } catch (e) {
    return fail(e);
  }
}
