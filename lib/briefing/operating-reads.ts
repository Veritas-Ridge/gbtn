// Turns a connected system's snapshot into the briefing's one operating shape.
// Pure. Only full months are compared: a month still running always looks slow.

import type { Snapshot, HoursSnapshot, JobsSnapshot, LeadsSnapshot } from "@/lib/operating/snapshots";
import { money, percent } from "@/lib/financials/metrics";
import type { OperatingRead } from "./operating";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const label = (ym: string) => `${MONTHS[Number(ym.slice(5)) - 1]} ${ym.slice(0, 4)}`;
const n0 = (v: number) => Math.round(v).toLocaleString("en-US");
const count = (v: number, one: string, many = `${one}s`) => `${n0(v)} ${v === 1 ? one : many}`;
const sum = <T,>(rows: T[], f: (r: T) => number) => rows.reduce((t, r) => t + f(r), 0);
const change = (now: number, then: number) => (then > 0 ? ((now - then) / then) * 100 : null);

/** Below this a month's hours are people still starting to log time, not the firm's output. */
const MIN_HOURS = 40;

/** `name` is the system's own name. `revenue` is the books' revenue by month, "2026-11" to dollars. */
export function readSnapshot(name: string, s: Snapshot, asOf: string | null, revenue: Map<string, number>, thisMonth: string): OperatingRead | null {
  if (s.kind === "hours") return readHours(s, asOf, revenue, thisMonth);
  return s.kind === "jobs" ? readJobs(name, s, asOf, revenue, thisMonth) : readLeads(name, s, asOf, thisMonth);
}

function readHours(s: HoursSnapshot, asOf: string | null, revenue: Map<string, number>, thisMonth: string): OperatingRead | null {
  const full = s.months.filter((m) => m.ym < thisMonth);
  const first = full.findIndex((m) => m.hours > 0);
  const months = first < 0 ? [] : full.slice(first);
  const last = months.at(-1);
  if (!last) return null;
  const before = months.slice(-4, -1);
  const share = last.hours > 0 ? (last.billable / last.hours) * 100 : null;
  const beforeHours = sum(before, (m) => m.hours);
  const beforeShare = beforeHours > 0 ? (sum(before, (m) => m.billable) / beforeHours) * 100 : null;
  const vsBefore = before.length === 3 ? change(last.hours, beforeHours / 3) : null;
  const priced = months.filter((m) => m.billable >= MIN_HOURS && (revenue.get(m.ym) ?? 0) > 0).at(-1);
  const perHour = priced ? revenue.get(priced.ym)! / priced.billable : null;

  const reads = [`The team logged ${n0(last.hours)} hours in ${label(last.ym)}${share == null ? "" : `, ${percent(share, 0)} of them billable`}.`];
  if (vsBefore != null && Math.abs(vsBefore) >= 5) {
    reads.push(`That's ${vsBefore > 0 ? "up" : "down"} ${Math.abs(vsBefore).toFixed(0)}% on the average of the three months before.`);
  }
  if (share != null && beforeShare != null && before.length === 3 && Math.abs(share - beforeShare) >= 5) {
    reads.push(`The billable share is ${share > beforeShare ? "up" : "down"} from ${percent(beforeShare, 0)} over the three months before.`);
  }
  if (perHour != null && priced) reads.push(`The books show about ${money(perHour)} of revenue for each billable hour logged in ${label(priced.ym)}.`);

  return {
    source: "Clockify hours",
    asOf,
    signals: [
      {
        label: "Billable share of hours",
        value: share == null ? "Not available" : percent(share, 0),
        sub: `${label(last.ym)}: ${n0(last.billable)} of ${n0(last.hours)} hours`,
        tone: "plain",
      },
      {
        label: "Hours logged",
        value: n0(last.hours),
        sub: `${count(last.people, "person", "people")} on ${count(last.projects, "project")}${before.length === 3 ? `. Three months before averaged ${n0(beforeHours / 3)}` : ""}`,
        tone: "plain",
      },
      {
        label: "Revenue per billable hour",
        value: perHour == null ? "Not available" : money(perHour),
        sub: priced ? `${label(priced.ym)} revenue over hours logged` : undefined,
        tone: "plain",
      },
    ],
    reads,
    facts: [
      `As of ${asOf ?? "n/a"}. Only full months are given.`,
      `${label(last.ym)}: ${n0(last.hours)} hours logged by ${count(last.people, "person", "people")} on ${count(last.projects, "project")}, ${share == null ? "n/a" : percent(share, 0)} billable.`,
      before.length === 3
        ? `The three months before averaged ${n0(beforeHours / 3)} hours a month, ${beforeShare == null ? "n/a" : percent(beforeShare, 0)} billable.`
        : "There aren't three earlier months to compare with.",
      priced && perHour != null
        ? `${label(priced.ym)} revenue in the books divided by billable hours logged that month: ${money(perHour)}. This isn't a billing rate: work is often invoiced after the month it's done, and time nobody logged pushes it up.`
        : "Revenue per billable hour is not available.",
      "Hours only count time people logged. A low month can mean missing timesheets as easily as less work. Capacity isn't known, so don't call anyone idle or overloaded.",
    ],
    orders: null,
    chart: {
      title: "Hours logged",
      caption: "is the team's time billable?",
      unit: "hours",
      stacked: true,
      series: [{ key: "a", name: "Billable" }, { key: "b", name: "Not billable" }],
      rows: months.map((m) => ({ label: label(m.ym), a: Math.round(m.billable), b: Math.round(m.hours - m.billable) })),
      note: "Only time people logged in Clockify. Full months only.",
    },
  };
}

