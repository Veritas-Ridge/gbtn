import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { seal, unseal } from "@/lib/vantage/qbo/crypto";
import { findWorkspace, OperatingError, pullClockify } from "./clockify";
import { refreshCrm, uninstallCrm, type CrmTokens } from "./crm-app";
import { ghlLocation, GhlRefused, pullGhl, pullGhlLeads } from "./gohighlevel";
import { housecallCompany, pullHousecall } from "./housecallpro";
import { exchangeJobberCode, jobberAccount, pullJobber, refreshJobber, type JobberTokens } from "./jobber";
import { syncLeadLists, syncLists, turnOffLists } from "./lists";
import { refusal, type Snapshot } from "./snapshots";

// One client's connection to the system it runs its work in (migration 0049).
// NOT a gate: everything here uses the service role, so callers check first.
//
// No ServiceTitan, on purpose. Its API Terms of Use (read December 2026) let one
// app serve several customers only with ServiceTitan's written approval, cap
// stored data at 24 hours, and need any AI use disclosed and approved. Until
// GBTN has that approval, those owners upload a report instead.

export type OperatingProvider = "clockify" | "jobber" | "housecallpro" | "gohighlevel";
export const PROVIDER_NAME: Record<OperatingProvider, string> = {
  clockify: "Clockify",
  jobber: "Jobber",
  housecallpro: "Housecall Pro",
  // Shown to people using the whitelabel app, so it can't be the real name.
  gohighlevel: "CRM",
};

export type OperatingConnection = {
  provider: OperatingProvider;
  accountName: string | null;
  read: Snapshot | null;
  readAt: string | null;
  lastError: string | null;
  /** "app": signed in through the HighLevel Marketplace. "key": pasted or Jobber. */
  via: "key" | "app";
  /** Set when the app was uninstalled on HighLevel's side. Its tokens and totals are gone. */
  disconnectedAt: string | null;
};

const TABLE = "operating_connections";
/** The table isn't there (before 0049), or its newer columns aren't (before 0053). */
const MISSING = new Set(["PGRST205", "42P01", "42703", "PGRST204"]);
const table = () => createAdminClient().from(TABLE);

/** Every system connected for a client, or null while migrations 0049 and 0053 haven't been run. `all` adds ones uninstalled from the other side. */
export async function listOperating(clientId: string, all = false): Promise<OperatingConnection[] | null> {
  const query = table().select("provider, account_name, read, read_at, last_error, via, disconnected_at").eq("client_id", clientId).order("provider");
  const { data, error } = await (all ? query : query.is("disconnected_at", null));
  if (error) {
    if (MISSING.has(error.code)) return null;
    throw new Error(`${TABLE}: ${error.message}`);
  }
  return data.map((r) => ({ provider: r.provider, accountName: r.account_name, read: r.read, readAt: r.read_at, lastError: r.last_error, via: r.via, disconnectedAt: r.disconnected_at }));
}

/** One location, one workspace. The message never says which workspace has it. */
export class LocationTaken extends OperatingError {}

async function save(clientId: string, provider: OperatingProvider, row: Record<string, unknown>) {
  const { error } = await table().upsert(
    // Everything the last connection left behind goes, so a pasted token never sits beside an app's.
    { client_id: clientId, provider, connected_at: new Date().toISOString(), token_lock_until: null, last_error: null, via: "key", company_id: null, disconnected_at: null, access_token: null, access_expires_at: null, ...row },
    { onConflict: "client_id,provider" }
  );
  // 23514: the provider list in the database is still 0049's.
  if (error?.code === "23514") throw new OperatingError(`${PROVIDER_NAME[provider]} isn't switched on yet: migration 0050 has to be run first.`);
  if (error?.code === "23505") throw new LocationTaken("That account is already connected to another workspace, so nothing was changed.");
  if (error) throw new OperatingError(MISSING.has(error.code) ? "The database isn't ready for this yet: migrations 0049 and 0053 have to be run first." : "The connection could not be saved.");
}

/** A different account's history must never sit under this one's name. */
async function sameAccount(clientId: string, provider: OperatingProvider, accountId: string | null): Promise<boolean> {
  const { data } = await table().select("account_id").eq("client_id", clientId).eq("provider", provider).maybeSingle();
  return Boolean(data && accountId && data.account_id === accountId);
}

