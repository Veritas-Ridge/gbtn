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

const PAGE = 1000;

/**
 * Every row of a list, or a throw when any page of it fails.
 *
 * Supabase stops at 1,000 rows without saying so, which makes a total quietly
 * wrong. Use this for any list that is added up or counted. The query needs an
 * order that ends in a unique column, or rows can repeat or go missing between
 * pages.
 */
export async function everyRow<T>(
  what: string,
  page: (from: number, to: number) => PromiseLike<Result & { data: T[] | null }>
): Promise<T[]> {
  const out: T[] = [];
  for (;;) {
    const rows = loaded(what, await page(out.length, out.length + PAGE - 1)).data ?? [];
    out.push(...rows);
    if (rows.length < PAGE) return out;
  }
}
