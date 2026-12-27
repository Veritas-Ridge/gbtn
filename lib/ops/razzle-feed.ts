import "server-only";
import { readPlatformSecret } from "@/lib/integrations/platform-secrets";
import type { FeedOrder } from "./razzle-map";
import type { FunnelRow } from "./levers";

// Razzle's read only feed (its portalFeed edge function, migration 1081 there).
// The key is GBTN's own, kept in Vault as the platform secret "razzle", and it
// opens nothing in Razzle but this.

const URL = "https://zoyvqznftltlitspgdxn.supabase.co/functions/v1/portalFeed";
const TIMEOUT_MS = 30_000;
const MAX_PAGES = 60;

export class FeedError extends Error {}

async function call(body: Record<string, unknown>): Promise<Record<string, unknown>> {
  const key = await readPlatformSecret("razzle");
  if (!key) throw new FeedError("No Razzle key is saved yet. Make one in Admin, Integrations.");

  let res: Response;
  try {
    res = await fetch(URL, {
      method: "POST",
      headers: { "content-type": "application/json", "x-feed-key": key },
      body: JSON.stringify(body),
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    throw new FeedError("Razzle did not answer.");
  }
  if (res.status === 403) {
    throw new FeedError("Razzle refused the key. Check that the same key is saved in Razzle and its card is switched on.");
  }
  if (res.status === 404) throw new FeedError("The feed is not installed in Razzle yet.");
  const data = (await res.json().catch(() => null)) as Record<string, unknown> | null;
  if (!res.ok || !data || data.ok !== true) throw new FeedError(`Razzle could not send the data (${res.status}).`);
  return data;
}

export async function fetchFunnel(): Promise<FunnelRow[]> {
  const data = await call({ what: "funnel" });
  if (!Array.isArray(data.funnel)) throw new FeedError("Razzle sent no scorecard.");
  return data.funnel as FunnelRow[];
}

/** Every order from `from` on, page by page. `expected` is Razzle's own count of them. */
export async function fetchOrders(from: string): Promise<{ orders: FeedOrder[]; expected: number; withoutLines: number }> {
  const byDoc = new Map<string, FeedOrder>();
  let after = "";
  let expected = 0;
  let withoutLines = 0;

  for (let page = 0; ; page++) {
    if (page >= MAX_PAGES) throw new FeedError("Razzle kept sending pages past the limit.");
    const data = await call({ what: "orders", from, after });
    if (!Array.isArray(data.orders)) throw new FeedError("Razzle sent no orders.");
    for (const o of data.orders as FeedOrder[]) byDoc.set(o.doc, o);
    expected = Number(data.orders_total ?? 0);
    withoutLines = Number(data.orders_without_lines ?? 0);

    const next = typeof data.next === "string" ? data.next : null;
    if (!next) break;
    if (next === after) throw new FeedError("Razzle sent the same page twice.");
    after = next;
  }
  return { orders: [...byDoc.values()], expected, withoutLines };
}
