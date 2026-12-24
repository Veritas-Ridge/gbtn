import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { QboClient, type QboConnectionRow, type QboRecord } from "@/lib/vantage/qbo/client";
import { qboConfig } from "@/lib/vantage/qbo/config";
import { seal, unseal } from "@/lib/vantage/qbo/crypto";
import { revokeToken, type Tokens } from "@/lib/vantage/qbo/oauth";
import { nameKey, type BillingDoc, type HoursRow } from "./model";

// GBTN's own QuickBooks company, kept apart from every client's connection.
// Read only, like all of gbtn's QuickBooks work. Billing and cost are for
// admins; every caller gates with requireAdmin/assertAdmin before calling in.

type DB = SupabaseClient;
const TABLE = "firm_qbo_connection" as const;

export type FirmConnection = {
  companyName: string | null; environment: string; connected: boolean; lastSyncedAt: string | null; lastError: string | null;
};

export async function getFirmConnection(db: DB): Promise<FirmConnection | null> {
  const { data, error } = await db
    .from(TABLE).select("company_name, environment, refresh_token, disconnected_at, last_synced_at, last_error").maybeSingle();
  if (error) throw new Error("Couldn't read the QuickBooks connection.");
  if (!data) return null;
  return {
    companyName: data.company_name, environment: data.environment, connected: Boolean(data.refresh_token) && !data.disconnected_at,
    lastSyncedAt: data.last_synced_at, lastError: data.last_error,
  };
}

export async function saveFirmConnection(db: DB, input: { realmId: string; tokens: Tokens; userId: string }): Promise<void> {
  // A client's books must never be read as GBTN's own.
  const { data: client, error: cErr } = await db.from("vantage_qbo_connections").select("id").eq("realm_id", input.realmId).limit(1);
  if (cErr) throw new Error("Couldn't check that QuickBooks company.");
  if (client?.length) throw new Error("That's a client's QuickBooks. Sign in again and pick GBTN's own company.");
  const { data: old, error: oErr } = await db.from(TABLE).select("realm_id, refresh_token, disconnected_at").maybeSingle();
  if (oErr) throw new Error("Couldn't read the QuickBooks connection.");
  if (old && old.realm_id !== input.realmId) {
    if (old.refresh_token && !old.disconnected_at) throw new Error("A different QuickBooks company is already connected. Disconnect it first.");
    // Customer ids belong to one company, so the old copy can't be carried over.
    const { error } = await db.from("crm_qbo_customers").delete().neq("customer_id", "");
    if (error) throw new Error("Couldn't clear the previous company's invoices.");
  }
  const now = new Date().toISOString();
  const { data: row, error } = await db.from(TABLE).upsert({
    singleton: true, realm_id: input.realmId, environment: qboConfig().environment,
    access_token: seal(input.tokens.accessToken), refresh_token: seal(input.tokens.refreshToken),
    access_expires_at: input.tokens.accessExpiresAt.toISOString(), refresh_expires_at: input.tokens.refreshExpiresAt.toISOString(),
    connected_by: input.userId, connected_at: now, disconnected_at: null, last_error: null, updated_at: now,
  }, { onConflict: "singleton" }).select("id, realm_id, access_token, refresh_token, access_expires_at").single<QboConnectionRow>();
  if (error || !row) throw new Error("Couldn't save the QuickBooks connection.");
  const name = await new QboClient(row, TABLE).companyName().catch(() => null);
  if (name) await db.from(TABLE).update({ company_name: name }).eq("id", row.id);
}

export async function disconnectFirm(db: DB): Promise<void> {
  const { data } = await db.from(TABLE).select("id, refresh_token").maybeSingle();
  if (!data) return;
  if (data.refresh_token) {
    try { await revokeToken(unseal(data.refresh_token)); } catch { /* best effort */ }
  }
  const { error } = await db.from(TABLE).update({
    access_token: null, refresh_token: null, access_expires_at: null, disconnected_at: new Date().toISOString(),
  }).eq("id", data.id);
  if (error) throw new Error("Couldn't disconnect QuickBooks.");
}

