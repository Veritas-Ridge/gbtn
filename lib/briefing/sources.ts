import "server-only";
import { listOrderLines } from "@/lib/ops/service";
import { fmtDate } from "@/lib/ops/format";
import type { FpaRawItem } from "@/lib/financials/fpa";
import { listOperating } from "@/lib/operating/service";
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

type Adapter = (clientId: string, fin: FpaRawItem[]) => Promise<OperatingRead[]>;

const orders: Adapter = async (clientId, fin) => {
  const lines = await listOrderLines(clientId);
  if (lines.length === 0) return [];
  const bridge = buildBridge(lines, fin);
  return [readOrders(bridge, "RFMS orders", bridge.asOf ? fmtDate(bridge.asOf) : null)];
};

/** Clockify and Jobber, connected on the Vantage page and read every night. */
const connected: Adapter = async (clientId, fin) => {
  const systems = (await listOperating(clientId)) ?? [];
  if (systems.length === 0) return [];
  const revenue = new Map(financialMonths(fin).flatMap((m) => (m.recognized == null ? [] : [[m.ym, m.recognized] as const])));
  return systems.flatMap((s) => {
    if (!s.read || !s.readAt) return [];
    const day = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Phoenix" }).format(new Date(s.readAt));
    // "Full month" is judged on the day it was read, not today.
    return readSnapshot(s.read, fmtDate(day), revenue, phoenixMonth(s.readAt)) ?? [];
  });
};

const ADAPTERS: Adapter[] = [orders, connected];

/** A failed read throws: showing a client without its operations would look like it has none. */
export async function loadOperating(clientId: string, fin: FpaRawItem[]): Promise<OperatingRead[]> {
  return (await Promise.all(ADAPTERS.map((a) => a(clientId, fin)))).flat();
}