export async function connectClockify(clientId: string, key: string, workspaceId: string, userId: string): Promise<void> {
  const ws = await findWorkspace(key, workspaceId);
  const keep = await sameAccount(clientId, "clockify", ws.id);
  await save(clientId, "clockify", {
    account_id: ws.id,
    account_name: ws.name,
    secret: seal(key),
    connected_by: userId,
    ...(keep ? {} : { read: null, read_at: null }),
  });
}

export async function connectHousecall(clientId: string, key: string, userId: string): Promise<void> {
  const account = await housecallCompany(key);
  const keep = await sameAccount(clientId, "housecallpro", account.id);
  await save(clientId, "housecallpro", {
    account_id: account.id,
    account_name: account.name,
    secret: seal(key),
    connected_by: userId,
    ...(keep ? {} : { read: null, read_at: null }),
  });
}

export async function connectGhl(clientId: string, token: string, locationId: string, userId: string): Promise<void> {
  const loc = await ghlLocation(token, locationId);
  const keep = await sameAccount(clientId, "gohighlevel", loc.id);
  if (!keep) await turnOffLists(clientId, "gohighlevel");
  await save(clientId, "gohighlevel", {
    account_id: loc.id,
    account_name: loc.name,
    secret: seal(token),
    connected_by: userId,
    ...(keep ? {} : { read: null, read_at: null }),
  });
}

export async function connectJobber(clientId: string, code: string, userId: string): Promise<void> {
  const t = await exchangeJobberCode(code);
  const account = await jobberAccount(t.access);
  const keep = await sameAccount(clientId, "jobber", account.id);
  // Permission to keep names was for the last account, not this one.
  if (!keep) await turnOffLists(clientId, "jobber");
  await save(clientId, "jobber", {
    account_id: account.id,
    account_name: account.name,
    ...sealed(t),
    connected_by: userId,
    ...(keep ? {} : { read: null, read_at: null }),
  });
}

/** Which workspace has a location now, or null. For checks only: never show it to someone who can't open it. */
export async function locationHolder(locationId: string): Promise<string | null> {
  const { data, error } = await table().select("client_id").eq("provider", "gohighlevel").eq("account_id", locationId).is("disconnected_at", null).maybeSingle();
  if (error) throw new OperatingError("The connection could not be checked.");
  return (data?.client_id as string | undefined) ?? null;
}

export type CrmConnection = { locationId: string; locationName: string | null; companyId: string | null; secret: string; accessToken: string; accessExpiresAt: string };

/** Attach a location that signed in through the Marketplace app. The tokens arrive already sealed. */
export async function connectCrm(clientId: string, c: CrmConnection, userId: string): Promise<void> {
  const { data: have, error } = await table().select("account_id, disconnected_at").eq("client_id", clientId).eq("provider", "gohighlevel").maybeSingle();
  if (error) throw new OperatingError(MISSING.has(error.code) ? "The database isn't ready for this yet: migration 0053 has to be run first." : "The connection could not be checked.");
  if (have && !have.disconnected_at && have.account_id !== c.locationId) {
    throw new OperatingError("This workspace already has a different account connected. Disconnect that one in Vantage settings first.");
  }
  const keep = Boolean(have && !have.disconnected_at);
  if (!keep) await turnOffLists(clientId, "gohighlevel");
  await save(clientId, "gohighlevel", {
    via: "app",
    account_id: c.locationId,
    account_name: c.locationName,
    company_id: c.companyId,
    secret: c.secret,
    access_token: c.accessToken,
    access_expires_at: c.accessExpiresAt,
    connected_by: userId,
    ...(keep ? {} : { read: null, read_at: null }),
  });
}

/**
 * HighLevel says the app was uninstalled. Deletes the tokens and totals and stops
 * the reads. Doing it twice changes nothing. A pasted token isn't the app's, so it
 * is left alone. `at` keeps a late delivery from undoing a newer install.
 */
export async function crmUninstalled(u: { locationId: string | null; companyId: string | null; at: string | null }): Promise<number> {
  const now = new Date().toISOString();
  let q = table()
    .update({ secret: null, access_token: null, access_expires_at: null, token_lock_until: null, read: null, read_at: null, last_error: null, disconnected_at: now })
    .eq("provider", "gohighlevel")
    .eq("via", "app")
    .is("disconnected_at", null);
  q = u.locationId ? q.eq("account_id", u.locationId) : q.eq("company_id", u.companyId ?? "");
  if (u.at) q = q.lte("connected_at", u.at);
  const { data, error } = await q.select("client_id");
  if (error) throw new Error(`${TABLE}: ${error.message}`);
  // The row stays, so the foreign key won't do this.
  for (const r of data) await turnOffLists(r.client_id, "gohighlevel");
  return data.length;
}

