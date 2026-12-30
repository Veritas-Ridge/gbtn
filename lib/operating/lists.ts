import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { OperatingError } from "./clockify";
import { pullJobberForMatching, pullJobberLists } from "./jobber";
import type { JobLists } from "./job-lists";
import { buildLeadLists, type JobberQuote, type LeadLists, type LeadRecord, type Pipeline } from "./lead-lists";

// The lists that hold names (migrations 0054 and 0055): Jobber's quotes and jobs,
// and a CRM's leads. Only for a client whose admin turned them on: a row is that
// permission. NOT a gate: everything here uses the service role, so callers check
// first.

export type ListsProvider = "jobber" | "gohighlevel";
type Stored = { jobber: JobLists; gohighlevel: LeadLists };
type Token = (force: boolean) => Promise<string>;

const table = () => createAdminClient().from("operating_lists");
/** The table isn't there (before 0054). */
const MISSING = new Set(["PGRST205", "42P01"]);
const WHAT: Record<ListsProvider, string> = { jobber: "quote and job lists", gohighlevel: "lead lists" };

export type ListsState = { on: boolean; readAt: string | null; lastError: string | null };

/** Whether the lists are on, without the names. Null until 0054 has been run. */
export async function listsState(clientId: string, provider: ListsProvider): Promise<ListsState | null> {
  const { data, error } = await table().select("read_at, last_error").eq("client_id", clientId).eq("provider", provider).maybeSingle();
  if (error) {
    if (MISSING.has(error.code)) return null;
    throw new Error(`operating_lists: ${error.message}`);
  }
  return { on: Boolean(data), readAt: data?.read_at ?? null, lastError: data?.last_error ?? null };
}

export async function readLists<P extends ListsProvider>(clientId: string, provider: P): Promise<Stored[P] | null> {
  const { data, error } = await table().select("lists").eq("client_id", clientId).eq("provider", provider).maybeSingle();
  if (error) {
    if (MISSING.has(error.code)) return null;
    throw new Error(`operating_lists: ${error.message}`);
  }
  return (data?.lists as Stored[P] | null | undefined) ?? null;
}

export async function turnOnLists(clientId: string, provider: ListsProvider, userId: string): Promise<void> {
  const { error } = await table().upsert(
    { client_id: clientId, provider, allowed_by: userId, allowed_at: new Date().toISOString() },
    { onConflict: "client_id,provider" }
  );
  if (error?.code === "23503") throw new OperatingError("That system isn't connected.");
  // 23514: the table still takes Jobber only.
  if (error?.code === "23514") throw new OperatingError("The database isn't ready for this yet: migration 0055 has to be run first.");
  if (error) throw new OperatingError(MISSING.has(error.code) ? "The database isn't ready for this yet: migration 0054 has to be run first." : "The lists could not be turned on.");
}

/** Deletes the lists and the permission together, and for Jobber, whatever the lead lists took from it. */
export async function turnOffLists(clientId: string, provider: ListsProvider): Promise<void> {
  const { error } = await table().delete().eq("client_id", clientId).eq("provider", provider);
  if (error && !MISSING.has(error.code)) throw new OperatingError("The lists could not be deleted.");
  if (provider !== "jobber" || error) return;
  const { error: clearError } = await table().update({ lists: null, read_at: null }).eq("client_id", clientId).eq("provider", "gohighlevel");
  if (clearError) throw new OperatingError("The Jobber names in the lead lists could not be deleted. Turn the lead lists off too.");
}

async function permission(clientId: string, provider: ListsProvider): Promise<string | null> {
  const { data, error } = await table().select("allowed_at").eq("client_id", clientId).eq("provider", provider).maybeSingle();
  if (error && !MISSING.has(error.code)) throw new Error(error.message);
  return (data?.allowed_at as string | undefined) ?? null;
}

/**
 * Read one set of lists again, if it's on. Runs after the totals have been saved
 * and never throws, so trouble here can't cost the briefing its numbers. Returns
 * what to tell the person, or null when the lists are off.
 */
async function sync<P extends ListsProvider>(clientId: string, provider: P, read: () => Promise<Stored[P]>): Promise<string | null> {
  const what = WHAT[provider];
  try {
    const allowed = await permission(clientId, provider);
    if (!allowed) return null;
    let update: Record<string, unknown>;
    let message: string;
    try {
      update = { lists: await read(), read_at: new Date().toISOString(), last_error: null };
      message = `The ${what} are up to date.`;
    } catch (e) {
      if (!(e instanceof OperatingError)) console.error(`[operating/lists] ${provider} sync failed:`, e instanceof Error ? e.message : "unknown");
      const why = e instanceof OperatingError ? e.message : "The read could not finish.";
      update = { last_error: why };
      message = `The ${what} could not be read. ${why}`;
    }
    // Only under the permission this read started with. Turned off meanwhile, nothing is kept.
    const { data: saved, error } = await table().update(update).eq("client_id", clientId).eq("provider", provider).eq("allowed_at", allowed).select("provider");
    if (error) return `The ${what} were read but could not be saved.`;
    return saved.length ? message : null;
  } catch (e) {
    console.error(`[operating/lists] ${provider} sync failed:`, e instanceof Error ? e.message : "unknown");
    return `The ${what} could not be read.`;
  }
}

/** `records` is how many the totals just read, to catch a short answer. */
export const syncLists = (clientId: string, token: Token, records: number, deadline: number) =>
  sync(clientId, "jobber", () => pullJobberLists(token, records, deadline));

/** Leads, matched to Jobber's quotes when Jobber's lists are on too. Trouble with Jobber costs the match, not the leads. */
export const syncLeadLists = (clientId: string, readLeads: () => Promise<{ leads: LeadRecord[]; pipelines: Pipeline[] }>, jobber: Token, deadline: number) =>
  sync(clientId, "gohighlevel", async () => {
    const { leads, pipelines } = await readLeads();
    const missing: string[] = [];
    if (leads.length && !leads.some((l) => l.source)) missing.push("where leads came from");
    if (leads.length && !leads.some((l) => l.stageAt)) missing.push("when leads changed stage");

    const allowed = await permission(clientId, "jobber");
    let quotes: JobberQuote[] | null = null;
    let note = allowed ? null : "Turn on the quote and job lists under Jobber to see which leads became quotes.";
    if (allowed) {
      try {
        const got = await pullJobberForMatching(jobber, deadline);
        quotes = got.quotes;
        if (!got.contacts) missing.push("customer emails and phone numbers from Jobber, so leads are matched by name alone");
      } catch (e) {
        if (!(e instanceof OperatingError)) console.error("[operating/lists] match:", e instanceof Error ? e.message : "unknown");
        note = `Leads couldn't be matched to Jobber this time. ${e instanceof OperatingError ? e.message : ""}`.trim();
      }
      // Turned off while this was reading: Jobber's names must not come back.
      if (quotes && (await permission(clientId, "jobber")) !== allowed) {
        quotes = null;
        note = "Jobber's lists were turned off during the read.";
      }
    }
    return buildLeadLists(leads, pipelines, quotes, note, Date.now(), missing);
  });
