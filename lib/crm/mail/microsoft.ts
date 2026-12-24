import "server-only";
import { randomBytes } from "node:crypto";
import { readPlatformJson } from "@/lib/integrations/platform-secrets";
import { sign, verifySigned } from "@/lib/vantage/qbo/crypto";

/**
 * Microsoft 365 sign-in and reads. Read only, and the two "ReadBasic" scopes
 * mean Microsoft itself withholds message bodies, previews and attachments.
 *
 * The app's id, secret and tenant live in Vault (CRM settings), not env vars.
 */

export type MicrosoftConfig = { clientId: string; clientSecret: string; tenantId: string };

const SCOPES = "openid offline_access User.Read Mail.ReadBasic Calendars.ReadBasic";
const GRAPH = "https://graph.microsoft.com/v1.0";
const LABEL = "gbtn-crm-mail-state-v1";
export const STATE_COOKIE = "gbtn_crm_mail_state";
export const STATE_COOKIE_PATH = "/api/crm/mail";
export const STATE_TTL_MS = 10 * 60 * 1000;

export async function microsoftConfig(): Promise<MicrosoftConfig | null> {
  const c = await readPlatformJson<Partial<MicrosoftConfig>>("microsoft");
  return c?.clientId && c.clientSecret && c.tenantId ? (c as MicrosoftConfig) : null;
}

export function mailRedirectUri(): string {
  return `${(process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000").replace(/\/$/, "")}/api/crm/mail/callback`;
}

type State = { u: string; n: string; t: number };

export function startMailSignIn(cfg: MicrosoftConfig, userId: string): { url: string; nonce: string } {
  const nonce = randomBytes(16).toString("base64url");
  const url = new URL(`https://login.microsoftonline.com/${encodeURIComponent(cfg.tenantId)}/oauth2/v2.0/authorize`);
  url.searchParams.set("client_id", cfg.clientId);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("response_mode", "query");
  url.searchParams.set("redirect_uri", mailRedirectUri());
  url.searchParams.set("scope", SCOPES);
  url.searchParams.set("prompt", "select_account");
  url.searchParams.set("state", sign({ u: userId, n: nonce, t: Date.now() } satisfies State, LABEL));
  return { url: url.toString(), nonce };
}

export function checkMailState(state: string | null, nonce: string | undefined, userId: string): boolean {
  const s = state ? verifySigned<State>(state, LABEL) : null;
  return Boolean(s && nonce && s.n === nonce && s.u === userId && Date.now() - s.t <= STATE_TTL_MS);
}

export class MailAuthError extends Error {
  /** True when Microsoft says this sign-in is over: the person must connect again. */
  readonly reconnect: boolean;
  constructor(message: string, reconnect: boolean) {
    super(message);
    this.reconnect = reconnect;
  }
}

const TIMEOUT_MS = 15_000;

async function tokens(cfg: MicrosoftConfig, body: Record<string, string>): Promise<{ access: string; refresh: string | null }> {
  const res = await fetch(`https://login.microsoftonline.com/${encodeURIComponent(cfg.tenantId)}/oauth2/v2.0/token`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
    body: new URLSearchParams({ client_id: cfg.clientId, client_secret: cfg.clientSecret, scope: SCOPES, ...body }).toString(),
    signal: AbortSignal.timeout(TIMEOUT_MS),
    cache: "no-store",
  });
  const j = (await res.json().catch(() => ({}))) as { access_token?: string; refresh_token?: string; error?: string };
  if (!res.ok || !j.access_token) {
    const over = j.error === "invalid_grant" || j.error === "interaction_required";
    if (over) throw new MailAuthError("Microsoft ended this sign-in. Connect your email again.", true);
    if (j.error === "invalid_client" || j.error === "unauthorized_client") {
      throw new MailAuthError("Microsoft didn't accept the app's ID or secret. Check them in CRM settings.", false);
    }
    throw new MailAuthError(`Microsoft sign-in failed (${res.status}).`, false);
  }
  return { access: j.access_token, refresh: j.refresh_token ?? null };
}

export const exchangeMailCode = (cfg: MicrosoftConfig, code: string) =>
  tokens(cfg, { grant_type: "authorization_code", code, redirect_uri: mailRedirectUri() });

/** Microsoft usually returns a new refresh token; the caller must save it. */
export const refreshMail = (cfg: MicrosoftConfig, refreshToken: string) =>
  tokens(cfg, { grant_type: "refresh_token", refresh_token: refreshToken });

export async function graphGet<T>(access: string, pathOrNext: string): Promise<T> {
  const url = pathOrNext.startsWith("/") ? `${GRAPH}${pathOrNext}` : pathOrNext;
  // Paging links come from the response; never send the token anywhere else.
  if (!url.startsWith("https://graph.microsoft.com/")) throw new Error("Unexpected address from Microsoft.");
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(url, {
      headers: { authorization: `Bearer ${access}`, accept: "application/json", prefer: 'outlook.timezone="UTC"' },
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: "no-store",
    });
    if ((res.status === 429 || res.status >= 500) && attempt < 2) {
      const wait = Number(res.headers.get("retry-after")) * 1000 || 1000 * 2 ** attempt;
      await new Promise((r) => setTimeout(r, Math.min(wait, 10_000)));
      continue;
    }
    if (!res.ok) throw new Error(`Microsoft refused the request (${res.status}).`);
    return (await res.json()) as T;
  }
}

export async function mailboxAddress(access: string): Promise<string> {
  const me = await graphGet<{ mail?: string | null; userPrincipalName?: string }>(access, "/me?$select=mail,userPrincipalName");
  const email = (me.mail || me.userPrincipalName || "").trim().toLowerCase();
  if (!email.includes("@")) throw new Error("That Microsoft account has no mailbox.");
  return email;
}
