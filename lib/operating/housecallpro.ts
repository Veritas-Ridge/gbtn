import "server-only";
import { OperatingError } from "./clockify";
import { monthStart, phoenixMonth, windowMonths, type JobsSnapshot } from "./snapshots";

// Housecall Pro, read only: every call here is a GET. The owner makes an API key
// in Housecall Pro (their MAX plan, as far as public guides say) and pastes it.
//
// NOT YET RUN AGAINST A LIVE ACCOUNT. Housecall Pro's own docs don't open to
// automated reading, so the names below come from a public copy of its spec.
// Two things to check on the first real account: amounts are read as CENTS, and
// the status words are the ones listed here. An unknown status stops the read.

const API = "https://api.housecallpro.com";
const PAGE = 100;
const MAX_PAGES = 400;
const TIMEOUT_MS = 20_000;

async function get<T>(key: string, path: string, deadline: number): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    if (Date.now() > deadline) throw new OperatingError("Housecall Pro took too long. The next refresh will try again.");
    let res: Response;
    try {
      res = await fetch(`${API}${path}`, {
        headers: { authorization: `Token ${key}`, accept: "application/json" },
        cache: "no-store",
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch {
      if (attempt < 2) continue;
      throw new OperatingError("Housecall Pro did not answer.");
    }
    if ((res.status === 429 || res.status >= 500) && attempt < 5) {
      await new Promise((r) => setTimeout(r, Math.min(2000 * 2 ** attempt, 15_000)));
      continue;
    }
    if (res.status === 401) throw new OperatingError("Housecall Pro refused the key. Make a new one and paste it here.");
    if (res.status === 403) throw new OperatingError("Housecall Pro won't open its API for that key. API access may depend on the plan.");
    if (!res.ok) throw new OperatingError(`Housecall Pro answered with an error (${res.status}).`);
    return (await res.json()) as T;
  }
}

export async function housecallCompany(key: string): Promise<{ id: string | null; name: string | null }> {
  const d = await get<{ id?: string; name?: string }>(key, "/company", Date.now() + 40_000);
  return { id: d.id ?? null, name: d.name ?? null };
}

export type HcpJob = {
  id: string;
  work_status?: string | null;
  total_amount?: number | null;
  updated_at?: string | null;
  deleted_at?: string | null;
  work_timestamps?: { completed_at?: string | null } | null;
};
export type HcpEstimate = {
  id: string;
  created_at: string;
  updated_at?: string | null;
  work_status?: string | null;
  options?: { total_amount?: number | null; approval_status?: string | null; status?: string | null }[] | null;
};

const words = (v: string | null | undefined) => String(v ?? "").toLowerCase().replace(/_/g, " ").trim();
const dollars = (cents: number | null | undefined) => (Number(cents) || 0) / 100;

const JOB_DONE = new Set(["complete rated", "complete unrated", "completed", "complete"]);
const JOB_OPEN = new Set(["needs scheduling", "unscheduled", "scheduled", "in progress"]);
const GONE = new Set(["user canceled", "pro canceled", "canceled", "cancelled", "deleted"]);
const YES = new Set(["approved", "pro approved"]);
const NO = new Set(["declined", "pro declined", "expired"]);
const MAYBE = new Set(["", "awaiting response"]);

const unknown = (what: string, v: string) => new OperatingError(`Housecall Pro sent ${what} status this portal doesn't know: ${v.slice(0, 40)}.`);

/** Pure: turns Housecall Pro's records into totals by month. */
export function summarizeHousecall(jobs: HcpJob[], estimates: HcpEstimate[], now: number): JobsSnapshot {
  const by = new Map(
    windowMonths(now).map((ym) => [ym, { ym, quotes: 0, quoted: 0, won: 0, wonValue: 0, completed: 0, completedValue: 0 }])
  );
  const open = { count: 0, value: 0 };
  const waiting = { count: 0, value: 0 };

  for (const e of estimates) {
    if (GONE.has(words(e.work_status))) continue;
    // One estimate can offer several options. It counts once: at what was
    // approved, or at its largest option while nothing has been.
    const options = (e.options ?? []).filter((o) => !GONE.has(words(o.status)));
    if (options.length === 0) continue;
    for (const o of options) {
      const s = words(o.approval_status);
      if (!YES.has(s) && !NO.has(s) && !MAYBE.has(s)) throw unknown("an estimate", s);
    }
    const approved = options.filter((o) => YES.has(words(o.approval_status)));
    const value = approved.length ? approved.reduce((t, o) => t + dollars(o.total_amount), 0) : Math.max(...options.map((o) => dollars(o.total_amount)));
    if (!approved.length && options.some((o) => MAYBE.has(words(o.approval_status)))) {
      waiting.count++;
      waiting.value += value;
    }
    const m = by.get(phoenixMonth(e.created_at));
    if (!m) continue;
    m.quotes++;
    m.quoted += value;
    if (approved.length) {
      m.won++;
      m.wonValue += value;
    }
  }

  for (const j of jobs) {
    const status = words(j.work_status);
    if (j.deleted_at || GONE.has(status)) continue;
    if (JOB_DONE.has(status)) {
      const at = j.work_timestamps?.completed_at;
      const m = at ? by.get(phoenixMonth(at)) : undefined;
      if (!m) continue;
      m.completed++;
      m.completedValue += dollars(j.total_amount);
    } else if (JOB_OPEN.has(status)) {
      open.count++;
      open.value += dollars(j.total_amount);
    } else {
      throw unknown("a job", status);
    }
  }
  return { kind: "jobs", records: jobs.length + estimates.length, months: [...by.values()], open, waiting };
}

/** Everything changed since `since`, newest change first. */
async function list<T extends { id: string; updated_at?: string | null }>(key: string, name: "jobs" | "estimates", since: number, deadline: number): Promise<T[]> {
  const seen = new Map<string, T>();
  for (let page = 1; page <= MAX_PAGES; page++) {
    const d = await get<{ total_pages?: number } & Record<string, unknown>>(key, `/${name}?page=${page}&page_size=${PAGE}&sort_by=updated_at&sort_direction=desc`, deadline);
    const got = d[name] as T[] | undefined;
    // Without the page count, a short read couldn't be told from a full one.
    if (!Array.isArray(got) || typeof d.total_pages !== "number") throw new OperatingError("Housecall Pro answered in a shape this portal doesn't know.");
    for (const r of got) seen.set(r.id, r);
    const oldest = Date.parse(got.at(-1)?.updated_at ?? "");
    if (page >= d.total_pages || got.length === 0 || oldest < since) return [...seen.values()];
  }
  // Part of the list would read as a smaller business.
  throw new OperatingError(`Housecall Pro has more ${name} than one refresh can read.`);
}

export async function pullHousecall(key: string, deadline: number, now = Date.now()): Promise<JobsSnapshot> {
  // Anything written, won or finished in the window was changed in it too.
  const since = Date.parse(monthStart(windowMonths(now)[0]));
  const jobs = await list<HcpJob>(key, "jobs", since, deadline);
  const estimates = await list<HcpEstimate>(key, "estimates", since, deadline);
  return summarizeHousecall(jobs, estimates, now);
}
