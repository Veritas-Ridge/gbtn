import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { arizonaToday } from "@/lib/engagements/portal-model";
import { getConnectionSummary, getReadoutInputs, qboClientFor } from "@/lib/vantage/service";
import { computeReadout } from "@/lib/vantage/analysis";
import { pullCash } from "./pull";
import { suggestPlan } from "./suggest";
import {
  buildForecast,
  CADENCES,
  DEFAULT_SETTINGS,
  isIsoDate,
  mondayOf,
  toDay,
  toIso,
  weeklyCheck,
  type CashPull,
  type CheckRow,
  type Forecast,
  type ForecastSettings,
  type PlanItem,
} from "./model";

/**
 * Cash forecast data layer. Uses the service role and does NOT check access:
 * every caller gates first (assertAdmin, or requireCapability "financials" for
 * the published view). QuickBooks is only ever read.
 */

export type Published = { forecast: Forecast; note: string | null };
export type ForecastState = {
  /** False until migration 0046 is applied. */
  ready: boolean;
  pull: CashPull | null;
  pulledAt: string | null;
  settings: ForecastSettings;
  items: PlanItem[];
  published: Published | null;
  publishedAt: string | null;
};

const MISSING_TABLE = new Set(["42P01", "PGRST205"]);
const EMPTY: ForecastState = { ready: true, pull: null, pulledAt: null, settings: DEFAULT_SETTINGS, items: [], published: null, publishedAt: null };

export async function getForecastState(clientId: string): Promise<ForecastState> {
  const [{ data, error }, conn] = await Promise.all([
    createAdminClient()
      .from("cash_forecasts")
      .select("realm_id, pull, pulled_at, settings, items, published, published_at")
      .eq("client_id", clientId)
      .maybeSingle(),
    getConnectionSummary(clientId),
  ]);
  if (error) {
    if (MISSING_TABLE.has(error.code)) return { ...EMPTY, ready: false };
    throw new Error(error.message);
  }
  if (!data) return EMPTY;
  // A pull from a QuickBooks company this client has since moved off is not theirs to plan on.
  const current = Boolean(data.pull) && (!conn || conn.realmId === data.realm_id);
  return {
    ready: true,
    pull: current ? (data.pull as CashPull) : null,
    pulledAt: current ? data.pulled_at : null,
    settings: { ...DEFAULT_SETTINGS, ...(data.settings as Partial<ForecastSettings>) },
    items: data.items as PlanItem[],
    published: (data.published as Published) ?? null,
    publishedAt: data.published_at,
  };
}

/** Only what a client may see: the published snapshot. */
export async function getPublishedForecast(clientId: string): Promise<{ published: Published; publishedAt: string } | null> {
  const { data, error } = await createAdminClient().from("cash_forecasts").select("published, published_at").eq("client_id", clientId).maybeSingle();
  if (error) {
    if (MISSING_TABLE.has(error.code)) return null;
    throw new Error(error.message);
  }
  return data?.published ? { published: data.published as Published, publishedAt: data.published_at as string } : null;
}

export async function getWeeklyCheck(clientId: string): Promise<CheckRow[]> {
  const { data, error } = await createAdminClient()
    .from("cash_forecast_weeks")
    .select("week_start, taken_on, opening, ending")
    .eq("client_id", clientId)
    .order("week_start", { ascending: false })
    .limit(9);
  if (error) {
    if (MISSING_TABLE.has(error.code)) return [];
    throw new Error(error.message);
  }
  return weeklyCheck(
    (data ?? []).map((r) => ({
      weekStart: String(r.week_start),
      takenOn: String(r.taken_on),
      opening: Number(r.opening),
      ending: (r.ending as number[]).map(Number),
    }))
  );
}

async function save(clientId: string, patch: Record<string, unknown>): Promise<void> {
  const { error } = await createAdminClient()
    .from("cash_forecasts")
    .upsert({ client_id: clientId, ...patch, updated_at: new Date().toISOString() }, { onConflict: "client_id" });
  if (error) throw new Error(MISSING_TABLE.has(error.code) ? "The cash forecast isn't set up yet: apply migration 0046 first." : error.message);
}

/** Read QuickBooks again. Once a forecast is published, also records this week's for the weekly check. */
export async function refreshCash(clientId: string): Promise<CashPull> {
  const conn = await getConnectionSummary(clientId);
  if (!conn?.connected) throw new Error("This client isn't connected to QuickBooks. Connect it in Vantage first.");
  const pull = await pullCash(await qboClientFor(clientId), arizonaToday());
  const state = await getForecastState(clientId);
  // Account and invoice ids mean nothing in another QuickBooks company, so on
  // the first read of one, the choices made against those ids start over.
  const settings = state.pull ? state.settings : { ...state.settings, accounts: {}, dates: {} };
  await save(clientId, { realm_id: conn.realmId, pull, pulled_at: new Date().toISOString(), ...(state.pull ? {} : { settings }) });
  if (state.published && state.items.length) await recordWeek(clientId, buildForecast(pull, settings, state.items));
  return pull;
}

