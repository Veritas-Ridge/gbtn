// Everything that talks to Meta's Graph API, plus token storage and refresh.
import { db } from "./db.ts";

// Checked against developers.facebook.com in Dec 2026. Re-read the changelog
// before bumping it.
const GRAPH = "https://graph.facebook.com/v27.0";
const DAY = 86_400_000;

export const REQUIRED_SCOPES = [
  "instagram_basic",
  "instagram_content_publish",
  "pages_show_list",
  "pages_read_engagement",
  "pages_manage_posts",
];

export class MetaError extends Error {
  /** `ambiguous`: Meta may have acted on the request even though it failed. */
  constructor(
    message: string,
    readonly ambiguous: boolean,
    /** Set when Meta is limiting us: how many seconds to stay away. */
    readonly retryAfter: number | null = null,
  ) {
    super(message);
  }
}

// Meta's codes for app, account, Page and custom rate limits.
const THROTTLE_CODES = [4, 17, 32, 613];
const DEFAULT_RETRY_AFTER = 15 * 60;

export interface Usage {
  percent: number; // the highest of Meta's own usage figures
  retryAfter: number; // seconds until access returns, 0 when not blocked
}

/** Read how close we are to Meta's limits from its response headers. */
export function readUsage(h: Headers): Usage | null {
  const seen: number[] = [];
  let retryAfter = 0;
  const take = (o: Record<string, unknown>) => {
    for (const k of ["call_count", "total_cputime", "total_time"]) {
      if (typeof o?.[k] === "number") seen.push(o[k] as number);
    }
    const minutes = o?.estimated_time_to_regain_access;
    if (typeof minutes === "number") retryAfter = Math.max(retryAfter, minutes * 60);
  };
  for (const name of ["x-app-usage", "x-business-use-case-usage"]) {
    try {
      const raw = JSON.parse(h.get(name) ?? "null");
      if (!raw) continue;
      if (name === "x-app-usage") take(raw);
      else for (const list of Object.values(raw)) for (const o of list as never[]) take(o);
    } catch { /* not JSON; nothing to learn from it */ }
  }
  return seen.length || retryAfter ? { percent: Math.max(0, ...seen), retryAfter } : null;
}
export class ConfigError extends Error {}

export interface Config {
  appId: string;
  appSecret: string;
  seedToken: string;
  igUserId: string;
  pageId: string;
}

export function loadConfig(): Config {
  const names = {
    appId: "META_APP_ID",
    appSecret: "META_APP_SECRET",
    seedToken: "META_LONG_LIVED_TOKEN",
    igUserId: "META_IG_USER_ID",
    pageId: "META_PAGE_ID",
  };
  const out: Record<string, string> = {};
  const missing: string[] = [];
  for (const [key, name] of Object.entries(names)) {
    const value = Deno.env.get(name)?.trim();
    if (value) out[key] = value;
    else missing.push(name);
  }
  if (missing.length) throw new ConfigError(`Missing Supabase secrets: ${missing.join(", ")}`);
  return out as unknown as Config;
}

const hex = (b: ArrayBuffer) =>
  [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");

export const sha256 = async (data: Uint8Array | string) =>
  hex(await crypto.subtle.digest(
    "SHA-256",
    (typeof data === "string" ? new TextEncoder().encode(data) : data) as BufferSource,
  ));

async function proof(token: string, secret: string) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"],
  );
  return hex(await crypto.subtle.sign("HMAC", key, enc.encode(token)));
}

type Params = Record<string, string>;
// deno-lint-ignore no-explicit-any
type Json = any;

