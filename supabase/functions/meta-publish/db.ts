// Thin wrapper over this project's REST and Storage APIs, using the service role
// key Supabase gives every Edge Function. RLS is bypassed, so handler.ts checks
// the bearer secret before anything here runs.

const base = () => Deno.env.get("SUPABASE_URL")!;
const key = () => Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

// deno-lint-ignore no-explicit-any
type Json = any;

async function send(path: string, init: RequestInit & { headers?: Record<string, string> }) {
  let res: Response;
  let text: string;
  try {
    res = await fetch(base() + path, {
      ...init,
      headers: { apikey: key(), Authorization: `Bearer ${key()}`, ...init.headers },
      signal: AbortSignal.timeout(30_000),
    });
    text = await res.text();
  } catch {
    throw new Error("Could not reach the Supabase project.");
  }
  if (!res.ok) throw new Error(`Supabase ${res.status}: ${text.slice(0, 300)}`);
  return text ? JSON.parse(text) : null;
}

const json = (method: string, body: Json, prefer: string) => ({
  method,
  headers: { "Content-Type": "application/json", Prefer: prefer },
  body: JSON.stringify(body),
});

export const db = {
  select: (table: string, query: Record<string, string>): Promise<Json[]> =>
    send(`/rest/v1/${table}?${new URLSearchParams(query)}`, { method: "GET" }),
  insert: (table: string, row: Json) =>
    send(`/rest/v1/${table}`, json("POST", row, "return=minimal")),
  insertIfNew: (table: string, conflict: string, row: Json) =>
    send(`/rest/v1/${table}?on_conflict=${conflict}`,
      json("POST", row, "return=minimal,resolution=ignore-duplicates")),
  update: (table: string, query: Record<string, string>, row: Json): Promise<Json[]> =>
    send(`/rest/v1/${table}?${new URLSearchParams(query)}`,
      json("PATCH", row, "return=representation")),
  rpc: (fn: string, args: Json): Promise<Json> =>
    send(`/rest/v1/rpc/${fn}`, json("POST", args, "return=representation")),
};

/** Upload to the public bucket and return the URL Meta will fetch. */
export async function uploadMedia(path: string, bytes: Uint8Array, contentType: string) {
  await send(`/storage/v1/object/meta-media/${path}`, {
    method: "POST",
    headers: { "Content-Type": contentType, "x-upsert": "true" },
    body: bytes as BodyInit,
  });
  return publicUrl(path);
}

export const publicUrl = (path: string) => `${base()}/storage/v1/object/public/meta-media/${path}`;
