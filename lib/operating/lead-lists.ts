// How leads are handled in a client's CRM, and which became Jobber quotes, for a
// client that turned the lead lists on. Emails and phone numbers are used here to
// match one person across the two systems and are never part of what is returned.
//
// Pure (no server imports).

import { percent } from "@/lib/financials/metrics";
import type { Tile } from "@/lib/financials/scoreboard";
import { phoenixDate, phoenixMonth, windowMonths } from "./snapshots";

export type LeadRecord = {
  id: string;
  contactId: string | null;
  name: string | null;
  email: string | null;
  phone: string | null;
  source: string | null;
  pipelineId: string | null;
  stageId: string | null;
  assigned: boolean;
  status: "open" | "won" | "lost";
  value: number;
  createdAt: string;
  /** The last thing the CRM recorded on it: an action, or a new stage or status. */
  activeAt: string;
  /** When it last changed stage, if the CRM says. */
  stageAt: string | null;
};
export type Pipeline = { id: string; name: string; stages: { id: string; name: string }[] };
export type JobberQuote = { number: string; status: "waiting" | "won" | "lost"; total: number; created: string; name: string | null; emails: string[]; phones: string[] };

export type StageRow = { pipeline: string; stage: string; open: number; value: number; quiet: number };
/** `recent` is leads that came in once Jobber was in use, the only ones a quote rate is fair to. */
export type SourceRow = { name: string; leads: number; recent: number; recentQuoted: number; quotes: number; won: number; wonValue: number };
export type LeadLine = { name: string | null; source: string | null; stage: string | null; created: string; active: string; assigned: boolean };
export type WonLine = { quote: string; name: string | null; total: number; stage: string | null };

export type LeadLists = {
  since: string;
  asOf: string;
  leads: number;
  people: number;
  won: number;
  lost: number;
  open: { count: number; unassigned: number; neverMoved: number | null; quiet: number; noValue: number };
  stages: StageRow[];
  sources: SourceRow[];
  /** People from the last 60 days with no quote found: those furthest along first, then newest. */
  chase: LeadLine[];
  chaseTotal: number;
  /** People left out of `chase` because their stage says they're finished with. Missing on lists saved before this was added. */
  chaseSkipped?: number;
  /** Null when there was no Jobber to match. `bridgeNote` says why. */
  bridge: { from: string; quotes: number; matched: number; by: { email: number; phone: number; name: number }; won: number; wonMatched: number; stillOpen: WonLine[]; stillOpenTotal: number; stillOpenValue: number } | null;
  bridgeNote: string | null;
  missing: string[];
};

export const QUIET_DAYS = 30;
const CHASE_DAYS = 60;
const MAX_LINES = 100;
const MAX_SOURCES = 15;
const DAY = 86_400_000;
const NO_SOURCE = "No source recorded";

// Teams often park a lead in a stage like "Not qualified" and never close it, so
// the stage has to be read by name. A name neither pattern knows stays on the list.
const FINISHED = /\b(not|un|dis|non)[\s-]*qualified\b|\bnot (moving forward|interested|a fit)\b|\b(lost|dead|spam|junk|duplicate|won|signed|cancell?ed|do not (call|contact))\b|\b(project|service|job|work)s? completed?\b/i;
/** Someone is waiting on a visit, a design or a price. */
const WAITING = /\b(appointment|estimate|confirmation|design|quote|proposal|consultation)s?\b|\bcontract sent\b/i;

