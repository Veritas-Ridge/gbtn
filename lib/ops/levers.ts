// Pure: turns Razzle's monthly scorecard into starting points for the levers.
// Shared by the page (server) and the model (browser), so no server-only here.

export type FunnelRow = {
  month: string;
  slug: string;
  value: number | string | null;
  reason: string | null;
};

export type LeverKey = "leads" | "mspend" | "book" | "close" | "ticket" | "gm";

/** The model's own month, so per month times 21 gives the real month back. */
export const WORK_DAYS = 21;

const SOURCE: Record<LeverKey, { slug: string; daily?: boolean }> = {
  leads: { slug: "leads", daily: true },
  mspend: { slug: "marketing_spend", daily: true },
  book: { slug: "book_rate" },
  close: { slug: "booked_close_rate" },
  ticket: { slug: "avg_ticket" },
  gm: { slug: "sold_gm_pct" },
};

export type LeverStart = {
  /** 'YYYY-MM-01', the last full month. */
  month: string;
  values: Partial<Record<LeverKey, number>>;
  /** What the month really did, to hold the model against. Null when Razzle has no figure. */
  sold: number | null;
  completed: number | null;
};

const SLUG_CAP: Partial<Record<LeverKey, "marketing" | "financials">> = {
  mspend: "marketing",
  gm: "financials",
};

/**
 * The last FULL month: the current one is still filling, and a part month reads
 * as a collapse. A figure Razzle could not work out is left out, never zeroed.
 * Spend and margin go only to people who may see them elsewhere in the portal.
 */
export function leversFromFunnel(
  funnel: FunnelRow[] | null,
  today: string,
  can: { marketing: boolean; financials: boolean }
): LeverStart | null {
  const thisMonth = `${today.slice(0, 7)}-01`;
  const months = [...new Set((funnel ?? []).map((r) => r.month.slice(0, 10)))].filter((m) => m < thisMonth).sort();
  const month = months[months.length - 1];
  if (!month) return null;

  const read = (slug: string): number | null => {
    const r = funnel!.find((x) => x.slug === slug && x.month.slice(0, 10) === month);
    if (!r || r.value === null) return null;
    const n = Number(r.value);
    return Number.isFinite(n) ? n : null;
  };

  const values: LeverStart["values"] = {};
  for (const k of Object.keys(SOURCE) as LeverKey[]) {
    const cap = SLUG_CAP[k];
    if (cap && !can[cap]) continue;
    const v = read(SOURCE[k].slug);
    if (v !== null && v > 0) values[k] = SOURCE[k].daily ? v / WORK_DAYS : v;
  }
  if (Object.keys(values).length === 0) return null;
  return { month, values, sold: read("jobs_sold"), completed: read("jobs_completed") };
}
