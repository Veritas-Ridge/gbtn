import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Feature, FeatureMap } from "./nav";

/**
 * Which optional pages each client has something on, so the menu never offers a
 * page that only says "not ready yet". Yes or no only: no client data comes back.
 *
 * NOT a gate. Read with the service role, so pass only clients this person can
 * already open (getAccessibleClients). Returns null if anything fails, and the
 * menu then shows every link.
 */
export async function clientFeatures(clientIds: string[]): Promise<FeatureMap | null> {
  if (clientIds.length === 0) return {};
  try {
    const db = createAdminClient();
    const [cash, gut, books, readouts, systems, lists] = await Promise.all([
      db.from("cash_forecasts").select("client_id").in("client_id", clientIds).not("published_at", "is", null),
      db.from("gut_check_reports").select("client_id").in("client_id", clientIds).not("published_at", "is", null),
      db.from("vantage_qbo_connections").select("client_id").in("client_id", clientIds).not("history_synced_at", "is", null),
      db.from("vantage_readout_publications").select("client_id").in("client_id", clientIds),
      db.from("operating_connections").select("client_id").in("client_id", clientIds).eq("provider", "gohighlevel").is("disconnected_at", null),
      db.from("operating_lists").select("client_id, provider").in("client_id", clientIds),
    ]);
    const failed = [cash, gut, books, readouts, systems, lists].find((r) => r.error);
    if (failed) throw new Error(failed.error?.message);

    const map: FeatureMap = Object.fromEntries(clientIds.map((id) => [id, [] as Feature[]]));
    const add = (id: unknown, f: Feature) => {
      const have = map[id as string];
      if (have && !have.includes(f)) have.push(f);
    };
    cash.data?.forEach((r) => add(r.client_id, "cash"));
    gut.data?.forEach((r) => add(r.client_id, "gutCheck"));
    books.data?.forEach((r) => add(r.client_id, "pillars"));
    readouts.data?.forEach((r) => add(r.client_id, "pillars"));
    systems.data?.forEach((r) => add(r.client_id, "pipeline"));
    lists.data?.forEach((r) => add(r.client_id, r.provider === "jobber" ? "jobs" : "leads"));
    return map;
  } catch (e) {
    console.error("[portal-nav] features", e instanceof Error ? e.message : "failed");
    return null;
  }
}
