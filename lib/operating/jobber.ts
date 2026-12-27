import "server-only";
import { randomBytes } from "node:crypto";
import { readPlatformJson } from "@/lib/integrations/platform-secrets";
import { site } from "@/lib/site";
import { sign, verifySigned } from "@/lib/vantage/qbo/crypto";
import { OperatingError } from "./clockify";
import { monthStart, phoenixMonth, windowMonths, type JobsSnapshot } from "./snapshots";

// Jobber, read only: this file sends GraphQL queries and never a mutation.
//
// NOT YET RUN AGAINST A LIVE ACCOUNT. Jobber's docs block automated reading, so
// the field names below come from public guides. That's why a pull asks Jobber's
// own schema first (`plan`) and stops with the missing name, and never a wrong
// number, if one has changed.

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
      if (json?.errors?.length) throw new OperatingError(`Jobber: ${(json.errors[0].message ?? "unknown error").slice(0, 200)}`);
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

/** The Jobber account's name, to show which one is connected. Never worth failing a connection over. */
export async function jobberAccount(access: string): Promise<{ id: string | null; name: string | null }> {
  try {
    const d = await client(async () => access, Date.now() + 20_000)<{ account: { id: string; name: string } | null }>("{ account { id name } }");
    return { id: d.account?.id ?? null, name: d.account?.name ?? null };
  } catch {
    return { id: null, name: null };
  }
}
