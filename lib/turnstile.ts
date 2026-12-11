import "server-only";

// Cloudflare Turnstile: the bot check on the public contact form.
//
// Two env vars, both from Cloudflare → Turnstile → the site's widget:
//   NEXT_PUBLIC_TURNSTILE_SITE_KEY  public, inlined into the browser bundle at build time
//   TURNSTILE_SECRET_KEY            secret, server only
//
// Enforcement needs BOTH. With only the secret set, the browser would never
// render a widget, so every real visitor would be rejected; with only the site
// key set there is nothing to verify against. Either half alone means "off",
// and the form behaves exactly as it did before Turnstile existed.

const SITEVERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

/** The hidden field the Turnstile widget adds to its parent form. */
export const TURNSTILE_FIELD = "cf-turnstile-response";

export type TurnstileResult =
  | { ok: true; skipped?: boolean }
  | { ok: false; reason: "missing" | "rejected" };

export function turnstileEnabled(): boolean {
  return Boolean(
    process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY && process.env.TURNSTILE_SECRET_KEY,
  );
}

export async function verifyTurnstile(
  token: string | null | undefined,
  remoteIp?: string | null,
): Promise<TurnstileResult> {
  if (!turnstileEnabled()) return { ok: true, skipped: true };
  if (!token) return { ok: false, reason: "missing" };

  const body = new URLSearchParams({
    secret: process.env.TURNSTILE_SECRET_KEY!,
    response: token,
  });
  if (remoteIp) body.set("remoteip", remoteIp);

  try {
    const res = await fetch(SITEVERIFY_URL, {
      method: "POST",
      body,
      signal: AbortSignal.timeout(8000),
    });
    const data = (await res.json()) as { success?: boolean; "error-codes"?: string[] };
    if (data.success) return { ok: true };
    console.warn("[turnstile] token rejected:", data["error-codes"]);
    return { ok: false, reason: "rejected" };
  } catch (err) {
    // Cloudflare unreachable. Fail OPEN: a lost lead costs more than one spam
    // message, and the honeypot still runs. The log line is the alarm.
    console.error("[turnstile] siteverify unreachable, allowing submission:", err);
    return { ok: true, skipped: true };
  }
}
