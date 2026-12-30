// The pipeline page's numbers, from a CRM's monthly totals. Pure.

import type { OperatingChart } from "@/lib/briefing/operating";
import { money, percent } from "@/lib/financials/metrics";
import type { Tile } from "@/lib/financials/scoreboard";
import type { LeadsMonth, LeadsSnapshot } from "./snapshots";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const label = (ym: string) => `${MONTHS[Number(ym.slice(5)) - 1]} ${ym.slice(0, 4)}`;
const n0 = (v: number) => Math.round(v).toLocaleString("en-US");
const sum = (rows: LeadsMonth[], f: (r: LeadsMonth) => number) => rows.reduce((t, r) => t + f(r), 0);

export type PipelineView = { tiles: Tile[]; chart: OperatingChart; note: string | null };

/** Null when nothing has come in yet. `thisMonth` is the month it was read, "2026-12". */
export function pipelineView(s: LeadsSnapshot, thisMonth: string): PipelineView | null {
  const first = s.months.findIndex((m) => m.leads > 0);
  if (first < 0) return null;
  const months = s.months.slice(first);
  const now = months.find((m) => m.ym === thisMonth);
  const full = months.filter((m) => m.ym < thisMonth);
  const last = full.at(-1);
  // The last three full months, or this one when it's all there is.
  const recent = full.length ? full.slice(-3) : months;
  const span = recent.length === 1 ? label(recent[0].ym) : `${label(recent[0].ym)} to ${label(recent.at(-1)!.ym)}`;
  const leads = sum(recent, (m) => m.leads);
  const won = sum(recent, (m) => m.won);
  const settled = sum(months, (m) => m.won + m.lost);

  return {
    tiles: [
      { label: "New this month", value: n0(now?.leads ?? 0), note: null, tone: "plain", sub: last ? `${n0(last.leads)} in ${label(last.ym)}` : `${label(thisMonth)} so far` },
      { label: "Win rate so far", value: leads ? percent((won / leads) * 100, 0) : "Not available", note: null, tone: "plain", sub: leads ? `${n0(won)} of ${n0(leads)}, ${span}` : `Nothing came in ${span}` },
      { label: "Open pipeline", value: money(s.open.value), note: null, tone: "plain", sub: `${n0(s.open.count)} open from the last 13 months` },
    ],
    chart: {
      title: "Opportunities by month",
      caption: "is lead flow steady and is it closing?",
      unit: "count",
      stacked: false,
      series: [{ key: "a", name: "New" }, { key: "b", name: "Won so far" }, { key: "c", name: "Lost" }],
      rows: months.map((m) => ({ label: label(m.ym), a: m.leads, b: m.won, c: m.lost })),
      note: `By the month each opportunity was created, so recent months can still change. ${label(thisMonth)} isn't over yet.`,
    },
    note: settled === 0 ? "Nothing is marked won or lost yet, so the win rate reads as zero. It gets useful once your team closes out old opportunities." : null,
  };
}
