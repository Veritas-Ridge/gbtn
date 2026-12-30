import "server-only";
import { randomBytes } from "node:crypto";
import { readPlatformJson } from "@/lib/integrations/platform-secrets";
import { site } from "@/lib/site";
import { sign, verifySigned } from "@/lib/vantage/qbo/crypto";
import { OperatingError } from "./clockify";
import type { JobberQuote } from "./lead-lists";
import type { JobLine, JobLists, QuoteLine } from "./job-lists";
import { monthStart, phoenixDate, phoenixMonth, windowMonths, type JobsSnapshot } from "./snapshots";

// Jobber, read only: this file sends GraphQL queries and never a mutation.
//
// The monthly totals first read a live account on 2026-12-30. The lists (at the
// bottom) have not. Jobber's docs block automated reading, so the field names come
// from public guides. That's why a pull asks Jobber's own schema first (`plan`) and
// stops with the missing name, and never a wrong number, if one has changed.

const AUTH_URL = "https://api.getjobber.com/api/oauth/authorize";
const TOKEN_URL = "https://api.getjobber.com/api/oauth/token";
const API_URL = "https://api.getjobber.com/api/graphql";
/** Required on every call. Jobber keeps a version for at least 12 months. */
const API_VERSION = "2026-05-12";
const TIMEOUT_MS = 30_000;
const PAGE = 50;
const MAX_PAGES = 200;

export const JOBBER_CALLBACK = `${site.canonicalUrl}/api/operating/jobber/callback`;
export const JOBBER_STATE_COOKIE = "gbtn_jobber_state";
export const JOBBER_STATE_PATH = "/api/operating/jobber";
export const JOBBER_STATE_TTL_MS = 10 * 60 * 1000;
const STATE_LABEL = "gbtn-jobber-state-v1";

type App = { clientId: string; clientSecret: string };

/** GBTN's Jobber app, one for every client. Saved in Admin, Integrations. */
async function app(): Promise<App> {
  const a = await readPlatformJson<App>("jobber");
  if (!a?.clientId || !a.clientSecret) throw new OperatingError("No Jobber app is saved yet. Add it in Admin, Integrations.");
  return a;
}

/** c: client, u: person, n: nonce, t: time. */
export type JobberState = { c: string; u: string; n: string; t: number };

export async function startJobber(clientId: string, userId: string): Promise<{ url: string; nonce: string }> {
  const { clientId: appId } = await app();
  const nonce = randomBytes(16).toString("base64url");
  const url = new URL(AUTH_URL);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("client_id", appId);
  url.searchParams.set("redirect_uri", JOBBER_CALLBACK);
  url.searchParams.set("state", sign({ c: clientId, u: userId, n: nonce, t: Date.now() } satisfies JobberState, STATE_LABEL));
  return { url: url.toString(), nonce };
}

/** The state if it's ours, fresh, for this person, and matches the cookie's nonce; else null. */
export function checkJobberState(state: string | null, nonce: string | undefined, userId: string): JobberState | null {
  const s = state ? verifySigned<JobberState>(state, STATE_LABEL) : null;
  if (!s || !nonce || s.n !== nonce || s.u !== userId || Date.now() - s.t > JOBBER_STATE_TTL_MS) return null;
  return s;
}

export type JobberTokens = { access: string; refresh: string; expiresAt: string };

