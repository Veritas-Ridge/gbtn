import "server-only";
import { createPublicKey, randomBytes, verify } from "node:crypto";
import { readPlatformJson } from "@/lib/integrations/platform-secrets";
import { site } from "@/lib/site";
import { sign, verifySigned } from "@/lib/vantage/qbo/crypto";
import { OperatingError } from "./clockify";

// GBTN's app in the HighLevel Marketplace: signing in, refreshing, uninstalling
// and checking that a webhook is really theirs. The numbers are read by
// gohighlevel.ts, the same as for a pasted token.
//
// NO LIVE ACCOUNT HAS FINISHED CONNECTING YET. The first one to try, on 2026-12-30,
// was an agency owner, whose sign in opens every location (see forOneLocation).
// Written from HighLevel's docs, which disagree with themselves in places:
//   - The token call is specified as form encoded and shown as JSON. This sends form.
//   - The key lookup is specified as open and shown with a token. This sends none.
//
// Read only, with one exception Tyler approved: `uninstallCrm`, because their
// review rules want Disconnect to remove the app on their side too.
//
// It is a whitelabel app, so none of our own screens may say HighLevel.
// Addresses say "crm": HighLevel refuses a redirect with its own name in it.

const API = "https://services.leadconnectorhq.com";
const VERSION = "v3";
const KEY_VERSION = "v4";
const LOCATIONS_VERSION = "2021-07-28";
const TIMEOUT_MS = 20_000;

/** oauth.write is for uninstalling, and for narrowing an agency owner's sign in to one location. */
export const CRM_SCOPES = ["opportunities.readonly", "locations.readonly", "oauth.write"] as const;
export const CRM_CALLBACK = `${site.canonicalUrl}/api/operating/crm/callback`;
export const CRM_WEBHOOK = `${site.canonicalUrl}/api/operating/crm/webhook`;
export const CRM_STATE_COOKIE = "gbtn_crm_state";
export const CRM_STATE_PATH = "/api/operating/crm";
/** Longer than Jobber's: someone may have to sign in to HighLevel and find the location. */
export const CRM_STATE_TTL_MS = 20 * 60 * 1000;
const STATE_LABEL = "gbtn-crm-state-v1";
/** Either address of the same install page is fine to save in Admin. */
const INSTALL_HOSTS = ["marketplace.gohighlevel.com", "marketplace.leadconnectorhq.com"];
/**
 * Where Connect sends people, whichever one was saved. The whitelabel address
 * doesn't share a sign in with HighLevel, so a client who was already signed in
 * met a login that turned them away (Tyler's call, 2026-12-30). It shows
 * HighLevel's name, which their whitelabel rule may not allow in a public listing.
 */
const CONNECT_HOST = INSTALL_HOSTS[0];

export type CrmApp = { appId: string; clientId: string; clientSecret: string; installUrl: string };

async function app(): Promise<CrmApp> {
  const a = await readPlatformJson<CrmApp>("crm_app");
  if (!a?.clientId || !a.clientSecret || !a.appId || !a.installUrl) throw new OperatingError("The CRM app isn't saved yet. GBTN adds it in Admin, Integrations.");
  return a;
}

/** Whether to offer signing in at all. Never throws. */
export async function crmAppReady(): Promise<boolean> {
  return app().then(() => true, () => false);
}

/** Why an install link can't be used, or null when it can. */
export function installUrlProblem(raw: string, clientId: string): string | null {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return "Paste the whole install link, starting with https.";
  }
  if (url.protocol !== "https:" || !INSTALL_HOSTS.includes(url.hostname)) return `Use the app's install link. It starts with https://${CONNECT_HOST}.`;
  if (url.searchParams.get("client_id") !== clientId) return "That install link belongs to a different client ID.";
  if (url.searchParams.get("redirect_uri") !== CRM_CALLBACK) return "That install link sends people to a different address. Set the redirect address below in the app, then copy the link again.";
  return null;
}

/** c: client and u: person, both null for someone not signed in yet. n: nonce, t: time. */
export type CrmState = { c: string | null; u: string | null; n: string; t: number };

export async function startCrm(clientId: string | null, userId: string | null): Promise<{ url: string; nonce: string }> {
  const { installUrl } = await app();
  const nonce = randomBytes(16).toString("base64url");
  const url = new URL(installUrl);
  url.hostname = CONNECT_HOST;
  url.searchParams.set("state", sign({ c: clientId, u: userId, n: nonce, t: Date.now() } satisfies CrmState, STATE_LABEL));
  return { url: url.toString(), nonce };
}

/** The state if it's ours, fresh and started in this browser; else null. The person is checked by the caller. */
export function checkCrmState(state: string, nonce: string | undefined): CrmState | null {
  const s = verifySigned<CrmState>(state, STATE_LABEL);
  if (!s || !nonce || s.n !== nonce || Date.now() - s.t > CRM_STATE_TTL_MS) return null;
  return s;
}

