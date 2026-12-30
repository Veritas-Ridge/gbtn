// Jobber's quotes and jobs as lists to work from, for a client that turned them
// on. Unlike snapshots.ts this holds customer and salesperson names, so it is kept
// apart from the monthly totals and never goes to the briefing or its AI prompt.
//
// Pure (no server imports).

import { money } from "@/lib/financials/metrics";
import type { Tile } from "@/lib/financials/scoreboard";

export type QuoteLine = {
  number: string;
  status: "waiting" | "changes" | "approved" | "converted" | "lost";
  total: number;
  /** Arizona dates, "2026-12-30". */
  created: string;
  salesperson: string | null;
  /** Null once a quote is lost or has a job: nobody has to call them. */
  customer: string | null;
  title: string | null;
  url: string | null;
};

export type JobLine = {
  number: string;
  finished: string | null;
  start: string | null;
  total: number;
  /** Null when Jobber didn't say. */
  unbilled: number | null;
  salesperson: string | null;
  customer: string | null;
  title: string | null;
  url: string | null;
};

export type JobLists = {
  /** First day of the window the salesperson table covers. */
  since: string;
  quotes: QuoteLine[];
  /** Open jobs, and finished ones with something left to bill. */
  jobs: JobLine[];
  /** What this Jobber account or app wouldn't share, in plain words. */
  missing: string[];
  /** False when Jobber didn't say what's billed, so nothing can be said about it. */
  billing: boolean;
};

export type RepRow = { name: string; quotes: number; quoted: number; won: number; wonValue: number; winRate: number | null; waiting: number };

const DAY = 86_400_000;
export const ageDays = (from: string, today: string): number => Math.max(0, Math.round((Date.parse(today) - Date.parse(from)) / DAY));
const byTotal = (a: { total: number }, b: { total: number }) => b.total - a.total;
const sum = <T,>(rows: T[], f: (r: T) => number) => rows.reduce((t, r) => t + f(r), 0);
const count = (n: number, one: string) => `${n.toLocaleString("en-US")} ${one}${n === 1 ? "" : "s"}`;

export function jobListsView(l: JobLists) {
  const chase = l.quotes.filter((q) => q.status === "waiting" || q.status === "changes").sort(byTotal);
  const unscheduled = l.quotes.filter((q) => q.status === "approved").sort(byTotal);
  const open = l.jobs.filter((j) => !j.finished).sort(byTotal);
  const toBill = l.jobs.filter((j) => j.finished).sort((a, b) => (b.unbilled ?? 0) - (a.unbilled ?? 0));

  const reps = new Map<string, QuoteLine[]>();
  for (const q of l.quotes) {
    if (q.created < l.since) continue;
    const name = q.salesperson ?? "No salesperson set";
    reps.set(name, [...(reps.get(name) ?? []), q]);
  }
  const bySalesperson: RepRow[] = [...reps].map(([name, quotes]) => {
    const won = quotes.filter((q) => q.status === "approved" || q.status === "converted");
    const lost = quotes.filter((q) => q.status === "lost").length;
    return {
      name,
      quotes: quotes.length,
      quoted: sum(quotes, (q) => q.total),
      won: won.length,
      wonValue: sum(won, (q) => q.total),
      winRate: won.length + lost ? (won.length / (won.length + lost)) * 100 : null,
      waiting: quotes.length - won.length - lost,
    };
  }).sort((a, b) => b.wonValue - a.wonValue || b.quoted - a.quoted);

  const tiles: Tile[] = [
    { label: "Quotes to chase", value: money(sum(chase, (q) => q.total)), note: null, tone: "plain", sub: count(chase.length, "quote") },
    { label: "Won, no job yet", value: money(sum(unscheduled, (q) => q.total)), note: null, tone: "plain", sub: count(unscheduled.length, "quote") },
    { label: "Open jobs", value: money(sum(open, (j) => j.total)), note: null, tone: "plain", sub: count(open.length, "job") },
    l.billing
      ? { label: "Finished, left to bill", value: money(sum(toBill, (j) => j.unbilled ?? 0)), note: null, tone: "plain", sub: count(toBill.length, "job") }
      : { label: "Finished, left to bill", value: "Not available", note: null, tone: "plain", sub: "Jobber didn't share it" },
  ];
  return { tiles, chase, unscheduled, open, toBill, bySalesperson };
}
