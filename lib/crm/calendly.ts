import "server-only";
import { randomBytes } from "node:crypto";
import { readPlatformJson, storePlatformJson } from "@/lib/integrations/platform-secrets";
import { site } from "@/lib/site";
import { createAdminClient } from "@/lib/supabase/admin";

// The Calendly connection: one webhook subscription for the booking link the
// website uses. Set up from CRM → Settings, admins only. What arrives is read
// in calendly-booking.ts and saved by crm_ingest_booking() (migration 0045).

const API = "https://api.calendly.com";

// The www host: site.url redirects there, and Calendly may not follow it.
export const CALENDLY_WEBHOOK_URL = `${site.canonicalUrl}/api/calendly/webhook`;

export type CalendlyConfig = {
  token: string;
  signingKey: string;
  subscriptionUri: string;
  eventTypeUri: string;
  eventName: string;
  connectedAt: string;
  /** The admin who connected it. New contacts and deals are assigned to them. */
  owner: string;
};

export type CalendlyStatus = {
  state: "off" | "active" | "retrying" | "stopped" | "unknown";
  eventName: string | null;
};

type Subscription = { uri: string; callback_url: string; state: string; retry_started_at: string | null };

class CalendlyError extends Error {
  constructor(
    readonly status: number,
    message: string
  ) {
    super(message);
  }
}

async function call<T>(token: string, path: string, init?: { method: string; body?: unknown }): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path.startsWith("https://") ? path : `${API}${path}`, {
      method: init?.method ?? "GET",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: init?.body ? JSON.stringify(init.body) : undefined,
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
    });
  } catch {
    throw new CalendlyError(0, "Calendly didn't answer. Try again in a minute.");
  }
  if (res.ok) return (res.status === 204 ? null : await res.json()) as T;
  const detail = ((await res.json().catch(() => null)) as { message?: string } | null)?.message;
  if (res.status === 401) throw new CalendlyError(401, "Calendly didn't accept that token. Create a new one and paste it here.");
  if (res.status === 403) {
    throw new CalendlyError(403, `Calendly refused: ${detail ?? "no permission"}. Check that the token has all four scopes.`);
  }
  throw new CalendlyError(res.status, `Calendly error ${res.status}${detail ? `: ${detail}` : ""}`);
}

/** The saved connection, or null when there isn't a complete one. */
export async function readCalendlyConfig(): Promise<CalendlyConfig | null> {
  const c = await readPlatformJson<Partial<CalendlyConfig>>("calendly");
  return c?.token && c.signingKey && c.subscriptionUri && c.eventTypeUri ? (c as CalendlyConfig) : null;
}

export async function connectCalendly(newToken: string, owner: string): Promise<{ eventName: string }> {
  const token = newToken || (await readCalendlyConfig())?.token;
  if (!token) throw new Error("Paste your Calendly access token first.");

  // Without the table every delivery would fail, and Calendly would give up.
  const { error } = await createAdminClient().from("crm_bookings").select("id").limit(1);
  if (error) throw new Error("The bookings table isn't set up yet. Run migration 0045 first.");

  const me = await call<{ resource: { uri: string; current_organization: string } }>(token, "/users/me");
  const user = me.resource.uri;
  const organization = me.resource.current_organization;

  const types = await call<{ collection: { uri: string; name: string; scheduling_url: string }[] }>(
    token,
    `/event_types?${new URLSearchParams({ user, count: "100" })}`
  );
  const link = plain(site.founder.calendly);
  const eventType = types.collection.find((t) => plain(t.scheduling_url) === link);
  if (!eventType) {
    throw new Error(`This Calendly account doesn't have the website's booking link (${site.founder.calendly}).`);
  }

  // Calendly allows one subscription per address, and a stopped one still
  // holds it, so clear ours before making a new one.
  const existing = await call<{ collection: Subscription[] }>(
    token,
    `/webhook_subscriptions?${new URLSearchParams({ organization, user, scope: "user", count: "100" })}`
  );
  for (const s of existing.collection.filter((s) => s.callback_url === CALENDLY_WEBHOOK_URL)) {
    await call(token, s.uri, { method: "DELETE" });
  }

  const signingKey = randomBytes(32).toString("hex");
  const connectedAt = new Date().toISOString();
  const made = await call<{ resource: Subscription }>(token, "/webhook_subscriptions", {
    method: "POST",
    body: {
      url: CALENDLY_WEBHOOK_URL,
      events: ["invitee.created", "invitee.canceled"],
      organization,
      user,
      scope: "user",
      signing_key: signingKey,
    },
  });

  // A booking in the moment before this saves is refused, and Calendly
  // sends it again.
  const config: CalendlyConfig = {
    token,
    signingKey,
    subscriptionUri: made.resource.uri,
    eventTypeUri: eventType.uri,
    eventName: eventType.name,
    connectedAt,
    owner,
  };
  await storePlatformJson("calendly", config);
  return { eventName: eventType.name };
}

export async function disconnectCalendly(): Promise<void> {
  const config = await readCalendlyConfig();
  if (!config) return;
  try {
    await call(config.token, config.subscriptionUri, { method: "DELETE" });
  } catch (e) {
    // Already gone, or the token was revoked: either way there's nothing left
    // for us to turn off. Without a saved key, deliveries are refused.
    if (!(e instanceof CalendlyError) || ![401, 403, 404].includes(e.status)) throw e;
  }
  await storePlatformJson("calendly", {});
}

/** Asks Calendly whether it's still sending. Never throws: the page shows other settings too. */
export async function calendlyStatus(): Promise<CalendlyStatus> {
  let eventName: string | null = null;
  try {
    const config = await readCalendlyConfig();
    if (!config) return { state: "off", eventName };
    eventName = config.eventName;
    const { resource } = await call<{ resource: Subscription }>(config.token, config.subscriptionUri);
    if (resource.state !== "active") return { state: "stopped", eventName };
    return { state: resource.retry_started_at ? "retrying" : "active", eventName };
  } catch (e) {
    const gone = e instanceof CalendlyError && [401, 403, 404].includes(e.status);
    return { state: gone ? "stopped" : "unknown", eventName };
  }
}

function plain(url: string): string {
  return url.toLowerCase().replace(/[?#].*$/, "").replace(/\/+$/, "");
}
