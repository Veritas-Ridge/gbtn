type Result = { error: { message: string; code?: string } | null };

// Not failures: an address with a malformed id, and a page number past the end.
// Both mean "nothing there", which the pages already handle.
const NOTHING_THERE = new Set(["22P02", "PGRST103"]);

/**
 * Pass a query result through, or throw when the query failed.
 *
 * Supabase returns errors instead of throwing them, so `data ?? []` turns an
 * outage into "No contacts found". Wrap every read a page depends on, and
 * app/portal/error.tsx says the page didn't load. The message goes to the
 * server logs only; the browser gets a reference number.
 */
export function loaded<T extends Result>(what: string, res: T): T {
  if (res.error && !NOTHING_THERE.has(res.error.code ?? "")) {
    throw new Error(`Couldn't load ${what}: ${res.error.code || "no-code"} ${res.error.message}`);
  }
  return res;
}