function readJobs(name: string, s: JobsSnapshot, asOf: string | null, revenue: Map<string, number>, thisMonth: string): OperatingRead | null {
  const full = s.months.filter((m) => m.ym < thisMonth);
  const first = full.findIndex((m) => m.quotes > 0 || m.completed > 0);
  const months = first < 0 ? [] : full.slice(first);
  const last = months.at(-1);
  if (!last) return null;
  const recent = months.slice(-3);
  const span = recent.length === 1 ? label(last.ym) : `${label(recent[0].ym)} to ${label(last.ym)}`;
  const quotes = sum(recent, (m) => m.quotes);
  const won = sum(recent, (m) => m.won);
  const winRate = quotes > 0 ? (won / quotes) * 100 : null;
  const booked = revenue.get(last.ym);

  const reads = [`Crews finished ${count(last.completed, "job")} worth ${money(last.completedValue)} in ${label(last.ym)}.`];
  if (winRate != null) reads.push(`Of ${count(quotes, "quote")} written ${recent.length === 1 ? "in" : "from"} ${span}, ${percent(winRate, 0)} have been won so far.`);
  if (s.waiting.count > 0) reads.push(`${count(s.waiting.count, "quote")} worth ${money(s.waiting.value)} ${s.waiting.count === 1 ? "is" : "are"} still waiting on a customer.`);

  return {
    source: name,
    asOf,
    signals: [
      { label: "Quotes won", value: winRate == null ? "Not available" : percent(winRate, 0), sub: winRate == null ? undefined : `${n0(won)} of ${n0(quotes)}, ${span}`, tone: "plain" },
      { label: "Open jobs", value: money(s.open.value), sub: `${count(s.open.count, "job")} not finished yet`, tone: "plain" },
      { label: "Quotes waiting", value: money(s.waiting.value), sub: `${count(s.waiting.count, "quote")} with customers`, tone: "plain" },
    ],
    reads,
    facts: [
      `As of ${asOf ?? "n/a"}. Monthly figures cover full months only.`,
      `${label(last.ym)}: ${count(last.completed, "job")} finished, worth ${money(last.completedValue)}${booked == null ? "" : `, against ${money(booked)} of revenue in the books. The two differ because work is invoiced at other times`}.`,
      winRate == null ? "Win rate is not available." : `Quotes written ${span}: ${n0(quotes)} worth ${money(sum(recent, (m) => m.quoted))}; ${n0(won)} won so far, worth ${money(sum(recent, (m) => m.wonValue))}. Newer quotes may still be won.`,
      `Quotes waiting on a customer: ${n0(s.waiting.count)} worth ${money(s.waiting.value)}.`,
      `Open jobs: ${n0(s.open.count)} worth ${money(s.open.value)}. Repeating contracts are counted at the total ${name} shows for them.`,
    ],
    orders: null,
    chart: {
      title: "Quoted, won and finished",
      caption: "is enough work coming in behind what's going out?",
      unit: "money",
      stacked: false,
      series: [{ key: "a", name: "Quoted" }, { key: "b", name: "Won so far" }, { key: "c", name: "Finished" }],
      rows: months.map((m) => ({ label: label(m.ym), a: m.quoted, b: m.wonValue, c: m.completedValue })),
      note: "Quoted and won are by the month the quote was written, so recent months can still rise. Finished is by the day the job was completed.",
    },
  };
}

