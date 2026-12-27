// Pure: turns Razzle's feed into the same lines the RFMS upload makes, so every
// report downstream reads one shape. No database, no network.
import { classifyPC, type LineClass } from "./pc";
import type { LineStatus } from "./csv-import";

export type FeedOrder = {
  doc: string;
  order_date: string | null;
  measure_date: string | null;
  customer: string | null;
  city: string | null;
  state: string | null;
  salesperson: string | null;
  cancelled: boolean;
  on_hold: boolean;
  lines: {
    n: number;
    status: string | null;
    pc: string | null;
    style: string | null;
    color: string | null;
    supplier: string | null;
    uom: string | null;
    qty: number | null;
    total: number | null;
    install: string | null;
  }[];
};

export type FeedLineRow = {
  invoice_num: string;
  line_num: number;
  line_status: LineStatus;
  pc: string | null;
  line_class: LineClass;
  cust_name: string | null;
  ship_city: string | null;
  ship_state: string | null;
  salesperson: string | null;
  job_type: string;
  order_date: string | null;
  install_date: string | null;
  measure_date: string | null;
  style_item: string | null;
  color_desc: string | null;
  supplier: string | null;
  uom: string | null;
  qty: number | null;
  line_total: number | null;
};

/**
 * RFMS's API spells its statuses differently from its export. JobCosted is a
 * delivered line whose cost has been booked, and Staged is cut material waiting
 * by the door, so each takes the nearest of the six the reports know.
 */
const STATUS: Record<string, LineStatus> = {
  None: "None",
  GeneratePurchaseOrder: "GenPO",
  OnOrder: "OnOrder",
  Reserved: "Resvd",
  Cut: "Cut",
  Staged: "Cut",
  Delivered: "Del",
  JobCosted: "Del",
};

const text = (v: string | null | undefined) => {
  const t = (v ?? "").trim();
  return t === "" ? null : t;
};
/** Razzle may send a date or an instant; the reports compare bare dates as strings. */
const day = (v: string | null | undefined) => (/^\d{4}-\d{2}-\d{2}/.test(v ?? "") ? v!.slice(0, 10) : null);
const num = (v: number | null | undefined) => (v === null || v === undefined || !Number.isFinite(Number(v)) ? null : Number(v));

export type Mapped = { rows: FeedLineRow[]; unknown: Record<string, number>; lineCount: number };

/**
 * `canceledInUpload` holds the CGs the last RFMS export called CANCELED ORDER.
 * Razzle knows some cancellations and RFMS knew others, and neither list holds
 * the whole of the other, so an order is canceled when either says so.
 */
export function mapOrders(orders: FeedOrder[], canceledInUpload: ReadonlySet<string>): Mapped {
  const rows: FeedLineRow[] = [];
  const unknown: Record<string, number> = {};
  let lineCount = 0;

  for (const o of orders) {
    const jobType =
      o.cancelled || canceledInUpload.has(o.doc) ? "CANCELED ORDER" : o.on_hold ? "HOLD ORDER" : "RETAIL";
    for (const l of o.lines) {
      lineCount++;
      const status = STATUS[l.status ?? ""];
      if (!status) {
        // Never guessed: status drives every report. Counted, and said out loud.
        const name = l.status || "blank";
        unknown[name] = (unknown[name] ?? 0) + 1;
        continue;
      }
      rows.push({
        invoice_num: o.doc,
        line_num: l.n,
        line_status: status,
        pc: text(l.pc),
        line_class: classifyPC(l.pc),
        cust_name: text(o.customer),
        ship_city: text(o.city),
        ship_state: text(o.state),
        salesperson: text(o.salesperson),
        job_type: jobType,
        order_date: day(o.order_date),
        install_date: day(l.install),
        measure_date: day(o.measure_date),
        style_item: text(l.style),
        color_desc: text(l.color),
        supplier: text(l.supplier),
        uom: text(l.uom),
        qty: num(l.qty),
        line_total: num(l.total),
      });
    }
  }
  return { rows, unknown, lineCount };
}

/**
 * Why a pull must not replace the one showing, or null when it may. A short
 * answer from a feed looks exactly like a quiet business, so it is refused.
 */
export function refusal(next: { orders: number; rows: number; lines: number; expected: number }, last: { orders: number | null; lines: number | null }): string | null {
  if (next.orders === 0 || next.rows === 0) return "Razzle sent no orders.";
  if (next.orders < next.expected * 0.99) {
    return `Razzle said it has ${next.expected} orders but sent ${next.orders}.`;
  }
  const dropped = next.lines - next.rows;
  if (dropped > next.lines * 0.01) return `${dropped} lines carry a status these reports don't know.`;
  if (last.orders && next.orders < last.orders * 0.8) {
    return `Razzle sent ${next.orders} orders, down from ${last.orders} last time.`;
  }
  if (last.lines && next.rows < last.lines * 0.8) {
    return `Razzle sent ${next.rows} lines, down from ${last.lines} last time.`;
  }
  return null;
}

/** First day the pull covers: a full year back from this month, so year over year and phased jobs both fit. */
export function feedStart(today: string): string {
  const [y, m] = today.split("-").map(Number);
  return `${y - 1}-${String(m).padStart(2, "0")}-01`;
}