/** The first forecast of a week is the one that gets checked; later ones that week don't replace it. */
async function recordWeek(clientId: string, f: Forecast): Promise<void> {
  const { error } = await createAdminClient()
    .from("cash_forecast_weeks")
    .upsert(
      { client_id: clientId, week_start: toIso(mondayOf(toDay(f.asOf))), taken_on: f.asOf, opening: f.opening, ending: f.weeks.map((w) => w.ending) },
      { onConflict: "client_id,week_start", ignoreDuplicates: true }
    );
  if (error) throw new Error(error.message);
}

/** Replace the plan with one drawn from the client's mapped history. */
export async function startPlan(clientId: string): Promise<{ items: number; months: number }> {
  const state = await getForecastState(clientId);
  if (!state.pull) throw new Error("Refresh from QuickBooks first.");
  const inputs = await getReadoutInputs(clientId);
  if (!inputs) throw new Error("Pull this client's history in Vantage first, or add plan lines by hand.");
  const position = computeReadout(inputs.history, inputs.mappings, inputs.names).cash;
  const s = suggestPlan(state.pull, inputs.history, inputs.mappings, position);
  if (s.items.length === 0) throw new Error("No approved account mappings with activity yet. Approve them in Vantage, or add plan lines by hand.");
  await save(clientId, { items: s.items, settings: { ...state.settings, minCash: state.settings.minCash ?? s.minCash } });
  return { items: s.items.length, months: s.months.length };
}

export async function savePlan(clientId: string, items: unknown, settings: unknown): Promise<void> {
  await save(clientId, { items: parseItems(items), settings: parseSettings(settings) });
}

export async function publishForecast(clientId: string, note: string, userId: string): Promise<void> {
  const state = await getForecastState(clientId);
  if (!state.pull) throw new Error("Refresh from QuickBooks first.");
  if (state.items.length === 0) throw new Error("Add the plan first. Without payroll and new sales the forecast would mislead.");
  const forecast = buildForecast(state.pull, state.settings, state.items);
  // The checks list is for GBTN, so it isn't stored with what the client reads.
  const published: Published = { forecast: { ...forecast, notes: [] }, note: note.trim().slice(0, 4000) || null };
  await save(clientId, { published, published_at: new Date().toISOString(), published_by: userId });
  await recordWeek(clientId, forecast);
}

export async function unpublishForecast(clientId: string): Promise<void> {
  await save(clientId, { published: null, published_at: null, published_by: null });
}

/** Clients with a forecast in use, for the nightly refresh. Empty before migration 0046. */
export async function clientsWithForecast(): Promise<Set<string>> {
  const { data, error } = await createAdminClient().from("cash_forecasts").select("client_id").not("pull", "is", null);
  if (error) {
    if (MISSING_TABLE.has(error.code)) return new Set();
    throw new Error(error.message);
  }
  return new Set((data ?? []).map((r) => r.client_id as string));
}

// ── Checking what the browser sent ──────────────────────────────────────────

const MAX_AMOUNT = 1e9;
const record = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

function parseItems(v: unknown): PlanItem[] {
  if (!Array.isArray(v) || v.length > 100) throw new Error("The plan couldn't be read. Reload the page and try again.");
  return v.map((raw, i) => {
    const r = record(raw);
    const label = String(r.label ?? "").trim().slice(0, 80);
    const name = label || `Line ${i + 1}`;
    const amount = Number(r.amount);
    const coveredWeeks = Number(r.coveredWeeks ?? 0);
    const cadence = CADENCES.find((c) => c === r.cadence);
    if (!label) throw new Error(`${name} needs a name.`);
    if (!Number.isFinite(amount) || amount < 0 || amount > MAX_AMOUNT) throw new Error(`${name} needs a positive amount.`);
    if (!cadence || (r.direction !== "in" && r.direction !== "out")) throw new Error(`${name} is missing how often it happens.`);
    if (cadence !== "spread" && !isIsoDate(r.date)) throw new Error(`${name} needs a date.`);
    if (!Number.isFinite(coveredWeeks) || coveredWeeks < 0 || coveredWeeks > 13) throw new Error(`${name}: weeks already covered must be 0 to 13.`);
    return { id: `p${i + 1}`, direction: r.direction, label, amount, cadence, date: cadence === "spread" ? null : (r.date as string), coveredWeeks };
  });
}

function parseSettings(v: unknown): ForecastSettings {
  const r = record(v);
  const minCash = r.minCash == null || r.minCash === "" ? null : Number(r.minCash);
  if (minCash != null && (!Number.isFinite(minCash) || minCash < 0 || minCash > MAX_AMOUNT)) throw new Error("The lowest balance you're OK with must be a positive amount.");
  const lateDays = Number(r.lateDays ?? 0);
  if (!Number.isInteger(lateDays) || lateDays < 0 || lateDays > 90) throw new Error("Days late must be a whole number from 0 to 90.");
  return {
    minCash,
    lateDays,
    accounts: Object.fromEntries(Object.entries(record(r.accounts)).filter((e): e is [string, boolean] => typeof e[1] === "boolean").slice(0, 200)),
    dates: Object.fromEntries(
      Object.entries(record(r.dates))
        .filter((e): e is [string, string] => /^(invoice|bill):\w+$/.test(e[0]) && (e[1] === "skip" || isIsoDate(e[1])))
        .slice(0, 2000)
    ),
  };
}
