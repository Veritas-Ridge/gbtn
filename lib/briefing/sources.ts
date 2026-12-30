import "server-only";
import { listOrderLines } from "@/lib/ops/service";
import { fmtDate } from "@/lib/ops/format";
import type { FpaRawItem } from "@/lib/financials/fpa";
import { listOperating, PROVIDER_NAME } from "@/lib/operating/service";
import { phoenixMonth } from "@/lib/operating/snapshots";
import { buildBridge, financialMonths } from "./bridge";
import { readOrders, type OperatingRead } from "./operating";
import { readSnapshot } from "./operating-reads";

// One adapter per operating system. Each answers for one client and returns
// nothing when that client has no data in it, so a client with no operating system still
// gets a briefing from the books alone. To connect a new system, add an adapter
// here; the page and the prompt need no change.
//
// NOT a gate: these read with the service role, so callers must have passed the
// financials capability first (the page) or requireAdmin (the generator).

/**
 * Whether AI may read totals from the HighLevel Marketplace app. Tyler allowed it
 * on 2026-12-30, before their developer terms on AI had been read. False takes
 * them out of every prompt; change the privacy policy and /connect/crm with it.
 */
export const CRM_APP_AI = true;

type Adapter = (clientId: string, fin: FpaRawItem[]) => Promise<OperatingRead[]>;

const orders: Adapter = async (clientId, fin) => {
  const lines = await listOrderLines(clientId);
  if (lines.length === 0) return [];
  const bridge = buildBridge(lines, fin);
  return [readOrders(bridge, "RFMS orders", bridge.asOf ? fmtDate(bridge.asOf) : null)];
};

/** Every system connected on the Vantage page. `revenue` is the books' revenue by month, "2026-11" to dollars. */
export async function readConnected(clientId: string, revenue: Map<string, number>): Promise<OperatingRead[]> {
  const systems = (await listOperating(clientId)) ?? [];
  return systems.flatMap((s) => {
    if (!s.read || !s.readAt) return [];
    const day = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Phoenix" }).format(new Date(s.readAt));
    // "Full month" is judged on the day it was read, not today.
    const read = readSnapshot(PROVIDER_NAME[s.provider], s.read, fmtDate(day), revenue, phoenixMonth(s.readAt));
    return read ? [{ ...read, noAi: s.via === "app" && !CRM_APP_AI }] : [];
  });
}

const connected: Adapter = (clientId, fin) =>
  readConnected(clientId, new Map(financialMonths(fin).flatMap((m) => (m.recognized == null ? [] : [[m.ym, m.recognized] as const]))));

const ADAPTERS: Adapter[] = [orders, connected];

/** A failed read throws: showing a client without its operations would look like it has none. */
export async function loadOperating(clientId: string, fin: FpaRawItem[]): Promise<OperatingRead[]> {
  return (await Promise.all(ADAPTERS.map((a) => a(clientId, fin)))).flat();
}
