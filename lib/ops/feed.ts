import "server-only";
import { randomUUID } from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import { fetchFunnel, fetchOrders, FeedError } from "./razzle-feed";
import { feedStart, mapOrders, refusal } from "./razzle-map";
import type { FunnelRow } from "./levers";

// The Razzle pull and the choice of which lines the reports read. Service role
// throughout, so every caller must already have checked the ops capability.

const CHUNK = 1000;
/** A pull takes seconds. One still marked running after this long has died. */
const STUCK_MS = 10 * 60_000;

export type OpsFeed = {
  mode: "preview" | "live";
  current_run: string | null;
  previous_run: string | null;
  last_attempt_at: string | null;
  last_success_at: string | null;
  last_error: string | null;
  order_count: number | null;
  line_count: number | null;
  warnings: string[];
  funnel: FunnelRow[] | null;
};

/** Phoenix has no daylight saving, and the client's day is what the feed covers. */
export const phoenixToday = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Phoenix" }).format(new Date());

/**
 * The client's feed, or null when there is none. Only a missing table counts as
 * none (the code can be live before the migration is). Any other failure throws:
 * quietly falling back to the upload would show months old orders as today's.
 */
export async function getFeed(clientId: string): Promise<OpsFeed | null> {
  const { data, error } = await createAdminClient()
    .from("ops_feeds")
    .select("mode, current_run, previous_run, last_attempt_at, last_success_at, last_error, order_count, line_count, warnings, funnel")
    .eq("client_id", clientId)
    .maybeSingle();
  if (error) {
    if (error.code === "PGRST205" || error.code === "42P01") return null;
    throw new Error(`ops_feeds: ${error.message}`);
  }
  return data as OpsFeed | null;
}

/** The run the reports should read, or null to read the uploaded export. */
export async function liveRun(clientId: string): Promise<{ run: string; at: string | null } | null> {
  const feed = await getFeed(clientId);
  return feed?.mode === "live" && feed.current_run ? { run: feed.current_run, at: feed.last_success_at } : null;
}

export type SyncResult = { ok: boolean; message: string };

/** CGs the last RFMS export called canceled. See mapOrders for why they carry over. */
async function canceledInUpload(clientId: string): Promise<Set<string>> {
  const out = new Set<string>();
  for (let from = 0; ; from += CHUNK) {
    const { data, error } = await createAdminClient()
      .from("ops_order_lines")
      .select("invoice_num")
      .eq("client_id", clientId)
      .eq("job_type", "CANCELED ORDER")
      .order("id")
      .range(from, from + CHUNK - 1);
    if (error) throw new Error(`canceled orders: ${error.message}`);
    for (const r of data ?? []) out.add(r.invoice_num as string);
    if (!data || data.length < CHUNK) return out;
  }
}