const cleanEmail = (v: string | null) => (v && v.includes("@") ? v.trim().toLowerCase() : null);
/** Ten digits, or null. Short and all-same-digit numbers belong to nobody. */
const cleanPhone = (v: string | null) => {
  const d = (v ?? "").replace(/\D/g, "").slice(-10);
  return d.length === 10 && !/^(\d)\1+$/.test(d) ? d : null;
};
/** A first and last name at least: one word would match strangers. */
const cleanName = (v: string | null) => {
  const n = (v ?? "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  return n.includes(" ") ? n : null;
};
const personOf = (l: LeadRecord) => l.contactId ?? cleanEmail(l.email) ?? cleanPhone(l.phone) ?? l.id;

function index(leads: LeadRecord[], key: (l: LeadRecord) => string | null) {
  const by = new Map<string, LeadRecord[]>();
  for (const l of leads) {
    const k = key(l);
    if (k) by.set(k, [...(by.get(k) ?? []), l]);
  }
  return by;
}

/** The lead a quote came from: the newest one on or before it, else the first after. */
function leadFor(quote: JobberQuote, found: LeadRecord[]): LeadRecord {
  const sorted = [...found].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  return sorted.filter((l) => phoenixDate(l.createdAt) <= quote.created).at(-1) ?? sorted[0];
}

function match(leads: LeadRecord[], quotes: JobberQuote[]) {
  const emails = index(leads, (l) => cleanEmail(l.email));
  const phones = index(leads, (l) => cleanPhone(l.phone));
  const names = index(leads, (l) => cleanName(l.name));
  const by = { email: 0, phone: 0, name: 0 };
  const quotesOf = new Map<string, JobberQuote[]>();
  let matched = 0;
  for (const q of quotes) {
    const look = (values: (string | null)[], map: Map<string, LeadRecord[]>) => values.flatMap((v) => (v ? (map.get(v) ?? []) : []));
    let how: keyof typeof by = "email";
    let found = look(q.emails.map(cleanEmail), emails);
    if (!found.length) {
      how = "phone";
      found = look(q.phones.map(cleanPhone), phones);
    }
    if (!found.length) {
      how = "name";
      found = look([cleanName(q.name)], names);
      // Two people with one name: no way to tell which, so neither.
      if (new Set(found.map(personOf)).size > 1) found = [];
    }
    if (!found.length) continue;
    matched++;
    by[how]++;
    const lead = leadFor(q, found);
    quotesOf.set(lead.id, [...(quotesOf.get(lead.id) ?? []), q]);
  }
  return { quotesOf, matched, by };
}

export function buildLeadLists(all: LeadRecord[], pipelines: Pipeline[], quotes: JobberQuote[] | null, bridgeNote: string | null, now: number, missing: string[]): LeadLists {
  const months = windowMonths(now);
  const leads = all.filter((l) => phoenixMonth(l.createdAt) >= months[0]);
  const stageName = new Map(pipelines.flatMap((p) => p.stages.map((s) => [s.id, { pipeline: p.name, stage: s.name }] as const)));
  const order = new Map(pipelines.flatMap((p) => p.stages.map((s) => s.id)).map((id, i) => [id, i]));
  const isQuiet = (l: LeadRecord) => now - Date.parse(l.activeAt) > QUIET_DAYS * DAY;
  const open = leads.filter((l) => l.status === "open");

  const byStage = new Map<string, LeadRecord[]>();
  for (const l of open) byStage.set(l.stageId ?? "", [...(byStage.get(l.stageId ?? "") ?? []), l]);
  const stages: StageRow[] = [...byStage]
    .sort(([a], [b]) => (order.get(a) ?? 9999) - (order.get(b) ?? 9999))
    .map(([id, rows]) => ({
      pipeline: stageName.get(id)?.pipeline ?? "Unknown pipeline",
      stage: stageName.get(id)?.stage ?? "Unknown stage",
      open: rows.length,
      value: rows.reduce((t, l) => t + l.value, 0),
      quiet: rows.filter(isQuiet).length,
    }));

  const real = quotes?.length ? quotes : null;
  const from = real ? real.map((q) => q.created).sort()[0] : null;
  const m = real ? match(leads, real) : null;
  const quotesFor = (l: LeadRecord) => m?.quotesOf.get(l.id) ?? [];
  // A person can have several leads, and one quote answers all of them.
  const quotedPeople = new Set(leads.filter((l) => quotesFor(l).length).map(personOf));

  const bySource = new Map<string, { name: string; rows: LeadRecord[] }>();
  for (const l of leads) {
    const name = l.source ?? NO_SOURCE;
    const have = bySource.get(name.toLowerCase());
    if (have) have.rows.push(l);
    else bySource.set(name.toLowerCase(), { name, rows: [l] });
  }
  const sourceRow = (name: string, rows: LeadRecord[]): SourceRow => {
    const recent = from ? rows.filter((l) => phoenixDate(l.createdAt) >= from) : [];
    const theirs = rows.flatMap(quotesFor);
    const won = theirs.filter((q) => q.status === "won");
    return {
      name,
      leads: rows.length,
      recent: recent.length,
      recentQuoted: recent.filter((l) => quotedPeople.has(personOf(l))).length,
      quotes: theirs.length,
      won: won.length,
      wonValue: won.reduce((t, q) => t + q.total, 0),
    };
  };
  const ranked = [...bySource.values()].sort((a, b) => b.rows.length - a.rows.length);
  const sources = ranked.slice(0, MAX_SOURCES).map((s) => sourceRow(s.name, s.rows));
  const rest = ranked.slice(MAX_SOURCES);
  if (rest.length) sources.push(sourceRow(`${rest.length} smaller sources`, rest.flatMap((s) => s.rows)));

  const stageOf = (l: LeadRecord) => stageName.get(l.stageId ?? "")?.stage ?? "";
  const recent = open.filter((l) => now - Date.parse(l.createdAt) <= CHASE_DAYS * DAY && !quotedPeople.has(personOf(l)));
  const finished = new Set(recent.filter((l) => FINISHED.test(stageOf(l))).map(personOf));
  // One line a person, though they can be in two pipelines. Finished in one means finished.
  const people = new Map<string, LeadRecord>();
  const first = (l: LeadRecord) => (WAITING.test(stageOf(l)) ? 0 : 1);
  for (const l of recent.filter((l) => !finished.has(personOf(l))).sort((a, b) => first(a) - first(b) || b.createdAt.localeCompare(a.createdAt))) {
    if (!people.has(personOf(l))) people.set(personOf(l), l);
  }
  const chase = [...people.values()];
  const stillOpen = open
    .flatMap((l) => quotesFor(l).filter((q) => q.status === "won").map((q): WonLine => ({ quote: q.number, name: q.name, total: q.total, stage: stageName.get(l.stageId ?? "")?.stage ?? null })))
    .sort((a, b) => b.total - a.total);
  const won = real?.filter((q) => q.status === "won") ?? [];
  const wonMatched = leads.flatMap(quotesFor).filter((q) => q.status === "won").length;
  const knowsStages = leads.some((l) => l.stageAt);

  return {
    since: `${months[0]}-01`,
    asOf: phoenixDate(now),
    leads: leads.length,
    people: new Set(leads.map(personOf)).size,
    won: leads.filter((l) => l.status === "won").length,
    lost: leads.filter((l) => l.status === "lost").length,
    open: {
      count: open.length,
      unassigned: open.filter((l) => !l.assigned).length,
      // A few minutes' grace: automations place a new lead in its first stage.
      neverMoved: knowsStages ? open.filter((l) => !l.stageAt || Date.parse(l.stageAt) - Date.parse(l.createdAt) < 10 * 60_000).length : null,
      quiet: open.filter(isQuiet).length,
      noValue: open.filter((l) => l.value <= 0).length,
    },
    stages,
    sources,
    chase: chase.slice(0, MAX_LINES).map((l) => ({ name: l.name, source: l.source, stage: stageName.get(l.stageId ?? "")?.stage ?? null, created: phoenixDate(l.createdAt), active: phoenixDate(l.activeAt), assigned: l.assigned })),
    chaseTotal: chase.length,
    chaseSkipped: finished.size,
    bridge: real && m && from
      ? { from, quotes: real.length, matched: m.matched, by: m.by, won: won.length, wonMatched, stillOpen: stillOpen.slice(0, MAX_LINES), stillOpenTotal: stillOpen.length, stillOpenValue: stillOpen.reduce((t, q) => t + q.total, 0) }
      : null,
    bridgeNote: real ? null : (bridgeNote ?? "Jobber has no quotes from this period to match."),
    missing,
  };
}

const n0 = (v: number) => v.toLocaleString("en-US");

export function leadTiles(l: LeadLists): Tile[] {
  const share = (n: number) => (l.open.count ? `${percent((n / l.open.count) * 100, 0)} of open leads` : "No open leads");
  const recent = l.sources.reduce((t, s) => t + s.recent, 0);
  const quoted = l.sources.reduce((t, s) => t + s.recentQuoted, 0);
  return [
    { label: "Leads", value: n0(l.leads), note: null, tone: "plain", sub: `${n0(l.people)} people, last 13 months` },
    { label: `Quiet for ${QUIET_DAYS} days`, value: n0(l.open.quiet), note: null, tone: "plain", sub: share(l.open.quiet) },
    { label: "No owner", value: n0(l.open.unassigned), note: null, tone: "plain", sub: share(l.open.unassigned) },
    l.bridge
      ? { label: "Got a quote", value: recent ? percent((quoted / recent) * 100, 0) : "Not available", note: null, tone: "plain", sub: `${n0(quoted)} of ${n0(recent)} leads since Jobber started` }
      : { label: "Marked won", value: n0(l.won), note: null, tone: "plain", sub: `${n0(l.lost)} marked lost` },
  ];
}

