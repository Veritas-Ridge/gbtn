import "server-only";
import { OperatingError } from "./clockify";
import { monthStart, phoenixMonth, windowMonths, type LeadsSnapshot } from "./snapshots";

// GoHighLevel, read only: every call here is a GET. The token is either one the
// owner made in a Private Integration and pasted, or one from GBTN's Marketplace
// app (crm-app.ts). Both are read here, the same way.
//
// Written from HighLevel's published API spec and NOT YET RUN AGAINST A LIVE
// ACCOUNT. The spec marks this opportunities search as retired in its next
// version, so the Version header below has to stay until that is moved.
//
// This is not the old GHL sync (removed) and never touches the ghl_* tables.

const API = "https://services.leadconnectorhq.com";
const VERSION = "2021-07-28";
const PAGE = 100;
const MAX_PAGES = 300;
const TIMEOUT_MS = 20_000;

export const GHL_SCOPES = ["opportunities.readonly", "locations.readonly"] as const;

/** HighLevel turned the token away, so a fresh one may work. */
export class GhlRefused extends OperatingError {}

async function get<T>(token: string, path: string, deadline: number): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    if (Date.now() > deadline) throw new OperatingError("GoHighLevel took too long. The next refresh will try again.");
    let res: Response;
    try {
      res = await fetch(`${API}${path}`, {
        headers: { authorization: `Bearer ${token}`, Version: VERSION, accept: "application/json" },
        cache: "no-store",
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch {
      if (attempt < 2) continue;
      throw new OperatingError("GoHighLevel did not answer.");
    }
    if ((res.status === 429 || res.status >= 500) && attempt < 4) {
      // The limit is 100 calls in a fixed 10 second window.
      await new Promise((r) => setTimeout(r, res.status === 429 ? 10_000 : 1000 * 2 ** attempt));
      continue;
    }
    if (res.status === 401) throw new GhlRefused(`GoHighLevel refused the token. Make a new Private Integration with ${GHL_SCOPES.join(" and ")} and paste its token.`);
    if (res.status === 403) throw new OperatingError(`That token can't open this location. Check the location ID and that it has ${GHL_SCOPES.join(" and ")}.`);
    if (!res.ok) throw new OperatingError(`GoHighLevel answered with an error (${res.status}). Check the location ID.`);
    return (await res.json()) as T;
  }
}

/** The location a token opens, to show which one is connected. */
export async function ghlLocation(token: string, locationId: string): Promise<{ id: string; name: string | null }> {
  const d = await get<{ location?: { id?: string; name?: string } }>(token, `/locations/${encodeURIComponent(locationId)}`, Date.now() + 40_000);
  if (!d.location?.id) throw new OperatingError("GoHighLevel didn't recognize that location ID.");
  return { id: d.location.id, name: d.location.name ?? null };
}

export type Opportunity = { id: string; status: string; monetaryValue?: number | null; createdAt: string };
type Page = { opportunities?: Opportunity[]; meta?: { startAfter?: number | string | null; startAfterId?: string | null } };

const LOST = new Set(["lost", "abandoned"]);

/** Pure: turns opportunities into totals by month. */
export function summarizeLeads(all: Opportunity[], now: number): LeadsSnapshot {
  const by = new Map(windowMonths(now).map((ym) => [ym, { ym, leads: 0, won: 0, wonValue: 0, lost: 0 }]));
  const open = { count: 0, value: 0 };
  let records = 0;
  for (const o of all) {
    const m = by.get(phoenixMonth(o.createdAt));
    if (!m) continue;
    records++;
    m.leads++;
    const status = String(o.status).toLowerCase();
    const value = Number(o.monetaryValue) || 0;
    if (status === "won") {
      m.won++;
      m.wonValue += value;
    } else if (LOST.has(status)) {
      m.lost++;
    } else if (status === "open") {
      open.count++;
      open.value += value;
    } else {
      // A status we don't know would quietly bend the win rate either way.
      throw new OperatingError(`GoHighLevel sent an opportunity status this portal doesn't know: ${status.slice(0, 40)}.`);
    }
  }
  return { kind: "leads", records, months: [...by.values()], open };
}

export async function pullGhl(token: string, locationId: string, deadline: number, now = Date.now()): Promise<LeadsSnapshot> {
  const since = Date.parse(monthStart(windowMonths(now)[0]));
  const seen = new Map<string, Opportunity>();
  let cursor = "";
  for (let page = 0; page < MAX_PAGES; page++) {
    const d = await get<Page>(token, `/opportunities/search?location_id=${encodeURIComponent(locationId)}&limit=${PAGE}&order=added_desc${cursor}`, deadline);
    if (!Array.isArray(d.opportunities)) throw new OperatingError("GoHighLevel answered in a shape this portal doesn't know.");
    const before = seen.size;
    for (const o of d.opportunities) {
      if (Number.isNaN(Date.parse(o.createdAt))) throw new OperatingError("GoHighLevel sent an opportunity with no date.");
      seen.set(o.id, o);
    }
    const oldest = d.opportunities.at(-1);
    // Newest first, so once a page reaches past the window the rest is older still.
    if (d.opportunities.length < PAGE || !oldest || Date.parse(oldest.createdAt) < since) return summarizeLeads([...seen.values()], now);
    const { startAfter, startAfterId } = d.meta ?? {};
    if (startAfter == null || !startAfterId || seen.size === before) break;
    cursor = `&startAfter=${encodeURIComponent(String(startAfter))}&startAfterId=${encodeURIComponent(startAfterId)}`;
  }
  // Part of the list would read as a smaller pipeline.
  throw new OperatingError("GoHighLevel's opportunities couldn't be read all the way back, so nothing was saved.");
}