async function tokenRequest(body: Record<string, string>): Promise<JobberTokens> {
  const { clientId, clientSecret } = await app();
  let res: Response;
  try {
    res = await fetch(TOKEN_URL, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
      body: new URLSearchParams({ client_id: clientId, client_secret: clientSecret, ...body }).toString(),
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    throw new OperatingError("Jobber did not answer.");
  }
  const json = (await res.json().catch(() => ({}))) as { access_token?: string; refresh_token?: string; expires_in?: number };
  // With rotation switched off on the Jobber app, a refresh may send no new refresh token.
  const refresh = json.refresh_token ?? body.refresh_token;
  if (!res.ok || !json.access_token || !refresh) {
    if (res.status === 400 || res.status === 401) throw new OperatingError("Jobber refused the sign-in. Check the app's ID and secret, then connect Jobber again.");
    throw new OperatingError(`Jobber sign-in failed (${res.status}).`);
  }
  // Tokens last 60 minutes. Treat a missing expiry as a little less.
  return { access: json.access_token, refresh, expiresAt: new Date(Date.now() + (json.expires_in ?? 3300) * 1000).toISOString() };
}

export const exchangeJobberCode = (code: string) =>
  tokenRequest({ grant_type: "authorization_code", code, redirect_uri: JOBBER_CALLBACK });
/** The new refresh token replaces the old one, so the caller must save it before anything else. */
export const refreshJobber = (refresh: string) => tokenRequest({ grant_type: "refresh_token", refresh_token: refresh });

/** Jobber answered, and turned the query itself down: a field this app may not see, for one. */
class QueryRefused extends OperatingError {}

type Gql = <T>(query: string, variables?: Record<string, unknown>) => Promise<T>;

/** Queries as one account. `token` is asked before every call and again, forced, after a 401. */
function client(token: (force: boolean) => Promise<string>, deadline: number): Gql {
  return async <T>(query: string, variables: Record<string, unknown> = {}): Promise<T> => {
    let forced = false;
    for (let attempt = 0; ; attempt++) {
      if (Date.now() > deadline) throw new OperatingError("Jobber took too long. The next refresh will try again.");
      let res: Response;
      try {
        res = await fetch(API_URL, {
          method: "POST",
          headers: {
            authorization: `Bearer ${await token(false)}`,
            "content-type": "application/json",
            "X-JOBBER-GRAPHQL-VERSION": API_VERSION,
          },
          body: JSON.stringify({ query, variables }),
          cache: "no-store",
          signal: AbortSignal.timeout(TIMEOUT_MS),
        });
      } catch (e) {
        if (e instanceof OperatingError) throw e;
        if (attempt < 2) continue;
        throw new OperatingError("Jobber did not answer.");
      }
      if (res.status === 401 && !forced) {
        forced = true;
        await token(true);
        continue;
      }
      const json = (await res.json().catch(() => null)) as
        | { data?: T; errors?: { message?: string; extensions?: { code?: string } }[] }
        | null;
      const throttled = res.status === 429 || json?.errors?.some((e) => e.extensions?.code === "THROTTLED" || /throttled/i.test(e.message ?? ""));
      if ((throttled || res.status >= 500) && attempt < 6) {
        // The allowance refills steadily, so waiting is the whole fix.
        await new Promise((r) => setTimeout(r, Math.min(2000 * (attempt + 1), 10_000)));
        continue;
      }
      if (res.status === 401) throw new OperatingError("Jobber refused the sign-in. Connect Jobber again.");
      if (json?.errors?.length) throw new QueryRefused(`Jobber: ${(json.errors[0].message ?? "unknown error").slice(0, 200)}`);
      if (!res.ok || !json?.data) throw new OperatingError(`Jobber answered with an error (${res.status}).`);
      return json.data;
    }
  };
}

type TypeInfo = { fields: { name: string }[] | null } | null;
type ArgType = { name: string | null; inputFields: { name: string }[] | null };
type Schema = {
  root: { fields: { name: string; args: { name: string; type: ArgType & { ofType: ArgType | null } }[] }[] } | null;
  quote: TypeInfo;
  amounts: TypeInfo;
  job: TypeInfo;
};

/** What this version of Jobber's schema offers, checked before any number is read. */
async function plan(gql: Gql) {
  const s = await gql<Schema>(`{
    root: __type(name: "Query") { fields { name args { name type { name inputFields { name } ofType { name inputFields { name } } } } } }
    quote: __type(name: "Quote") { fields { name } }
    amounts: __type(name: "QuoteAmounts") { fields { name } }
    job: __type(name: "Job") { fields { name } }
  }`);
  const need = (what: string, t: TypeInfo, names: string[]) => {
    const have = new Set((t?.fields ?? []).map((f) => f.name));
    const gone = names.filter((n) => !have.has(n));
    if (gone.length) throw new OperatingError(`Jobber's ${what} no longer has: ${gone.join(", ")}. The connector needs an update before it can read Jobber.`);
  };
  need("quote", s.quote, ["id", "quoteStatus", "createdAt", "amounts"]);
  need("quote amounts", s.amounts, ["total"]);
  need("job", s.job, ["id", "jobStatus", "completedAt", "total"]);

  /** The filter's type name when this list can be narrowed to recently changed records. */
  return (list: "quotes" | "jobs"): string | null => {
    const arg = s.root?.fields.find((f) => f.name === list)?.args.find((a) => a.name === "filter")?.type;
    const t = arg?.inputFields ? arg : arg?.ofType;
    return t?.name && t.inputFields?.some((f) => f.name === "updatedAt") ? t.name : null;
  };
}

async function list<T>(gql: Gql, name: "quotes" | "jobs", fields: string, filterType: string | null, since: string): Promise<T[]> {
  const query = filterType
    ? `query($after: String, $filter: ${filterType}) { ${name}(first: ${PAGE}, after: $after, filter: $filter) { nodes { ${fields} } pageInfo { hasNextPage endCursor } } }`
    : `query($after: String) { ${name}(first: ${PAGE}, after: $after) { nodes { ${fields} } pageInfo { hasNextPage endCursor } } }`;
  const out: T[] = [];
  let after: string | null = null;
  for (let page = 0; page < MAX_PAGES; page++) {
    const data: Record<string, { nodes: T[]; pageInfo: { hasNextPage: boolean; endCursor: string | null } }> = await gql(query, {
      after,
      ...(filterType ? { filter: { updatedAt: { after: since } } } : {}),
    });
    const got = data[name];
    out.push(...got.nodes);
    if (!got.pageInfo.hasNextPage) return out;
    if (!got.pageInfo.endCursor || got.pageInfo.endCursor === after) break;
    after = got.pageInfo.endCursor;
  }
  // Part of the list would read as a smaller business.
  throw new OperatingError(`Jobber has more ${name} than one refresh can read.`);
}

type Quote = { id: string; quoteStatus: string; createdAt: string; amounts: { total: number | null } | null };
type Job = { id: string; jobStatus: string; completedAt: string | null; total: number | null };

const WON = new Set(["approved", "converted"]);
const WAITING = new Set(["awaiting_response", "changes_requested"]);
const NOT_COUNTED = new Set(["draft"]);
const LOST = new Set(["archived"]);

/** Pure: turns Jobber's records into totals by month. */
export function summarize(quotes: Quote[], jobs: Job[], now: number): JobsSnapshot {
  const by = new Map(
    windowMonths(now).map((ym) => [ym, { ym, quotes: 0, quoted: 0, won: 0, wonValue: 0, completed: 0, completedValue: 0 }])
  );
  const open = { count: 0, value: 0 };
  const waiting = { count: 0, value: 0 };
  for (const q of quotes) {
    const status = q.quoteStatus.toLowerCase();
    if (NOT_COUNTED.has(status)) continue;
    // A status we don't know would quietly bend the win rate either way.
    if (!WON.has(status) && !WAITING.has(status) && !LOST.has(status)) throw new OperatingError(`Jobber sent a quote status this portal doesn't know: ${status.slice(0, 40)}.`);
    const total = Number(q.amounts?.total) || 0;
    if (WAITING.has(status)) {
      waiting.count++;
      waiting.value += total;
    }
    const m = by.get(phoenixMonth(q.createdAt));
    if (!m) continue;
    m.quotes++;
    m.quoted += total;
    if (WON.has(status)) {
      m.won++;
      m.wonValue += total;
    }
  }
  for (const j of jobs) {
    const total = Number(j.total) || 0;
    if (j.completedAt) {
      const m = by.get(phoenixMonth(j.completedAt));
      if (!m) continue;
      m.completed++;
      m.completedValue += total;
    } else if (j.jobStatus.toLowerCase() !== "archived") {
      open.count++;
      open.value += total;
    }
  }
  return { kind: "jobs", records: quotes.length + jobs.length, months: [...by.values()], open, waiting };
}

export async function pullJobber(token: (force: boolean) => Promise<string>, deadline: number, now = Date.now()): Promise<JobsSnapshot> {
  const gql = client(token, deadline);
  const filterFor = await plan(gql);
  // Anything written, won or finished in the window was changed in it too.
  const since = monthStart(windowMonths(now)[0]);
  const quotes = await list<Quote>(gql, "quotes", "id quoteStatus createdAt amounts { total }", filterFor("quotes"), since);
  const jobs = await list<Job>(gql, "jobs", "id jobStatus completedAt total", filterFor("jobs"), since);
  return summarize(quotes, jobs, now);
}

type Shape = { fields: { name: string; type: { name: string | null; ofType: { name: string | null } | null } }[] | null } | null;
/** A field the lists are better with but can do without. `label` is what the page says when Jobber won't share it. */
type Extra = { key: string; gql: string; label: string };

/** What the lists can ask this version of Jobber for, from its own schema. */
async function listFields(gql: Gql): Promise<{ quotes: Extra[]; jobs: Extra[]; missing: string[] }> {
  const s = await gql<Record<"quote" | "job" | "client" | "user" | "person", Shape>>(`
    fragment F on __Type { fields { name type { name ofType { name } } } }
    query {
      quote: __type(name: "Quote") { ...F }
      job: __type(name: "Job") { ...F }
      client: __type(name: "Client") { ...F }
      user: __type(name: "User") { ...F }
      person: __type(name: "Name") { ...F }
    }`);
  /** The field's type, "" when it has none to name, or null when there is no such field. */
  const typeOf = (t: Shape, name: string): string | null => {
    const f = t?.fields?.find((x) => x.name === name);
    return f ? (f.type.name ?? f.type.ofType?.name ?? "") : null;
  };
  for (const [what, t, name] of [["quote", s.quote, "quoteNumber"], ["job", s.job, "jobNumber"]] as const) {
    if (typeOf(t, name) === null) throw new OperatingError(`Jobber's ${what} no longer has: ${name}. The connector needs an update before it can read these lists.`);
  }
  const customer = (t: Shape) => (typeOf(t, "client") === "Client" && typeOf(s.client, "name") !== null ? "client { name }" : null);
  const person = typeOf(s.user, "name") === "Name" ? (typeOf(s.person, "full") !== null ? "name { full }" : null) : typeOf(s.user, "name") === "String" ? "name" : null;
  const seller = (t: Shape) => (typeOf(t, "salesperson") === "User" && person ? `salesperson { ${person} }` : null);
  const plain = (t: Shape, name: string) => (typeOf(t, name) !== null ? name : null);

  const missing: string[] = [];
  const pick = (all: [key: string, gql: string | null, label: string][]): Extra[] =>
    all.flatMap(([key, q, label]) => {
      if (q) return [{ key, gql: q, label }];
      missing.push(label);
      return [];
    });
  const quotes = pick([
    ["client", customer(s.quote), "customer names on quotes"],
    ["salesperson", seller(s.quote), "salespeople on quotes"],
    ["title", plain(s.quote, "title"), "quote titles"],
    ["jobberWebUri", plain(s.quote, "jobberWebUri"), "links to quotes"],
  ]);
  const jobs = pick([
    ["client", customer(s.job), "customer names on jobs"],
    ["salesperson", seller(s.job), "salespeople on jobs"],
    ["title", plain(s.job, "title"), "job titles"],
    ["jobberWebUri", plain(s.job, "jobberWebUri"), "links to jobs"],
    ["startAt", plain(s.job, "startAt"), "job start dates"],
    ["uninvoicedTotal", plain(s.job, "uninvoicedTotal"), "what's left to bill on jobs"],
  ]);
  return { quotes, jobs, missing };
}

/** The extras this account may read. Asks for one record with all of them, then one at a time only if that's refused. */
async function allowed(gql: Gql, name: "quotes" | "jobs", extras: Extra[], missing: string[]): Promise<Extra[]> {
  const works = async (e: Extra[]) => {
    try {
      await gql(`{ ${name}(first: 1) { nodes { id ${e.map((x) => x.gql).join(" ")} } } }`);
      return true;
    } catch (err) {
      if (err instanceof QueryRefused) return false;
      throw err;
    }
  };
  if (await works(extras)) return extras;
  const ok: Extra[] = [];
  for (const e of extras) {
    if (await works([e])) ok.push(e);
    else missing.push(e.label);
  }
  return ok;
}

type Named = {
  client?: { name: string | null } | null;
  salesperson?: { name: string | { full: string | null } | null } | null;
  title?: string | null;
  jobberWebUri?: string | null;
};
type QuoteRecord = Quote & Named & { quoteNumber: string | number };
type JobRecord = Job & Named & { jobNumber: string | number; startAt?: string | null; uninvoicedTotal?: number | null };

const text = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim().slice(0, 200) : null);
const seller = (r: Named) => text(typeof r.salesperson?.name === "object" ? r.salesperson.name?.full : r.salesperson?.name);
/** Only a link into Jobber itself is ever shown. */
function jobberLink(v: unknown): string | null {
  try {
    const u = new URL(String(v ?? ""));
    return u.protocol === "https:" && (u.hostname === "getjobber.com" || u.hostname.endsWith(".getjobber.com")) ? u.toString() : null;
  } catch {
    return null;
  }
}