/**
 * Remove a connection here and, for the Marketplace app, on HighLevel's side too.
 * Ours always goes. False means HighLevel still lists the app.
 */
export async function disconnectOperating(clientId: string, provider: OperatingProvider): Promise<boolean> {
  let removed = true;
  if (provider === "gohighlevel") {
    const { data } = await table().select("via, account_id, disconnected_at").eq("client_id", clientId).eq("provider", provider).maybeSingle();
    if (data?.via === "app" && !data.disconnected_at) {
      removed = await rotatingToken(clientId, "gohighlevel")(false).then((t) => uninstallCrm(t, data.account_id), () => false);
    }
  }
  // Before the row goes: this also clears what the lead lists took from Jobber.
  if (provider === "jobber" || provider === "gohighlevel") await turnOffLists(clientId, provider);
  const { error } = await table().delete().eq("client_id", clientId).eq("provider", provider);
  if (error) throw new OperatingError("The connection could not be removed.");
  return removed;
}

export const sealed = (t: JobberTokens | CrmTokens) => ({ secret: seal(t.refresh), access_token: seal(t.access), access_expires_at: t.expiresAt });

const REFRESH = { jobber: refreshJobber, gohighlevel: refreshCrm } as const;

/**
 * A working access token for a system whose refresh tokens rotate. Using an old
 * one can end the connection, so only the request holding the lock refreshes and
 * everyone else waits for what it saved.
 */
function rotatingToken(clientId: string, provider: keyof typeof REFRESH) {
  const name = PROVIDER_NAME[provider];
  let stale: string | null = null;
  let last: string | null = null;
  const row = () => table().select("secret, access_token, access_expires_at, token_lock_until").eq("client_id", clientId).eq("provider", provider).maybeSingle();

  return async (force: boolean): Promise<string> => {
    // Forced after a 401: the token just used is no good, whatever its expiry says.
    if (force) stale = last;
    for (let tries = 0; tries < 20; tries++) {
      const { data, error } = await row();
      if (error || !data?.secret) throw new OperatingError(`${name} is no longer connected.`);
      const access = data.access_token ? unseal(data.access_token) : null;
      if (access && access !== stale && Date.parse(data.access_expires_at ?? "") > Date.now() + 120_000) return (last = access);

      // Take the lock only if it's still exactly as just read. An .or() filter can't
      // do this: on an update that returns rows, Supabase applies it again to the
      // rows after the change, so it fails or finds nothing.
      const held = data.token_lock_until as string | null;
      if (held && Date.parse(held) > Date.now()) {
        await new Promise((r) => setTimeout(r, 1000));
        continue;
      }
      const claim = table()
        .update({ token_lock_until: new Date(Date.now() + 60_000).toISOString() })
        .eq("client_id", clientId)
        .eq("provider", provider)
        .eq("secret", data.secret);
      const { data: claimed, error: lockError } = await (held ? claim.eq("token_lock_until", held) : claim.is("token_lock_until", null)).select("provider");
      if (lockError) throw new OperatingError(`The ${name} sign-in could not be refreshed.`);
      if (!claimed?.length) {
        await new Promise((r) => setTimeout(r, 1000));
        continue;
      }
      try {
        const t = await REFRESH[provider](unseal(data.secret));
        // Only over the sign-in it came from: one that was disconnected or replaced meanwhile stays that way.
        const { data: saved, error: saveError } = await table()
          .update({ ...sealed(t), token_lock_until: null })
          .eq("client_id", clientId)
          .eq("provider", provider)
          .eq("secret", data.secret)
          .select("provider");
        if (saveError) throw new OperatingError(`${name}'s new sign-in could not be saved. Connect ${name} again.`);
        if (!saved.length) throw new OperatingError(`${name} is no longer connected.`);
        return (last = t.access);
      } catch (e) {
        await table().update({ token_lock_until: null }).eq("client_id", clientId).eq("provider", provider).eq("secret", data.secret);
        throw e;
      }
    }
    throw new OperatingError(`${name}'s sign-in is being refreshed elsewhere. Try again in a minute.`);
  };
}

