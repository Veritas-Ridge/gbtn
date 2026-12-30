import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { generate } from "@/lib/ai/anthropic";
import { CRM_APP_AI, readConnected } from "@/lib/briefing/sources";
import {
  ACCOUNTING_SYSTEMS, BOOKKEEPERS, DELIVERY_HEADACHES, OWNER_GOALS, REVENUE_BANDS, labelOf,
} from "@/lib/gut-check";
import { listOperating, PROVIDER_NAME, syncOperating } from "@/lib/operating/service";
import { computeReadout, type Readout } from "@/lib/vantage/analysis";
import { pullHistory } from "@/lib/vantage/history";
import { getConnectionSummary, getReadoutInputs, suggestUnsureWithAi } from "@/lib/vantage/service";
import { readFiles } from "./files";
import type { Assessment, FileRead, SourceLine } from "./model";
import { ASSESSMENT_SYSTEM, buildAssessmentPrompt, parseSections } from "./prompt";

// Builds one prospect's assessment: read what they connected, work the numbers
// out, then have the AI explain them. NOT a gate, and the result is a staff
// draft: it can rest on account mappings nobody has approved.
//
// Read only against every connected system. One source failing never stops the
// rest: it's listed as a problem and the draft goes ahead without it.

type DB = SupabaseClient;
export type SubmissionRow = Record<string, string | number | null> & { id: string };

const STALE_MS = 12 * 3_600_000;

export function answersOf(s: SubmissionRow): [string, string][] {
  const t = (v: unknown) => (v == null || v === "" ? null : String(v));
  const pick = (opts: Parameters<typeof labelOf>[0], v: unknown) => (t(v) ? labelOf(opts, t(v)) : null);
  const money = (v: unknown) => (v == null ? null : `$${Number(v).toLocaleString("en-US")}`);
  const rows: [string, string | null][] = [
    ["Industry", t(s.industry)],
    ["Services", t(s.services_sold)],
    ["Annual revenue", pick(REVENUE_BANDS, s.revenue_band)],
    ["Team size", t(s.team_size)],
    ["Years in business", t(s.years_in_business)],
    ["Where leads come from", t(s.attract_lead_sources)],
    ["Monthly marketing spend", money(s.attract_monthly_spend)],
    ["What happens when a lead comes in", t(s.book_process)],
    ["Percent of quotes that close", s.convert_close_rate_pct == null ? null : `${s.convert_close_rate_pct}%`],
    ["Biggest delivery headache", pick(DELIVERY_HEADACHES, s.deliver_headache)],
    ["More on delivery", t(s.deliver_notes)],
    ["The number that keeps them up at night", t(s.sleepless_number)],
    ["12 months from now", t(s.dialed_in_vision)],
    ["Their goal", pick(OWNER_GOALS, s.owner_goal)],
    ["Who does the books", pick(BOOKKEEPERS, s.bookkeeper)],
    ["Accounting system", t(s.accounting_system_other) ?? pick(ACCOUNTING_SYSTEMS, s.accounting_system)],
  ];
  return rows.filter((r): r is [string, string] => r[1] != null);
}

const reason = (e: unknown) => (e instanceof Error ? e.message : "It could not be read.").slice(0, 200);

async function readBooks(clientId: string): Promise<{ readout: Readout | null; unreviewed: number; source: SourceLine }> {
  const name = "QuickBooks";
  const conn = await getConnectionSummary(clientId);
  if (!conn?.connected) return { readout: null, unreviewed: 0, source: { name, state: "missing", detail: "Not connected." } };
  let problem: string | null = null;
  try {
    // Best effort: without a key, or on a bad day, the rule suggestions stand.
    await suggestUnsureWithAi(clientId).catch(() => null);
    if (!conn.historySyncedAt || Date.now() - Date.parse(conn.historySyncedAt) > STALE_MS) await pullHistory(clientId);
  } catch (e) {
    console.error("[gut-check-intake] books:", reason(e));
    problem = reason(e);
  }
  const inputs = await getReadoutInputs(clientId, { draft: true });
  if (!inputs) return { readout: null, unreviewed: 0, source: { name, state: "problem", detail: problem ?? "Connected, but no history came back." } };
  return {
    readout: computeReadout(inputs.history, inputs.mappings, inputs.names),
    unreviewed: inputs.unreviewed,
    source: {
      name,
      state: problem ? "problem" : "read",
      detail: problem
        ? `The refresh failed, so this uses the last good read. ${problem}`
        : inputs.unreviewed
          ? `${inputs.unreviewed} accounts were sorted automatically and need your approval in Vantage settings.`
          : "Every account used is approved.",
    },
  };
}

async function readSystems(clientId: string, readout: Readout | null, deadline: number) {
  const systems = (await listOperating(clientId)) ?? [];
  for (const s of systems) {
    if (!s.readAt || Date.now() - Date.parse(s.readAt) > STALE_MS) await syncOperating(clientId, s.provider, deadline);
  }
  const after = systems.length ? ((await listOperating(clientId)) ?? []) : [];
  const revenue = new Map((readout?.months ?? []).map((m) => [m.month, m.revenue] as const));
  return {
    operating: await readConnected(clientId, revenue),
    sources: after.length
      ? after.map((s): SourceLine => ({
          name: PROVIDER_NAME[s.provider],
          state: s.lastError || !s.read ? "problem" : "read",
          detail: s.lastError ?? (s.read && s.via === "app" && !CRM_APP_AI ? "Connected. Its numbers are left out of the AI write up." : s.read ? `${s.read.records.toLocaleString("en-US")} records, kept as monthly totals.` : "Nothing came back."),
        }))
      : [{ name: "Job system or CRM", state: "missing" as const, detail: "Nothing connected." }],
  };
}

export async function assess(db: DB, submission: SubmissionRow, clientId: string, deadline: number): Promise<Assessment> {
  const books = await readBooks(clientId).catch((e) => {
    console.error("[gut-check-intake] books:", reason(e));
    return { readout: null, unreviewed: 0, source: { name: "QuickBooks", state: "problem", detail: "It could not be read." } as SourceLine };
  });
  const systems = await readSystems(clientId, books.readout, deadline).catch((e) => {
    console.error("[gut-check-intake] systems:", reason(e));
    return { operating: [], sources: [{ name: "Job system or CRM", state: "problem", detail: "It could not be read." } as SourceLine] };
  });
  const files = await readFiles(db, clientId).catch((e) => {
    console.error("[gut-check-intake] files:", reason(e));
    return { reads: [] as FileRead[], sources: [{ name: "Files", state: "problem", detail: "They could not be listed." } as SourceLine] };
  });
  const org: SourceLine[] = files.sources.some((s) => s.name === "Org chart") ? [] : [{ name: "Org chart", state: "missing", detail: "Not uploaded." }];

  const facts = {
    sources: [books.source, ...systems.sources, ...files.sources, ...org],
    answers: answersOf(submission),
    readout: books.readout,
    unreviewed: books.unreviewed,
    operating: systems.operating,
    files: files.reads,
  };
  const ai = await generate(ASSESSMENT_SYSTEM, buildAssessmentPrompt(facts), 8000);
  return {
    v: 1,
    builtAt: new Date().toISOString(),
    ...facts,
    narrative: ai.ok ? parseSections(ai.text) : null,
    narrativeNote: ai.ok ? null : ai.reason === "no_key" ? "No Anthropic key is saved, so there is no write up. Add one under Admin, Integrations." : ai.message,
  };
}
