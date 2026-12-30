import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { OperatingError } from "./clockify";
import { pullJobberLists } from "./jobber";
import type { JobLists } from "./job-lists";

// Jobber's quotes and jobs with names (migration 0054), only for a client whose
// admin turned them on: a row is that permission. NOT a gate: everything here uses
// the service role, so callers check first.

const table = () => createAdminClient().from("operating_lists");
/** The table isn't there (before 0054). */
const MISSING = new Set(["PGRST205", "42P01"]);
const PROVIDER = "jobber";

export type ListsState = { on: boolean; readAt: string | null; lastError: string | null };

/** Whether the lists are on, without the names. Null until 0054 has been run. */
export async function listsState(clientId: string): Promise<ListsState | null> {
  const { data, error } = await table().select("read_at, last_error").eq("client_id", clientId).eq("provider", PROVIDER).maybeSingle();
  if (error) {
    if (MISSING.has(error.code)) return null;
    throw new Error(`operating_lists: ${error.message}`);
  }
  return { on: Boolean(data), readAt: data?.read_at ?? null, lastError: data?.last_error ?? null };
}

export async function readLists(clientId: string): Promise<JobLists | null> {
  const { data, error } = await table().select("lists").eq("client_id", clientId).eq("provider", PROVIDER).maybeSingle();
  if (error) {
    if (MISSING.has(error.code)) return null;
    throw new Error(`operating_lists: ${error.message}`);
  }
  return (data?.lists as JobLists | null | undefined) ?? null;
}

export async function turnOnLists(clientId: string, userId: string): Promise<void> {
  const { error } = await table().upsert(
    { client_id: clientId, provider: PROVIDER, allowed_by: userId, allowed_at: new Date().toISOString() },
    { onConflict: "client_id,provider" }
  );
  if (error?.code === "23503") throw new OperatingError("Jobber isn't connected.");
  if (error) throw new OperatingError(MISSING.has(error.code) ? "The database isn't ready for this yet: migration 0054 has to be run first." : "The lists could not be turned on.");
}

/** Deletes the lists and the permission together. */
export async function turnOffLists(clientId: string): Promise<void> {
  const { error } = await table().delete().eq("client_id", clientId).eq("provider", PROVIDER);
  if (error && !MISSING.has(error.code)) throw new OperatingError("The lists could not be deleted.");
}

/**
 * Read the lists again, if they're on. Runs after the totals have been saved and
 * never throws, so trouble here can't cost the briefing its numbers. Returns what
 * to tell the person, or null when the lists are off.
 */
export async function syncLists(clientId: string, token: (force: boolean) => Promise<string>, records: number, deadline: number): Promise<string | null> {
  try {
    const { data: row, error } = await table().select("allowed_at").eq("client_id", clientId).eq("provider", PROVIDER).maybeSingle();
    if (error) {
      if (!MISSING.has(error.code)) console.error("[operating/lists] state:", error.message);
      return null;
    }
    if (!row) return null;

    let update: Record<string, unknown>;
    let message: string;
    try {
      const lists = await pullJobberLists(token, records, deadline);
      update = { lists, read_at: new Date().toISOString(), last_error: null };
      message = "The quote and job lists are up to date.";
    } catch (e) {
      if (!(e instanceof OperatingError)) console.error("[operating/lists] sync failed:", e instanceof Error ? e.message : "unknown");
      const why = e instanceof OperatingError ? e.message : "The read could not finish.";
      update = { last_error: why };
      message = `The quote and job lists could not be read. ${why}`;
    }
    // Only under the permission this read started with. Turned off meanwhile, nothing is kept.
    const { data: saved, error: saveError } = await table().update(update).eq("client_id", clientId).eq("provider", PROVIDER).eq("allowed_at", row.allowed_at).select("provider");
    if (saveError) return "The quote and job lists were read but could not be saved.";
    return saved.length ? message : null;
  } catch (e) {
    console.error("[operating/lists] sync failed:", e instanceof Error ? e.message : "unknown");
    return "The quote and job lists could not be read.";
  }
}