const LINE_STATUS: Record<string, QuoteLine["status"]> = { awaiting_response: "waiting", changes_requested: "changes", approved: "approved", converted: "converted", archived: "lost" };

/** Pure: the lists, with names only where someone has to act on them. */
export function toLists(quotes: QuoteRecord[], jobs: JobRecord[], now: number, missing: string[], billing: boolean): JobLists {
  const since = `${windowMonths(now)[0]}-01`;
  const names = (r: Named) => ({ customer: text(r.client?.name), title: text(r.title), url: jobberLink(r.jobberWebUri) });
  const quoteLines = quotes.flatMap((q): QuoteLine[] => {
    const raw = q.quoteStatus.toLowerCase();
    if (NOT_COUNTED.has(raw)) return [];
    const status = LINE_STATUS[raw];
    if (!status) throw new OperatingError(`Jobber sent a quote status this portal doesn't know: ${raw.slice(0, 40)}.`);
    const created = phoenixDate(q.createdAt);
    const settled = status === "converted" || status === "lost";
    if (settled && created < since) return [];
    return [{ number: String(q.quoteNumber), status, total: Number(q.amounts?.total) || 0, created, salesperson: seller(q), ...(settled ? { customer: null, title: null, url: null } : names(q)) }];
  });
  const jobLines = jobs.flatMap((j): JobLine[] => {
    const finished = j.completedAt ? phoenixDate(j.completedAt) : null;
    const unbilled = billing && j.uninvoicedTotal != null ? Number(j.uninvoicedTotal) || 0 : null;
    if (finished ? finished < since || (unbilled ?? 0) < 0.01 : j.jobStatus.toLowerCase() === "archived") return [];
    return [{ number: String(j.jobNumber), finished, start: j.startAt ? phoenixDate(j.startAt) : null, total: Number(j.total) || 0, unbilled, salesperson: seller(j), ...names(j) }];
  });
  return { since, quotes: quoteLines, jobs: jobLines, missing, billing };
}

