// What a client's operating system adds to the CFO Briefing, whatever that
// system is. The books are the same shape for every client; operations are not
// (Floor Daddy sells and installs flooring, an engineering firm bills hours), so
// each system gets its own adapter in ./sources.ts and hands back this one shape.
// The page and the AI prompt read only this, never a vendor's own tables.
//
// Pure (no server imports), because the briefing's client component uses it.

import type { Tone } from "@/lib/financials/scoreboard";
import { money, percent } from "@/lib/financials/metrics";
import type { BridgeReport } from "./bridge";

export type OperatingSignal = { label: string; value: string; sub?: string; tone: Tone };

/** A plain bar chart by month, for a system with no charts of its own. */
export type OperatingChart = {
  title: string;
  caption: string;
  unit: "hours" | "money" | "count";
  stacked: boolean;
  series: { key: "a" | "b" | "c"; name: string }[];
  rows: { label: string; a: number; b: number; c?: number }[];
  note: string;
};

export type OperatingRead = {
  /** Where the numbers come from, in the client's words: "RFMS orders". */
  source: string;
  /** How fresh the operating numbers are, ready to print. */
  asOf: string | null;
  signals: OperatingSignal[];
  /** Plain sentences for the read that shows when there is no AI one. */
  reads: string[];
  /** The only operating figures the AI is allowed to use. */
  facts: string[];
  /** True leaves this system out of anything sent to AI. The page still shows it. */
  noAi?: boolean;
  /** Set only by an order based system: draws the sold, installed and backlog charts. */
  orders: BridgeReport | null;
  chart: OperatingChart | null;
};

const short = (label: string) => label.split(" ")[0];
const m = (v: number | null | undefined) => (v == null ? "n/a" : money(v));
const share = (v: number) => percent(v * 100, 0);

/** An order based business: work is sold, scheduled, then installed. */
export function readOrders(r: BridgeReport, source: string, asOf: string | null): OperatingRead {
  const { latest, bookToBill: btb, coverageMonths: cover, depositCoverage: dep } = r;

  const reads: string[] = [];
  if (btb != null) {
    reads.push(
      btb >= 1.05
        ? `You're selling faster than you're installing. Book to bill of ${btb.toFixed(2)} means backlog is building.`
        : btb <= 0.95
          ? `You're installing faster than you're selling. Book to bill of ${btb.toFixed(2)} means backlog is drawing down, so watch intake.`
          : `Sold and installed work are roughly in balance (book to bill ${btb.toFixed(2)}).`
    );
  }
  if (r.backlog > 0 && cover != null) {
    reads.push(
      `Installs scheduled after ${asOf ?? "the snapshot"} total ${money(r.backlog)}, about ${cover.toFixed(1)} month${cover >= 1.5 ? "s" : ""} of revenue already sold.`
    );
  }
  if (dep != null) {
    reads.push(
      dep >= 1
        ? `Customer deposits cover ${share(dep)} of that backlog, so the pipeline is fully cash funded.`
        : `Customer deposits cover ${share(dep)} of that backlog. The rest is financed until it installs.`
    );
  }

  return {
    source,
    asOf,
    signals: [
      {
        label: "Book to bill",
        value: btb != null ? btb.toFixed(2) : "Not available",
        sub: latest ? `${short(latest.label)}: sold ${money(latest.booked)}, installed ${money(latest.installed)}` : undefined,
        tone: btb != null && btb >= 1.05 ? "good" : "plain",
      },
      {
        label: "Backlog (sold, not installed)",
        value: money(r.backlog),
        sub: cover != null ? `${cover.toFixed(1)} months of revenue` : undefined,
        tone: "plain",
      },
      {
        label: "Deposit coverage of backlog",
        value: dep != null ? share(dep) : "Not available",
        sub: latest?.deposits != null ? `${money(latest.deposits)} on deposit` : undefined,
        tone: dep == null ? "plain" : dep >= 1 ? "good" : "watch",
      },
    ],
    reads,
    facts: [
      `As of ${asOf ?? "n/a"}, which runs ahead of the closed books.`,
      `Latest closed month sold ${m(latest?.booked)}, installed ${m(latest?.installed)}; book to bill ${btb?.toFixed(2) ?? "n/a"}.`,
      `Backlog (sold, not yet installed): ${m(r.backlog)}, about ${cover?.toFixed(1) ?? "n/a"} months of revenue.`,
      `Customer deposits ${m(latest?.deposits)} cover ${dep == null ? "n/a" : share(dep)} of the backlog. Work in progress on the balance sheet: ${m(latest?.cwip)}.`,
    ],
    orders: r,
    chart: null,
  };
}