async function call(
  url: string,
  init: RequestInit,
  timeoutMs: number,
  onUsage?: (u: Usage) => void,
): Promise<Json> {
  let res: Response;
  let body: Json;
  try {
    res = await fetch(url, { ...init, signal: AbortSignal.timeout(Math.max(timeoutMs, 1000)) });
    body = await res.json();
  } catch {
    // Never surface the original error: Deno puts the full URL in it, and two of
    // these URLs carry a token or the app secret.
    throw new MetaError("No usable answer from Meta (network error or timeout).", true);
  }
  const usage = readUsage(res.headers);
  if (usage) onUsage?.(usage);
  if (res.ok && !body?.error) return body;
  const e = body?.error ?? {};
  const text = [e.error_user_title, e.error_user_msg ?? e.message].filter(Boolean).join(": ") ||
    `HTTP ${res.status}`;
  // Codes 1 and 2 are Meta's "unknown" and "temporary" errors.
  const ambiguous = res.status >= 500 || e.is_transient === true || e.code === 1 || e.code === 2;
  throw new MetaError(
    `Meta: ${text} (code ${e.code ?? res.status}${e.error_subcode ? `/${e.error_subcode}` : ""})`,
    ambiguous,
    res.status === 429 || THROTTLE_CODES.includes(e.code)
      ? Number(res.headers.get("retry-after")) || usage?.retryAfter || DEFAULT_RETRY_AFTER
      : null,
  );
}

/** A Graph client bound to one token. The token travels in a header, not a URL. */
export async function graphClient(cfg: Config, token: string) {
  const appsecret_proof = await proof(token, cfg.appSecret);
  const headers = { Authorization: `Bearer ${token}` };
  let usage: Usage | null = null;
  const seen = (u: Usage) => {
    usage = u;
  };
  return {
    /** The usage Meta reported on the latest answer, if it reported any. */
    usage: () => usage,
    /** Have Meta fetch a hosted video into an upload it already opened. */
    uploadFromUrl: async (uploadUrl: string, fileUrl: string, timeoutMs = 60_000): Promise<void> => {
      const u = URL.canParse(uploadUrl) ? new URL(uploadUrl) : null;
      // The token goes along, so it only ever goes to Meta's upload host.
      if (u?.protocol !== "https:" || u.host !== "rupload.facebook.com") {
        throw new MetaError("Meta returned an unexpected upload address.", false);
      }
      const r = await call(u.href, {
        method: "POST",
        headers: { Authorization: `OAuth ${token}`, file_url: fileUrl },
      }, timeoutMs, seen);
      if (r?.success !== true) throw new MetaError("Meta did not accept the video upload.", false);
    },
    get: (path: string, params: Params = {}, timeoutMs = 15_000): Promise<Json> =>
      call(`${GRAPH}/${path}?${new URLSearchParams({ ...params, appsecret_proof })}`,
        { headers }, timeoutMs, seen),
    post: (path: string, params: Json, timeoutMs = 30_000): Promise<Json> =>
      call(`${GRAPH}/${path}`, {
        method: "POST",
        headers: { ...headers, "Content-Type": "application/json" },
        body: JSON.stringify({ ...params, appsecret_proof }),
      }, timeoutMs, seen),
  };
}
export type Graph = Awaited<ReturnType<typeof graphClient>>;

/** Page endpoints need a Page token, which the main token can always look up. */
export async function pageClient(cfg: Config, g: Graph): Promise<Graph> {
  const page = await g.get(cfg.pageId, { fields: "access_token" });
  if (!page.access_token) {
    throw new MetaError("Meta returned no Page token; the login needs full control of the Page.", false);
  }
  return graphClient(cfg, page.access_token);
}

// ── Token storage ──────────────────────────────────────────────────────────
// A function cannot rewrite its own Supabase secrets, so a refreshed token goes
// to Supabase Vault. It is tied to the secret it came from: paste a new
// META_LONG_LIVED_TOKEN and the stored copy is ignored.
const VAULT_KEY = "meta_publish_token";

export async function currentToken(cfg: Config): Promise<string> {
  const raw = await db.rpc("read_platform_secret", { p_provider: VAULT_KEY });
  if (typeof raw === "string") {
    const saved = JSON.parse(raw) as { token: string; seed: string };
    if (saved.seed === await sha256(cfg.seedToken)) return saved.token;
  }
  return cfg.seedToken;
}