/** The app's token, with one refresh if HighLevel turns the first one away. */
async function withCrm<T>(clientId: string, read: (token: string) => Promise<T>): Promise<T> {
  const token = rotatingToken(clientId, "gohighlevel");
  try {
    return await read(await token(false));
  } catch (e) {
    if (!(e instanceof GhlRefused)) throw e;
  }
  try {
    return await read(await token(true));
  } catch (e) {
    if (e instanceof GhlRefused) throw new OperatingError("Your CRM no longer accepts this connection. Connect it again.");
    throw e;
  }
}

type Row = { account_id: string | null; secret: string; via: "key" | "app" };

const readCrm = <T,>(clientId: string, row: Row, read: (token: string) => Promise<T>): Promise<T> =>
  row.via === "app" ? withCrm(clientId, read) : read(unseal(row.secret));

function pull(clientId: string, provider: OperatingProvider, row: Row, deadline: number): Promise<Snapshot> {
  switch (provider) {
    case "clockify":
      return pullClockify(unseal(row.secret), row.account_id ?? "");
    case "jobber":
      return pullJobber(rotatingToken(clientId, "jobber"), deadline);
    case "housecallpro":
      return pullHousecall(unseal(row.secret), deadline);
    case "gohighlevel":
      return readCrm(clientId, row, (token) => pullGhl(token, row.account_id ?? "", deadline));
  }
}

export type SyncResult = { ok: boolean; message: string };

/** Read the system again. A failed or short pull leaves the last good read showing. */
export async function syncOperating(clientId: string, provider: OperatingProvider, deadline = Date.now() + 200_000): Promise<SyncResult> {
  const { data: row, error } = await table().select("account_id, secret, read, via, connected_at").eq("client_id", clientId).eq("provider", provider).is("disconnected_at", null).maybeSingle();
  if (error || !row) return { ok: false, message: `${PROVIDER_NAME[provider]} isn't connected.` };

  const at = new Date().toISOString();
  let update: Record<string, unknown>;
  let result: SyncResult;
  try {
    const next = await pull(clientId, provider, row, deadline);
    const no = refusal(next, row.read as Snapshot | null);
    if (no) throw new OperatingError(`${PROVIDER_NAME[provider]}: ${no}`);
    update = { read: next, read_at: at, last_error: null };
    result = { ok: true, message: `${PROVIDER_NAME[provider]} read: ${next.records.toLocaleString("en-US")} records.` };
  } catch (e) {
    if (!(e instanceof OperatingError)) console.error("[operating] sync failed:", PROVIDER_NAME[provider], e);
    const message = e instanceof OperatingError ? e.message : "The refresh could not finish.";
    update = { last_error: message };
    result = { ok: false, message };
  }
  // Not over a connection that was removed or replaced while this was reading.
  const { data: saved, error: saveError } = await table()
    .update({ ...update, last_attempt_at: at })
    .eq("client_id", clientId)
    .eq("provider", provider)
    .eq("connected_at", row.connected_at)
    .is("disconnected_at", null)
    .select("provider");
  if (!saveError && !saved.length) return { ok: false, message: `${PROVIDER_NAME[provider]} was disconnected during the refresh.` };
  if (saveError) return { ok: false, message: "The refresh ran but could not be saved." };
  if (provider === "jobber" && result.ok) {
    const lists = await syncLists(clientId, rotatingToken(clientId, "jobber"), (update.read as Snapshot).records, deadline);
    if (lists) return { ok: true, message: `${result.message} ${lists}` };
  }
  if (provider === "gohighlevel" && result.ok) {
    const lists = await syncLeadLists(
      clientId,
      () => readCrm(clientId, row, (token) => pullGhlLeads(token, row.account_id ?? "", deadline)),
      rotatingToken(clientId, "jobber"),
      deadline
    );
    if (lists) return { ok: true, message: `${result.message} ${lists}` };
  }
  return result;
}

/** Every connection, for the nightly run. */
export async function allOperating(): Promise<{ clientId: string; client: string; provider: OperatingProvider }[]> {
  const { data, error } = await table().select("client_id, provider, clients!inner(name)").is("disconnected_at", null);
  if (error) {
    if (MISSING.has(error.code)) return [];
    throw new Error(`${TABLE}: ${error.message}`);
  }
  return data.map((r) => {
    const c = (Array.isArray(r.clients) ? r.clients[0] : r.clients) as { name?: string } | null;
    return { clientId: r.client_id, client: c?.name ?? r.client_id, provider: r.provider };
  });
}