/**
 * Quotes and jobs with names, for a client that turned the lists on. Separate
 * from pullJobber so nothing here can stop the totals. `records` is how many the
 * totals just read, to catch a short answer.
 */
export async function pullJobberLists(token: (force: boolean) => Promise<string>, records: number, deadline: number, now = Date.now()): Promise<JobLists> {
  const gql = client(token, deadline);
  const filterFor = await plan(gql);
  const { quotes: quoteExtras, jobs: jobExtras, missing } = await listFields(gql);
  const forQuotes = await allowed(gql, "quotes", quoteExtras, missing);
  const forJobs = await allowed(gql, "jobs", jobExtras, missing);
  const ask = (e: Extra[]) => e.map((x) => x.gql).join(" ");
  const since = monthStart(windowMonths(now)[0]);
  const quotes = await list<QuoteRecord>(gql, "quotes", `id quoteNumber quoteStatus createdAt amounts { total } ${ask(forQuotes)}`, filterFor("quotes"), since);
  const jobs = await list<JobRecord>(gql, "jobs", `id jobNumber jobStatus completedAt total ${ask(forJobs)}`, filterFor("jobs"), since);
  if (quotes.length + jobs.length < records / 2) throw new OperatingError("Jobber sent only part of the list, so the last good one is still showing.");
  return toLists(quotes, jobs, now, missing, forJobs.some((e) => e.key === "uninvoicedTotal"));
}