export interface TokenInfo {
  valid: boolean;
  type: string | null;
  expires_at: string | null; // null = Meta reports no expiry
  data_access_expires_at: string | null;
  missing_scopes: string[];
  error: string | null;
}

export async function inspectToken(cfg: Config, token: string): Promise<TokenInfo> {
  const { data } = await call(
    `${GRAPH}/debug_token?${new URLSearchParams({ input_token: token })}`,
    { headers: { Authorization: `Bearer ${cfg.appId}|${cfg.appSecret}` } },
    15_000,
  );
  const iso = (s?: number) => (s ? new Date(s * 1000).toISOString() : null);
  const wrongApp = data.app_id && String(data.app_id) !== cfg.appId;
  return {
    valid: data.is_valid === true && !wrongApp,
    type: data.type ?? null,
    expires_at: iso(data.expires_at),
    data_access_expires_at: iso(data.data_access_expires_at),
    missing_scopes: REQUIRED_SCOPES.filter((s) => !(data.scopes ?? []).includes(s)),
    error: wrongApp ? "This token belongs to a different Meta app." : data.error?.message ?? null,
  };
}

const daysLeft = (iso: string | null) =>
  iso ? (Date.parse(iso) - Date.now()) / DAY : Infinity;

export interface TokenCheck {
  ok: boolean;
  action: "none" | "refreshed" | "failed";
  expires_at: string | null;
  detail: string;
}

/** Daily job. Renews the token in its last 30 days; always records the result. */
export async function refreshToken(): Promise<TokenCheck> {
  let result: TokenCheck;
  try {
    result = await tryRefresh();
  } catch (e) {
    result = { ok: false, action: "failed", expires_at: null, detail: (e as Error).message };
  }
  await db.insert("meta_token_checks", result);
  return result;
}

async function tryRefresh(): Promise<TokenCheck> {
  const cfg = loadConfig();
  const token = await currentToken(cfg);
  const info = await inspectToken(cfg, token);
  const failed = (detail: string): TokenCheck =>
    ({ ok: false, action: "failed", expires_at: info.expires_at, detail });

  if (!info.valid) {
    return failed(`Token is not valid: ${info.error ?? "no reason given"}. Create a new one.`);
  }
  // Personal logins lose data access 90 days after the person last logged in,
  // and no server call can renew that.
  const dataDays = daysLeft(info.data_access_expires_at);
  if (dataDays < 14) {
    return failed(`Data access ends in ${Math.max(0, Math.floor(dataDays))} days. Create a new token.`);
  }
  const days = daysLeft(info.expires_at);
  if (days > 30) {
    return {
      ok: true,
      action: "none",
      expires_at: info.expires_at,
      detail: days === Infinity ? "Token does not expire." : `${Math.floor(days)} days left.`,
    };
  }

  const left = `${Math.max(0, Math.floor(days))} days left. Create a new token before then.`;
  const params: Params = {
    grant_type: "fb_exchange_token",
    client_id: cfg.appId,
    client_secret: cfg.appSecret,
    fb_exchange_token: token,
  };
  if (info.type === "SYSTEM_USER") params.set_token_expires_in_60_days = "true";
  try {
    const { access_token } = await call(
      `${GRAPH}/oauth/access_token?${new URLSearchParams(params)}`, {}, 20_000,
    );
    if (!access_token) return failed(`Meta returned no new token. ${left}`);
    const fresh = await inspectToken(cfg, access_token);
    if (!fresh.valid || daysLeft(fresh.expires_at) < days + 1) {
      return failed(`Meta did not extend the token. ${left}`);
    }
    await db.rpc("store_platform_secret", {
      p_provider: VAULT_KEY,
      p_secret: JSON.stringify({ token: access_token, seed: await sha256(cfg.seedToken) }),
      p_hint: access_token.slice(-4),
    });
    return { ok: true, action: "refreshed", expires_at: fresh.expires_at, detail: "Token renewed." };
  } catch (e) {
    return failed(`Refresh failed: ${(e as Error).message} ${left}`);
  }
}