/** Pull Razzle for one client. Never throws, and never disturbs the last good pull when it fails. */
export async function syncFeed(clientId: string): Promise<SyncResult> {
  const admin = createAdminClient();
  const now = new Date();

  // One pull at a time: Refresh now can land while the morning run is going.
  const { data: claimed, error: claimErr } = await admin
    .from("ops_feeds")
    .update({ running_since: now.toISOString(), last_attempt_at: now.toISOString() })
    .eq("client_id", clientId)
    .or(`running_since.is.null,running_since.lt."${new Date(now.getTime() - STUCK_MS).toISOString()}"`)
    .select("current_run, order_count, line_count")
    .maybeSingle();
  if (claimErr) return { ok: false, message: "The feed could not be started." };
  if (!claimed) return { ok: false, message: "A refresh is already running. Give it a minute." };

  const run = randomUUID();
  let published = false;
  try {
    // The two halves stand alone: a scorecard that fails must not hold up the orders.
    const [funnel, pulled] = await Promise.allSettled([fetchFunnel(), fetchOrders(feedStart(phoenixToday()))]);

    const warnings: string[] = [];
    if (funnel.status === "fulfilled") {
      const { error } = await admin
        .from("ops_feeds")
        .update({ funnel: funnel.value, funnel_at: new Date().toISOString() })
        .eq("client_id", clientId);
      if (error) warnings.push("The lever figures could not be saved, so the earlier ones still show.");
    } else {
      warnings.push("The lever figures did not arrive, so the earlier ones still show.");
    }
    if (pulled.status === "rejected") throw pulled.reason;

    const { orders, expected, withoutLines } = pulled.value;
    const { rows, unknown, lineCount } = mapOrders(orders, await canceledInUpload(clientId));
    const no = refusal(
      { orders: orders.length, rows: rows.length, lines: lineCount, expected },
      { orders: claimed.order_count, lines: claimed.line_count }
    );
    if (no) throw new FeedError(no);

    for (const [name, n] of Object.entries(unknown)) {
      warnings.push(`${n} line${n === 1 ? "" : "s"} left out: these reports don't know the status "${name}".`);
    }
    if (withoutLines > 0) {
      warnings.push(`${withoutLines} orders are left out because Razzle has no lines for them yet.`);
    }

    for (let i = 0; i < rows.length; i += CHUNK) {
      const { error } = await admin
        .from("ops_feed_lines")
        .insert(rows.slice(i, i + CHUNK).map((r) => ({ ...r, client_id: clientId, run_id: run })));
      if (error) throw new Error(`ops_feed_lines: ${error.message}`);
    }

    // The switch: one row, one statement.
    const { error: pubErr } = await admin
      .from("ops_feeds")
      .update({
        current_run: run,
        previous_run: claimed.current_run,
        last_success_at: new Date().toISOString(),
        last_error: null,
        order_count: orders.length,
        line_count: rows.length,
        warnings,
        running_since: null,
      })
      .eq("client_id", clientId);
    if (pubErr) throw new Error(`ops_feeds: ${pubErr.message}`);
    published = true;

    // Clear older runs, keeping the one before for a page already reading it.
    const keep = [run, claimed.current_run].filter((r): r is string => Boolean(r));
    const { error: oldErr } = await admin
      .from("ops_feed_lines")
      .delete()
      .eq("client_id", clientId)
      .not("run_id", "in", `(${keep.join(",")})`);
    if (oldErr) console.error("ops feed: old runs not cleared:", oldErr.message);

    return {
      ok: true,
      message: `Read ${orders.length.toLocaleString("en-US")} orders and ${rows.length.toLocaleString("en-US")} lines from Razzle.`,
    };
  } catch (e) {
    console.error("ops feed:", e);
    // Only our own sentences are shown. Database text stays in the log.
    const message = e instanceof FeedError ? e.message : "The refresh failed partway. The last good one still shows.";
    if (!published) {
      await admin.from("ops_feed_lines").delete().eq("client_id", clientId).eq("run_id", run);
      await admin.from("ops_feeds").update({ last_error: message, running_since: null }).eq("client_id", clientId);
    }
    return { ok: false, message };
  }
}

/** The morning run: every client that has a feed. */
export async function syncAllFeeds(): Promise<{ clients: number; failed: number }> {
  const { data, error } = await createAdminClient().from("ops_feeds").select("client_id");
  if (error) throw new Error(error.message);
  let failed = 0;
  for (const r of data ?? []) {
    if (!(await syncFeed(r.client_id as string)).ok) failed++;
  }
  return { clients: data?.length ?? 0, failed };
}

export type FeedSide = { orders: number; lines: number; value: number; canceled: number };
export type FeedComparison = {
  from: string | null;
  to: string | null;
  upload: FeedSide;
  razzle: FeedSide;
  only_upload: number;
  only_razzle: number;
  same_total: number;
  other_total: number;
};

export async function compareFeed(clientId: string): Promise<FeedComparison | null> {
  const { data, error } = await createAdminClient().rpc("ops_feed_compare", { p_client: clientId });
  if (error) {
    console.error("ops feed compare:", error.message);
    return null;
  }
  return data as FeedComparison;
}

export async function setFeedMode(clientId: string, mode: OpsFeed["mode"]): Promise<void> {
  const { error } = await createAdminClient().from("ops_feeds").update({ mode }).eq("client_id", clientId);
  if (error) throw new Error(error.message);
}
