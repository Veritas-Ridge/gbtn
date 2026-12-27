import "server-only";
import { listOrderLines } from "@/lib/ops/service";
import { fmtDate } from "@/lib/ops/format";
import type { FpaRawItem } from "@/lib/financials/fpa";
import { buildBridge } from "./bridge";
import { readOrders, type OperatingRead } from "./operating";

// One adapter per operating system. Each answers for one client and returns null
// when that client has nothing in it, so a client with no operating system still
// gets a briefing from the books alone. To connect a new system, add an adapter
// here; the page and the prompt need no change.
//
// NOT a gate: these read with the service role, so callers must have passed the
// financials capability first (the page) or requireAdmin (the generator).

type Adapter = (clientId: string, fin: FpaRawItem[]) => Promise<OperatingRead | null>;

const orders: Adapter = async (clientId, fin) => {
  const lines = await listOrderLines(clientId);
  if (lines.length === 0) return null;
  const bridge = buildBridge(lines, fin);
  return readOrders(bridge, "RFMS orders", bridge.asOf ? fmtDate(bridge.asOf) : null);
};

const ADAPTERS: Adapter[] = [orders];

/** A failed read throws: showing a client without its operations would look like it has none. */
export async function loadOperating(clientId: string, fin: FpaRawItem[]): Promise<OperatingRead[]> {
  const all = await Promise.all(ADAPTERS.map((a) => a(clientId, fin)));
  return all.filter((r): r is OperatingRead => r !== null);
}
