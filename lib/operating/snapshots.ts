// What a pull from an operating system leaves behind: totals by month and nothing
// else. No customer, project, job or staff names. (A client can turn on Jobber
// lists that do have names. They live apart, in job-lists.ts and migration 0054.)
//
// Pure (no server imports).

export type HoursMonth = { ym: string; hours: number; billable: number; people: number; projects: number };
export type HoursSnapshot = { kind: "hours"; records: number; months: HoursMonth[] };

export type JobsMonth = {
  ym: string;
  /** Quotes written this month, drafts left out, and how those same quotes have turned out so far. */
  quotes: number;
  quoted: number;
  won: number;
  wonValue: number;
  /** Jobs finished this month. */
  completed: number;
  completedValue: number;
};
export type JobsSnapshot = {
  kind: "jobs";
  records: number;
  months: JobsMonth[];
  open: { count: number; value: number };
  waiting: { count: number; value: number };
};

/** Leads by the month they came in, and how those same leads have turned out so far. */
export type LeadsMonth = { ym: string; leads: number; won: number; wonValue: number; lost: number };
export type LeadsSnapshot = {
  kind: "leads";
  records: number;
  months: LeadsMonth[];
  open: { count: number; value: number };
};

export type Snapshot = HoursSnapshot | JobsSnapshot | LeadsSnapshot;

/** Months of history a pull covers, counting the current one. */
export const WINDOW_MONTHS = 13;

const PHOENIX_OFFSET_MS = 7 * 3_600_000;
/** An instant's month in Arizona, which has no daylight saving. */
export const phoenixMonth = (at: string | number): string =>
  new Date(new Date(at).getTime() - PHOENIX_OFFSET_MS).toISOString().slice(0, 7);

/** An instant's date in Arizona, "2026-12-30". */
export const phoenixDate = (at: string | number): string => new Date(new Date(at).getTime() - PHOENIX_OFFSET_MS).toISOString().slice(0, 10);

/** The months a pull covers, oldest first, ending with the current one. */
export function windowMonths(now: number): string[] {
  const [y, m] = phoenixMonth(now).split("-").map(Number);
  return Array.from({ length: WINDOW_MONTHS }, (_, i) =>
    new Date(Date.UTC(y, m - WINDOW_MONTHS + i, 1)).toISOString().slice(0, 7)
  );
}

/** Midnight in Arizona on the first of the month, as an instant. */
export const monthStart = (ym: string): string => `${ym}-01T07:00:00Z`;

/**
 * Why a pull must not replace the last good one, or null when it may. A key that
 * lost access or a half answered pull looks like a business that stopped.
 */
export function refusal(next: Snapshot, prev: Snapshot | null): string | null {
  // A CRM can be connected before its first opportunity. That's an empty pipeline, not a fault.
  if (next.records === 0 && next.kind === "leads" && !prev?.records) return null;
  if (next.records === 0) return prev ? "It sent nothing this time, so the last good read is still showing." : "It's connected but has no activity in the last 13 months.";
  if (prev && prev.kind === next.kind && next.records < prev.records / 2) {
    return `It sent ${next.records} records, down from ${prev.records}, so the last good read is still showing.`;
  }
  return null;
}
