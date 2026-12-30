import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { buildPillars } from "@/lib/financials/pillars";
import { loadFinancialItems } from "@/lib/financials/source";
import { listOperating, PROVIDER_NAME } from "@/lib/operating/service";
import { phoenixMonth } from "@/lib/operating/snapshots";
import { createAdminClient } from "@/lib/supabase/admin";
import { monthsCovered, n0, parseInputs, usd, type GutCheckInputs } from "./model";

// One client's Gut Check report (migration 0056). NOT a gate: everything here
// uses the service role. Callers pass requireCapability financials to read what
// was published, and requireAdmin or assertAdmin for the draft and every write.

const TABLE = "gut_check_reports";
const MISSING = new Set(["PGRST205", "42P01"]);
export const NOT_READY = "The database isn't ready for this yet: migration 0056 has to be run first.";

export type Published = { inputs: GutCheckInputs; publishedAt: string };

function read(raw: unknown): GutCheckInputs | null {
  if (raw == null) return null;
  const p = parseInputs(raw);
  if (!p.ok) throw new Error(`Couldn't read the saved Gut Check: ${p.error}`);
  return p.inputs;
}

/** What the client sees, or null when nothing is published. */
export async function getPublished(clientId: string): Promise<Published | null> {
  const { data, error } = await createAdminClient().from(TABLE).select("published, published_at").eq("client_id", clientId).maybeSingle();
  if (error) {
    if (MISSING.has(error.code)) return null;
    throw new Error(`${TABLE}: ${error.message}`);
  }
  const inputs = read(data?.published);
  return inputs && data?.published_at ? { inputs, publishedAt: data.published_at } : null;
}

/** GBTN's working copy. GBTN admins only. */
export async function getDraft(clientId: string): Promise<{ ready: boolean; inputs: GutCheckInputs | null }> {
  const { data, error } = await createAdminClient().from(TABLE).select("draft").eq("client_id", clientId).maybeSingle();
  if (error) {
    if (MISSING.has(error.code)) return { ready: false, inputs: null };
    throw new Error(`${TABLE}: ${error.message}`);
  }
  return { ready: true, inputs: read(data?.draft) };
}

export async function saveReport(clientId: string, inputs: GutCheckInputs, userId: string, publish: boolean): Promise<void> {
  const now = new Date().toISOString();
  const { error } = await createAdminClient().from(TABLE).upsert(
    { client_id: clientId, draft: inputs, updated_at: now, updated_by: userId, ...(publish ? { published: inputs, published_at: now, published_by: userId } : {}) },
    { onConflict: "client_id" }
  );
  if (error) throw new Error(MISSING.has(error.code) ? NOT_READY : "The Gut Check could not be saved.");
}

/** Take it down. The draft stays. */
export async function unpublishReport(clientId: string): Promise<void> {
  const { error } = await createAdminClient().from(TABLE).update({ published: null, published_at: null, published_by: null }).eq("client_id", clientId);
  if (error) throw new Error(MISSING.has(error.code) ? NOT_READY : "The Gut Check could not be taken down.");
}

export type Suggestion = {
  to: string;
  values: Partial<Pick<GutCheckInputs, "leads" | "booked" | "jobs" | "marketing" | "sales" | "directCost">>;
  closeRate: number | null;
  /** Where each number came from, for the person checking them. */
  notes: string[];
};

/**
 * A head start from what the client has connected. A starting point only: a
 * person checks every number before it's published. Anything that doesn't cover
 * the whole twelve months is left blank rather than guessed.
 */
export async function suggestInputs(supabase: SupabaseClient, clientId: string): Promise<Suggestion> {
  const thisMonth = phoenixMonth(Date.now());
  const lastFull = monthsCovered(thisMonth)[10];
  const out: Suggestion = { to: lastFull, values: {}, closeRate: null, notes: [] };
  const failed = (what: string) => (e: unknown) => {
    console.error(`[gut-check-report] ${what}:`, e instanceof Error ? e.message : "failed");
    out.notes.push(`${what} didn't load, so type those in.`);
    return null;
  };

  const src = await loadFinancialItems(supabase, clientId).catch(failed("The books"));
  // A month still running always looks slow, so only full ones count.
  const books = src?.source === "quickbooks" ? buildPillars(src.items.filter((i) => (i.periodEnd ?? "").slice(0, 7) < thisMonth)) : null;
  if (books && books.months.length) {
    const to = books.months[books.months.length - 1].end.slice(0, 7);
    const want = monthsCovered(to);
    const have = books.months.slice(-12).map((m) => m.end.slice(0, 7));
    if (have.length === 12 && have.every((m, i) => m === want[i])) {
      out.to = to;
      out.values.sales = Math.round(books.revenue);
      out.values.marketing = Math.round(books.cost.attract);
      if (books.grossMargin != null) out.values.directCost = Math.round(books.revenue * (1 - books.grossMargin / 100));
      out.notes.push(`Sales (${usd(books.revenue)}), marketing and cost of doing the work come from QuickBooks.`);
    } else out.notes.push("QuickBooks doesn't have twelve full months in a row yet, so type the dollar numbers in.");
  }

  const window = new Set(monthsCovered(out.to));
  const systems = (await listOperating(clientId).catch(failed("Connected systems"))) ?? [];
  for (const s of systems) {
    if (!s.read || s.read.kind === "hours") continue;
    const name = PROVIDER_NAME[s.provider];
    if (s.read.kind === "leads") {
      const months = s.read.months.filter((m) => window.has(m.ym));
      const leads = months.reduce((t, m) => t + m.leads, 0);
      if (months.length < 12 || !leads) continue;
      out.values.leads = leads;
      out.notes.push(`Leads (${n0(leads)}) are new opportunities in the ${name}.`);
    } else {
      const months = s.read.months.filter((m) => window.has(m.ym));
      const quotes = months.reduce((t, m) => t + m.quotes, 0);
      const won = months.reduce((t, m) => t + m.won, 0);
      if (months.length < 12 || !quotes || !won) continue;
      out.values.booked = quotes;
      out.values.jobs = won;
      out.notes.push(`Booked (${n0(quotes)}) is quotes written in ${name}, the closest thing it has. Jobs sold (${n0(won)}) is quotes won so far.`);
    }
  }

  // What they told us on the Gut Check form, when this client came in that way.
  const { data } = await createAdminClient()
    .from("gut_check_intakes")
    .select("submission:gut_check_submissions(convert_close_rate_pct)")
    .eq("client_id", clientId)
    .maybeSingle();
  const said = (data as unknown as { submission: { convert_close_rate_pct: number | string | null } | null } | null)?.submission?.convert_close_rate_pct;
  if (said != null) {
    out.closeRate = Number(said);
    out.notes.push(`Close rate (${Number(said)}%) is what they put on the Gut Check form.`);
  }
  return out;
}