type Leaf = { name: string | null; ofType?: Leaf | null };
const leaf = (t: Leaf | null | undefined): string | null => (t ? (t.name ?? leaf(t.ofType)) : null);

/** How to ask for customers' emails and phone numbers, or null where Jobber's schema doesn't have them. */
async function contactFields(gql: Gql): Promise<string[]> {
  const c = await gql<{ client: { fields: { name: string; type: Leaf }[] | null } | null }>(
    `{ client: __type(name: "Client") { fields { name type { name ofType { name ofType { name ofType { name } } } } } } }`
  );
  const out: string[] = [];
  for (const [field, value] of [["emails", "address"], ["phones", "number"]] as const) {
    const type = leaf(c.client?.fields?.find((f) => f.name === field)?.type);
    if (!type) continue;
    const t = await gql<{ t: TypeInfo }>("query($n: String!) { t: __type(name: $n) { fields { name } } }", { n: type });
    if (t.t?.fields?.some((f) => f.name === value)) out.push(`${field} { ${value} }`);
  }
  return out;
}

type Reached = Quote & { quoteNumber: string | number; client?: { name?: string | null; emails?: { address?: string | null }[] | null; phones?: { number?: string | null }[] | null } | null };

/**
 * Quotes with who they were for, to match against leads. Emails and phone numbers
 * are for that comparison only: never save this. `contacts` is false when Jobber
 * gave names alone.
 */