function readLeads(name: string, s: LeadsSnapshot, asOf: string | null, thisMonth: string): OperatingRead | null {
  const full = s.months.filter((m) => m.ym < thisMonth);
  const first = full.findIndex((m) => m.leads > 0);
  const months = first < 0 ? [] : full.slice(first);
  const last = months.at(-1);
  if (!last) return null;
  const recent = months.slice(-3);
  const span = recent.length === 1 ? label(last.ym) : `${label(recent[0].ym)} to ${label(last.ym)}`;
  const leads = sum(recent, (m) => m.leads);
  const won = sum(recent, (m) => m.won);
  const lost = sum(recent, (m) => m.lost);
  const winRate = leads > 0 ? (won / leads) * 100 : null;

  const reads = [`${count(last.leads, "opportunity", "opportunities")} came in during ${label(last.ym)}.`];
  if (winRate != null) reads.push(`Of the ${n0(leads)} from ${span}, ${percent(winRate, 0)} are marked won so far.`);
  if (s.open.count > 0) reads.push(`${count(s.open.count, "opportunity is", "opportunities are")} still open, worth ${money(s.open.value)}.`);

  return {
    source: name,
    asOf,
    signals: [
      { label: "New opportunities", value: n0(last.leads), sub: label(last.ym), tone: "plain" },
      { label: "Won so far", value: winRate == null ? "Not available" : percent(winRate, 0), sub: winRate == null ? undefined : `${n0(won)} of ${n0(leads)}, ${span}`, tone: "plain" },
      { label: "Open pipeline", value: money(s.open.value), sub: `${count(s.open.count, "opportunity", "opportunities")} from the last 13 months`, tone: "plain" },
    ],
    reads,
    facts: [
      `As of ${asOf ?? "n/a"}. Monthly figures cover full months only.`,
      `${label(last.ym)}: ${count(last.leads, "new opportunity", "new opportunities")}.`,
      winRate == null
        ? "Win rate is not available."
        : `Opportunities created ${span}: ${n0(leads)}. Marked won so far: ${n0(won)}, worth ${money(sum(recent, (m) => m.wonValue))}. Lost or abandoned: ${n0(lost)}. Newer ones may still close.`,
      `Still open from the last 13 months: ${n0(s.open.count)}, worth ${money(s.open.value)}.`,
      "These are only as good as the pipeline is kept. Many open and few marked won or lost usually means nobody is updating it, not that nothing closed.",
    ],
    orders: null,
    chart: {
      title: "Opportunities in, won and lost",
      caption: "is lead flow steady and is it closing?",
      unit: "count",
      stacked: false,
      series: [{ key: "a", name: "New" }, { key: "b", name: "Won so far" }, { key: "c", name: "Lost" }],
      rows: months.map((m) => ({ label: label(m.ym), a: m.leads, b: m.won, c: m.lost })),
      note: "By the month the opportunity was created, so recent months can still change.",
    },
  };
}