type Ref = { value?: string; name?: string };
const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const day = (v: unknown) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : null);

/** One QuickBooks document as a signed row, or null if it can't be placed. Voided documents carry zeros and are dropped. */
export function billingRow(kind: BillingDoc["kind"], r: QboRecord): (BillingDoc & { customer_name: string }) | null {
  const customer = r.CustomerRef as Ref | undefined;
  const date = day(r.TxnDate);
  const total = num(r.TotalAmt);
  if (!customer?.value || !date || total === 0) return null;
  const sign = kind === "credit_memo" || kind === "refund" ? -1 : 1;
  // Receipts and refunds settle on the spot; only invoices and credits stay open.
  const open = kind === "invoice" ? num(r.Balance) : kind === "credit_memo" ? num(r.RemainingCredit ?? r.Balance) : 0;
  return {
    doc_key: `${kind}:${r.Id}`, kind, customer_id: customer.value, customer_name: customer.name ?? "Customer",
    doc_number: typeof r.DocNumber === "string" ? r.DocNumber : null, txn_date: date, due_date: kind === "invoice" ? day(r.DueDate) : null,
    total: sign * total, balance: open === 0 ? 0 : sign * open,
  };
}

const KINDS: [BillingDoc["kind"], string][] = [
  ["invoice", "Invoice"], ["sales_receipt", "SalesReceipt"], ["credit_memo", "CreditMemo"], ["refund", "RefundReceipt"],
];

/** Replace our copy of GBTN's invoices. Nothing is removed unless every read succeeded. */
export async function syncFirmBilling(db: DB): Promise<{ connected: boolean; documents: number; linked: number }> {
  const { data: conn, error } = await db
    .from(TABLE).select("id, realm_id, access_token, refresh_token, access_expires_at").is("disconnected_at", null).maybeSingle<QboConnectionRow>();
  if (error) throw new Error("Couldn't read the QuickBooks connection.");
  if (!conn?.refresh_token) return { connected: false, documents: 0, linked: 0 };
  const started = new Date().toISOString();
  try {
    const qbo = new QboClient(conn, TABLE);
    // One at a time: the first call may rotate the token, and parallel calls would race it.
    const docs: (BillingDoc & { customer_name: string })[] = [];
    for (const [kind, entity] of KINDS) {
      for (const r of await qbo.all(entity)) {
        const row = billingRow(kind, r);
        if (row) docs.push(row);
      }
    }
    const customers = [...new Map(docs.map((d) => [d.customer_id, d.customer_name])).entries()]
      .map(([customer_id, name]) => ({ customer_id, name, synced_at: started }));
    for (let i = 0; i < customers.length; i += 500) {
      const { error: e } = await db.from("crm_qbo_customers").upsert(customers.slice(i, i + 500), { onConflict: "customer_id" });
      if (e) throw new Error("Couldn't save QuickBooks customers.");
    }
    const rows = docs.map(({ customer_name: _name, ...d }) => ({ ...d, synced_at: started }));
    for (let i = 0; i < rows.length; i += 500) {
      const { error: e } = await db.from("crm_billing").upsert(rows.slice(i, i + 500), { onConflict: "doc_key" });
      if (e) throw new Error("Couldn't save invoices.");
    }
    const { error: gone } = await db.from("crm_billing").delete().lt("synced_at", started);
    if (gone) throw new Error("Couldn't clear old invoices.");
    const linked = await linkByName(db);
    await db.from(TABLE).update({ last_synced_at: started, last_error: null }).eq("id", conn.id);
    return { connected: true, documents: rows.length, linked };
  } catch (e) {
    const message = e instanceof Error ? e.message : "QuickBooks sync failed.";
    await db.from(TABLE).update({ last_error: message.slice(0, 300) }).eq("id", conn.id);
    throw e;
  }
}