export async function pullJobberForMatching(token: (force: boolean) => Promise<string>, deadline: number, now = Date.now()): Promise<{ quotes: JobberQuote[]; contacts: boolean }> {
  const gql = client(token, deadline);
  const filterFor = await plan(gql);
  const reach = await contactFields(gql);
  const since = monthStart(windowMonths(now)[0]);
  const read = (extra: string[]) =>
    list<Reached>(gql, "quotes", `id quoteNumber quoteStatus createdAt amounts { total } client { ${["name", ...extra].join(" ")} }`, filterFor("quotes"), since);
  let contacts = reach.length > 0;
  let rows: Reached[];
  try {
    rows = await read(reach);
  } catch (e) {
    if (!contacts || !(e instanceof QueryRefused)) throw e;
    contacts = false;
    rows = await read([]);
  }
  const quotes = rows.flatMap((q): JobberQuote[] => {
    const raw = q.quoteStatus.toLowerCase();
    if (NOT_COUNTED.has(raw)) return [];
    const status = WON.has(raw) ? "won" : WAITING.has(raw) ? "waiting" : LOST.has(raw) ? "lost" : null;
    if (!status) throw new OperatingError(`Jobber sent a quote status this portal doesn't know: ${raw.slice(0, 40)}.`);
    return [{
      number: String(q.quoteNumber),
      status,
      total: Number(q.amounts?.total) || 0,
      created: phoenixDate(q.createdAt),
      name: text(q.client?.name),
      emails: (q.client?.emails ?? []).flatMap((e) => (e?.address ? [e.address] : [])),
      phones: (q.client?.phones ?? []).flatMap((p) => (p?.number ? [p.number] : [])),
    }];
  });
  return { quotes, contacts };
}

/** The Jobber account's name, to show which one is connected. Never worth failing a connection over. */
export async function jobberAccount(access: string): Promise<{ id: string | null; name: string | null }> {
  try {
    const d = await client(async () => access, Date.now() + 20_000)<{ account: { id: string; name: string } | null }>("{ account { id name } }");
    return { id: d.account?.id ?? null, name: d.account?.name ?? null };
  } catch {
    return { id: null, name: null };
  }
}
