import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { seal, unseal } from "@/lib/vantage/qbo/crypto";
import { findWorkspace, OperatingError, pullClockify } from "./clockify";
import { ghlLocation, pullGhl } from "./gohighlevel";
import { housecallCompany, pullHousecall } from "./housecallpro";
import { exchangeJobberCode, jobberAccount, pullJobber, refreshJobber, type JobberTokens } from "./jobber";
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
  gohighlevel: "GoHighLevel",
};

export type OperatingConnection = {
  provider: OperatingProvider;
  accountName: string | null;
  read: Snapshot | null;
  readAt: string | null;
  lastError: string | null;
};

const TABLE = "operating_connections";
const MISSING = new Set(["PGRST205", "42P01"]);
const table = () => createAdminClient().from(TABLE);

/** Every system connected for a client, or null while migration 0049 hasn't been run. */
export async function listOperating(clientId: string): Promise<OperatingConnection[] | null> {
  const { data, error } = await table().select("provider, account_name, read, read_at, last_error").eq("client_id", clientId).order("provider");
  if (error) {
    if (MISSING.has(error.code)) return null;
    throw new Error(`${TABLE}: ${error.message}`);
  }
  return data.map((r) => ({ provider: r.provider, accountName: r.account_name, read: r.read, readAt: r.read_at, lastError: r.last_error }));
}

async function save(clientId: string, provider: OperatingProvider, row: Record<string, unknown>) {
  const { error } = await table().upsert(
    { client_id: clientId, provider, connected_at: new Date().toISOString(), token_lock_until: null, last_error: null, ...row },
    { onConflict: "client_id,provider" }
  );
  // 23514: the provider list in the database is still 0049's.
  if (error?.code === "23514") throw new OperatingError(`${PROVIDER_NAME[provider]} isn't switched on yet: migration 0050 has to be run first.`);
  if (error) throw new OperatingError(MISSING.has(error.code) ? "The database isn't ready for this yet: migration 0049 has to be run first." : "The connection could not be saved.");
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
  await save(clientId, "jobber", {
    account_id: account.id,
    account_name: account.name,
    ...sealed(t),
    connected_by: userId,
    ...(keep ? {} : { read: null, read_at: null }),
  });
}

export async function disconnectOperating(clientId: string, provider: OperatingProvider): Promise<void> {
  const { error } = await table().delete().eq("client_id", clientId).eq("provider", provider);
  if (error) throw new OperatingError("The connection could not be removed.");
}

const sealed = (t: JobberTokens) => ({ secret: seal(t.refresh), access_token: seal(t.access), access_expires_at: t.expiresAt });

/**
 * A working Jobber access token. Jobber's refresh tokens rotate, and using an old
 * one can end the connection, so only the request holding the lock refreshes and
 * everyone else waits for what it saved.
 */
function jobberToken(clientId: string) {
  let stale: string | null = null;
  let last: string | null = null;
  const row = () => table().select("secret, access_token, access_expires_at").eq("client_id", clientId).eq("provider", "jobber").maybeSingle();

  return async (force: boolean): Promise<string> => {
    // Forced after a 401: the token just used is no good, whatever its expiry says.
    if (force) stale = last;
    for (let tries = 0; tries < 20; tries++) {
      const { data, error } = await row();
      if (error || !data) throw new OperatingError("Jobber is no longer connected.");
      const access = data.access_token ? unseal(data.access_token) : null;
      if (access && access !== stale && Date.parse(data.access_expires_at ?? "") > Date.now() + 120_000) return (last = access);

      const nowIso = new Date().toISOString();
      const { data: claimed, error: lockError } = await table()
        .update({ token_lock_until: new Date(Date.now() + 60_000).toISOString() })
        .eq("client_id", clientId)
        .eq("provider", "jobber")
        .eq("secret", data.secret)
        .or(`token_lock_until.is.null,token_lock_until.lt.${nowIso}`)
        .select("provider");
      if (lockError) throw new OperatingError("The Jobber sign-in could not be refreshed.");
      if (!claimed?.length) {
        await new Promise((r) => setTimeout(r, 1000));
        continue;
      }
      try {
        const t = await refreshJobber(unseal(data.secret));
        const { error: saveError } = await table()
          .update({ ...sealed(t), token_lock_until: null })
          .eq("client_id", clientId)
          .eq("provider", "jobber");
        if (saveError) throw new OperatingError("Jobber's new sign-in could not be saved. Connect Jobber again.");
        return (last = t.access);
      } catch (e) {
        await table().update({ token_lock_until: null }).eq("client_id", clientId).eq("provider", "jobber");
        throw e;
      }
    }
    throw new OperatingError("Jobber's sign-in is being refreshed elsewhere. Try again in a minute.");
  };
}

function pull(clientId: string, provider: OperatingProvider, row: { account_id: string | null; secret: string }, deadline: number): Promise<Snapshot> {
  switch (provider) {
    case "clockify":
      return pullClockify(unseal(row.secret), row.account_id ?? "");
    case "jobber":
      return pullJobber(jobberToken(clientId), deadline);
    case "housecallpro":
      return pullHousecall(unseal(row.secret), deadline);
    case "gohighlevel":
      return pullGhl(unseal(row.secret), row.account_id ?? "", deadline);
  }
}

export type SyncResult = { ok: boolean; message: string };

/** Read the system again. A failed or short pull leaves the last good read showing. */
export async function syncOperating(clientId: string, provider: OperatingProvider, deadline = Date.now() + 200_000): Promise<SyncResult> {
  const { data: row, error } = await table().select("account_id, secret, read").eq("client_id", clientId).eq("provider", provider).maybeSingle();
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
  const { error: saveError } = await table().update({ ...update, last_attempt_at: at }).eq("client_id", clientId).eq("provider", provider);
  if (saveError) return { ok: false, message: "The refresh ran but could not be saved." };
  return result;
}

/** Every connection, for the nightly run. */
export async function allOperating(): Promise<{ clientId: string; client: string; provider: OperatingProvider }[]> {
  const { data, error } = await table().select("client_id, provider, clients!inner(name)");
  if (error) {
    if (MISSING.has(error.code)) return [];
    throw new Error(`${TABLE}: ${error.message}`);
  }
  return data.map((r) => {
    const c = (Array.isArray(r.clients) ? r.clients[0] : r.clients) as { name?: string } | null;
    return { clientId: r.client_id, client: c?.name ?? r.client_id, provider: r.provider };
  });
}