/** Link a customer to a company only when exactly one company has that name. The rest wait for a person. */
async function linkByName(db: DB): Promise<number> {
  const [{ data: open }, { data: companies }] = await Promise.all([
    db.from("crm_qbo_customers").select("customer_id, name").is("company_id", null).eq("ignored", false),
    db.from("crm_companies").select("id, name, legal_name").is("archived_at", null),
  ]);
  const byName = new Map<string, Set<string>>();
  for (const c of companies ?? []) {
    for (const k of new Set([nameKey(c.name as string), nameKey(c.legal_name as string | null)])) {
      if (k) byName.set(k, (byName.get(k) ?? new Set()).add(c.id as string));
    }
  }
  let linked = 0;
  for (const c of open ?? []) {
    const hit = byName.get(nameKey(c.name as string));
    if (hit?.size !== 1) continue;
    const { error } = await db.from("crm_qbo_customers").update({ company_id: [...hit][0] }).eq("customer_id", c.customer_id).is("company_id", null);
    if (!error) linked++;
  }
  return linked;
}

// ── Reads for the Profit page and company page ──────────────────────────────

export type QboCustomer = { customer_id: string; name: string; company_id: string | null; ignored: boolean };

async function all<T>(what: string, page: (from: number, to: number) => PromiseLike<{ data: unknown; error: unknown }>): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await page(from, from + 999);
    if (error) throw new Error(`Couldn't load ${what}.`);
    out.push(...((data ?? []) as T[]));
    if (((data ?? []) as T[]).length < 1000) return out;
  }
}

const DOC_COLS = "doc_key, kind, customer_id, doc_number, txn_date, due_date, total, balance";
const asDoc = (d: BillingDoc): BillingDoc => ({ ...d, total: Number(d.total), balance: Number(d.balance) });

export async function listQboCustomers(db: DB): Promise<QboCustomer[]> {
  return all<QboCustomer>("QuickBooks customers", (a, b) =>
    db.from("crm_qbo_customers").select("customer_id, name, company_id, ignored").order("name").order("customer_id").range(a, b));
}

/** Everything dated on or after `since`, plus anything still open. */
export async function listBilling(db: DB, since: string): Promise<BillingDoc[]> {
  return (await all<BillingDoc>("invoices", (a, b) =>
    db.from("crm_billing").select(DOC_COLS).or(`txn_date.gte.${since},balance.neq.0`).order("doc_key").range(a, b))).map(asDoc);
}

export async function companyBilling(db: DB, companyId: string): Promise<BillingDoc[]> {
  const { data: customers, error } = await db.from("crm_qbo_customers").select("customer_id").eq("company_id", companyId);
  if (error) throw new Error("Couldn't load invoices.");
  const ids = (customers ?? []).map((c) => c.customer_id as string);
  if (!ids.length) return [];
  const { data, error: dErr } = await db.from("crm_billing").select(DOC_COLS).in("customer_id", ids).order("txn_date", { ascending: false }).limit(200);
  if (dErr) throw new Error("Couldn't load invoices.");
  return ((data ?? []) as BillingDoc[]).map(asDoc);
}

export async function listHours(db: DB, opts: { from: string; to: string; userId?: string }): Promise<HoursRow[]> {
  return (await all<HoursRow>("hours", (a, b) => {
    let q = db.from("crm_monthly_hours").select("user_id, company_id, month, hours").gte("month", opts.from).lte("month", opts.to);
    if (opts.userId) q = q.eq("user_id", opts.userId);
    return q.order("month").order("company_id").order("user_id").range(a, b);
  })).map((h) => ({ ...h, hours: Number(h.hours) }));
}

export type StaffPerson = { id: string; name: string; hourlyCost: number | null };

export async function listStaffCosts(db: DB): Promise<StaffPerson[]> {
  const [{ data: people, error }, { data: costs, error: cErr }] = await Promise.all([
    db.from("profiles").select("id, full_name, role").in("role", ["admin", "employee"]).order("full_name"),
    db.from("crm_staff_cost").select("user_id, hourly_cost"),
  ]);
  if (error || cErr) throw new Error("Couldn't load the team.");
  const by = new Map((costs ?? []).map((c) => [c.user_id as string, Number(c.hourly_cost)]));
  return (people ?? []).map((p) => ({ id: p.id as string, name: (p.full_name as string | null)?.trim() || "No name", hourlyCost: by.get(p.id as string) ?? null }));
}