export type CrmTokens = { access: string; refresh: string; expiresAt: string };
export type CrmInstall = CrmTokens & { locationId: string; companyId: string | null };
/** They picked several locations, or we can't tell which. Nothing was kept. */
export class NotOneLocation extends OperatingError {}

type TokenAnswer = {
  access_token?: string; refresh_token?: string; expires_in?: number; userType?: string;
  locationId?: string; companyId?: string; approvedLocations?: unknown; approveAllLocations?: boolean;
};

const asTokens = (a: TokenAnswer): CrmTokens | null =>
  a.access_token && a.refresh_token ? { access: a.access_token, refresh: a.refresh_token, expiresAt: new Date(Date.now() + (a.expires_in ?? 3600) * 1000).toISOString() } : null;

async function tokenRequest(body: Record<string, string>): Promise<{ tokens: CrmTokens; answer: TokenAnswer }> {
  const { clientId, clientSecret } = await app();
  let res: Response;
  try {
    res = await fetch(`${API}/oauth/token`, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json", Version: VERSION },
      body: new URLSearchParams({ client_id: clientId, client_secret: clientSecret, user_type: "Location", ...body }).toString(),
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    throw new OperatingError("Your CRM did not answer.");
  }
  const answer = (await res.json().catch(() => ({}))) as TokenAnswer;
  const tokens = asTokens(answer);
  if (!res.ok || !tokens) {
    if (res.status >= 400 && res.status < 500) throw new OperatingError("Your CRM no longer accepts this connection. Connect it again.");
    throw new OperatingError(`The CRM sign in failed (${res.status}).`);
  }
  return { tokens, answer };
}

/**
 * The one location an agency owner chose, or null when it isn't exactly one.
 * HighLevel's spec lists the chosen ones in the answer but its samples leave them
 * out, so an agency that only has one location is also accepted.
 */
async function chosenLocation(access: string, companyId: string, answer: TokenAnswer): Promise<string | null> {
  const named = Array.isArray(answer.approvedLocations) ? answer.approvedLocations.filter((l): l is string => typeof l === "string" && l !== "") : [];
  if (named.length) return named.length === 1 ? named[0] : null;
  const res = await fetch(`${API}/locations/search?${new URLSearchParams({ companyId, limit: "2" })}`, {
    headers: { authorization: `Bearer ${access}`, accept: "application/json", Version: LOCATIONS_VERSION },
    cache: "no-store",
    signal: AbortSignal.timeout(TIMEOUT_MS),
  }).catch(() => null);
  if (!res?.ok) {
    console.error("[operating/crm] agency install: no location named, and the list answered", res?.status ?? "nothing");
    return null;
  }
  const list = ((await res.json().catch(() => null)) as { locations?: { id?: string }[] } | null)?.locations ?? [];
  return list.length === 1 ? (list[0].id ?? null) : null;
}

/**
 * An agency owner's sign in opens the whole agency. Trade it for one that opens
 * only the location they chose, and keep nothing of the first.
 */
async function forOneLocation(access: string, answer: TokenAnswer): Promise<CrmInstall> {
  const companyId = answer.companyId;
  const locationId = companyId ? await chosenLocation(access, companyId, answer) : null;
  if (!companyId || !locationId) {
    // Shape only: never an ID or a token.
    console.error("[operating/crm] agency install refused:", JSON.stringify({ company: Boolean(companyId), named: Array.isArray(answer.approvedLocations) ? answer.approvedLocations.length : null, all: answer.approveAllLocations ?? null }));
    throw new NotOneLocation("Choose one account, not several.");
  }
  const res = await fetch(`${API}/oauth/location-token`, {
    method: "POST",
    headers: { authorization: `Bearer ${access}`, "content-type": "application/x-www-form-urlencoded", accept: "application/json", Version: VERSION },
    body: new URLSearchParams({ companyId, locationId }).toString(),
    cache: "no-store",
    signal: AbortSignal.timeout(TIMEOUT_MS),
  }).catch(() => null);
  if (!res) throw new OperatingError("Your CRM did not answer.");
  const one = (await res.json().catch(() => ({}))) as TokenAnswer;
  const tokens = asTokens(one);
  if (!res.ok || !tokens || (one.locationId && one.locationId !== locationId)) throw new OperatingError(`The CRM would not open that one account (${res.status}).`);
  return { ...tokens, locationId, companyId };
}

export async function exchangeCrmCode(code: string): Promise<CrmInstall> {
  const { tokens, answer } = await tokenRequest({ grant_type: "authorization_code", code, redirect_uri: CRM_CALLBACK });
  if (answer.userType === "Company" || !answer.locationId) return forOneLocation(tokens.access, answer);
  return { ...tokens, locationId: answer.locationId, companyId: answer.companyId ?? null };
}

/** The old refresh token stops working, so the caller must save the new one before anything else. */
export const refreshCrm = async (refresh: string): Promise<CrmTokens> => (await tokenRequest({ grant_type: "refresh_token", refresh_token: refresh })).tokens;

/** Remove the app from one location. The only call to HighLevel that changes anything. */
export async function uninstallCrm(access: string, locationId: string): Promise<boolean> {
  try {
    const { appId } = await app();
    const res = await fetch(`${API}/marketplace/app/${encodeURIComponent(appId)}/installations`, {
      method: "DELETE",
      headers: { authorization: `Bearer ${access}`, "content-type": "application/json", accept: "application/json", Version: VERSION },
      body: JSON.stringify({ locationId, reason: "Disconnected in Vantage" }),
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) return false;
    const json = (await res.json().catch(() => null)) as { success?: boolean } | null;
    return json?.success !== false;
  } catch {
    return false;
  }
}

// ── Webhooks ─────────────────────────────────────────────────────────────────

/** Published in their webhook guide, in use since 2026-12-21. A newer one is looked up by its ID. */
const PUBLISHED_KEY = "-----BEGIN PUBLIC KEY-----\nMCowBQYDK2VwAyEAzhX2Zu2n99HuGVhwjXS13e9gkypdaI/p6YN8XLpFLOY=\n-----END PUBLIC KEY-----";
const KID = /^[A-Za-z0-9_-]{16}$/;
/** A key never changes under its ID, so one that was found is kept. */
const known = new Map<string, string>();
/** Made up IDs must not turn this into a way to flood HighLevel. */
let lookups: number[] = [];

export class KeyUnavailable extends Error {}

async function keyFor(kid: string): Promise<string | null> {
  const have = known.get(kid);
  if (have) return have;
  const now = Date.now();
  lookups = lookups.filter((t) => now - t < 60_000);
  if (lookups.length >= 10) throw new KeyUnavailable("Too many key lookups.");
  lookups.push(now);
  let res: Response;
  try {
    res = await fetch(`${API}/marketplace/webhook/verification-key/${kid}`, { headers: { accept: "application/json", Version: KEY_VERSION }, cache: "no-store", signal: AbortSignal.timeout(8_000) });
  } catch {
    throw new KeyUnavailable("Your CRM did not answer.");
  }
  if (res.status === 404 || res.status === 422) return null;
  if (!res.ok) throw new KeyUnavailable(`Key lookup failed (${res.status}).`);
  const k = (await res.json().catch(() => null)) as { kid?: string; algorithm?: string; publicKey?: string } | null;
  if (!k?.publicKey || k.kid !== kid || k.algorithm !== "Ed25519") return null;
  known.set(kid, k.publicKey);
  return k.publicKey;
}

function signedWith(pem: string, raw: Buffer, signature: Buffer): boolean {
  try {
    const key = createPublicKey(pem);
    return key.asymmetricKeyType === "ed25519" && verify(null, raw, key, signature);
  } catch {
    return false;
  }
}

/** True only when HighLevel signed these exact bytes. Throws KeyUnavailable when that can't be told yet. */
export async function verifyCrmWebhook(raw: Buffer, signature: string | null, kid: string | null): Promise<boolean> {
  if (!signature || !/^[A-Za-z0-9+/_=-]{80,100}$/.test(signature)) return false;
  const sig = Buffer.from(signature, "base64");
  if (sig.length !== 64) return false;
  if (signedWith(PUBLISHED_KEY, raw, sig)) return true;
  if (!kid || !KID.test(kid)) return false;
  const pem = await keyFor(kid);
  return pem ? signedWith(pem, raw, sig) : false;
}

export type CrmUninstall = { locationId: string | null; companyId: string | null; at: string | null };

/** What to disconnect, or null when the delivery isn't an uninstall of this app. */
export async function readUninstall(raw: Buffer): Promise<CrmUninstall | null> {
  let d: Record<string, unknown>;
  try {
    d = JSON.parse(raw.toString("utf8"));
  } catch {
    return null;
  }
  if (!d || typeof d !== "object" || d.type !== "UNINSTALL") return null;
  const { appId } = await app();
  if (d.appId !== appId) return null;
  const id = (v: unknown) => (typeof v === "string" && /^[A-Za-z0-9_-]{6,64}$/.test(v) ? v : null);
  const at = typeof d.timestamp === "string" && !Number.isNaN(Date.parse(d.timestamp)) ? new Date(d.timestamp).toISOString() : null;
  const out = { locationId: id(d.locationId), companyId: id(d.companyId), at };
  return out.locationId || out.companyId ? out : null;
}
