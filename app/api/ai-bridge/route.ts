import { createHash, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";

// AI bridge: a shared notebook that Claude, Grok or any agent can read and
// write. Backed by ai_bridge.conversation_captures (migration 0035).
//
// Auth: `Authorization: Bearer <AI_BRIDGE_SECRET>`. It fails closed: with the
// env var unset every call returns 503. Middleware does not run under
// /api, so this check is the only gate.
//
// Token budget: the list view returns short keys and the summary only, cut to
// SUMMARY_LIST_CAP characters. It never returns transcript or raw_payload.
// A full transcript comes back only for ?id=..., cut to ?max= characters.
//
//   GET  /api/ai-bridge?limit=10&since=2026-12-01&scope=gbtn&client=floor-daddy&by=grok
//   GET  /api/ai-bridge?id=<uuid>&max=4000
//   POST /api/ai-bridge  {"from":"grok","summary":"...","scope":"gbtn"}
//
// The service-role client needs ai_bridge listed under Exposed schemas in the
// Supabase dashboard (Settings → API). anon/authenticated have no USAGE on the
// schema, so exposing it opens nothing to them.

export const dynamic = "force-dynamic";

const TABLE = "conversation_captures";
const SCOPES = new Set(["personal", "gbtn", "client"]);
const SUMMARY_LIST_CAP = 400;
const LIMIT_DEFAULT = 10;
const LIMIT_MAX = 50;
const TRANSCRIPT_DEFAULT = 4000;
const TRANSCRIPT_MAX = 20000;
const CAPS = { title: 200, summary: 2000, transcript: 200_000, source: 40, by: 40 };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function digest(s: string) {
  return createHash("sha256").update(s).digest();
}

// 503 when unset (misconfigured), 401 when wrong, null when authorized.
function deny(req: Request): NextResponse | null {
  const secret = process.env.AI_BRIDGE_SECRET ?? "";
  if (!secret) return NextResponse.json({ error: "not_configured" }, { status: 503 });
  const header = req.headers.get("authorization") ?? "";
  const bearer = header.startsWith("Bearer ") ? header.slice(7) : "";
  if (!bearer || !timingSafeEqual(digest(bearer), digest(secret))) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  return null;
}

function db() {
  return createAdminClient().schema("ai_bridge");
}

function cut(s: unknown, n: number): string | null {
  if (typeof s !== "string") return null;
  const t = s.trim();
  if (!t) return null;
  return t.length > n ? t.slice(0, n - 1) + "…" : t;
}

function intParam(v: string | null, dflt: number, max: number) {
  const n = Number.parseInt(v ?? "", 10);
  if (!Number.isFinite(n) || n < 1) return dflt;
  return Math.min(n, max);
}

function uuidOrNull(v: unknown): string | null {
  return typeof v === "string" && UUID.test(v) ? v : null;
}

export async function GET(req: Request) {
  const denied = deny(req);
  if (denied) return denied;

  const url = new URL(req.url);
  const id = url.searchParams.get("id");

  if (id) {
    if (!UUID.test(id)) return NextResponse.json({ error: "bad_id" }, { status: 400 });
    const max = intParam(url.searchParams.get("max"), TRANSCRIPT_DEFAULT, TRANSCRIPT_MAX);
    const { data, error } = await db()
      .from(TABLE)
      .select("id,recorded_at,source,created_by_agent,scope,client_slug,title,summary,action_items,transcript")
      .eq("id", id)
      .maybeSingle();
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    if (!data) return NextResponse.json({ error: "not_found" }, { status: 404 });
    return NextResponse.json({
      id: data.id,
      at: data.recorded_at,
      from: data.source,
      by: data.created_by_agent,
      scope: data.scope,
      client: data.client_slug,
      title: data.title,
      summary: data.summary,
      actions: data.action_items,
      transcript: cut(data.transcript, max),
      transcript_len: typeof data.transcript === "string" ? data.transcript.length : 0,
    });
  }

  const limit = intParam(url.searchParams.get("limit"), LIMIT_DEFAULT, LIMIT_MAX);
  let q = db()
    .from(TABLE)
    .select("id,recorded_at,source,created_by_agent,scope,client_slug,title,summary,action_items")
    .order("recorded_at", { ascending: false })
    .limit(limit);

  const since = url.searchParams.get("since");
  if (since) {
    const t = Date.parse(since);
    if (Number.isNaN(t)) return NextResponse.json({ error: "bad_since" }, { status: 400 });
    q = q.gte("recorded_at", new Date(t).toISOString());
  }
  const scope = url.searchParams.get("scope");
  if (scope) {
    if (!SCOPES.has(scope)) return NextResponse.json({ error: "bad_scope" }, { status: 400 });
    q = q.eq("scope", scope);
  }
  const client = url.searchParams.get("client");
  if (client) q = q.eq("client_slug", client);
  const by = url.searchParams.get("by");
  if (by) q = q.eq("created_by_agent", by);

  const { data, error } = await q;
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  // Short keys and no nulls keep each item small in an agent's context.
  const items = (data ?? []).map((r) => {
    const o: Record<string, unknown> = { id: r.id, at: r.recorded_at, from: r.source };
    if (r.created_by_agent) o.by = r.created_by_agent;
    if (r.scope !== "gbtn") o.scope = r.scope;
    if (r.client_slug) o.client = r.client_slug;
    if (r.title) o.title = r.title;
    const s = cut(r.summary, SUMMARY_LIST_CAP);
    if (s) o.summary = s;
    if (Array.isArray(r.action_items) && r.action_items.length) o.actions = r.action_items;
    return o;
  });
  return NextResponse.json({ items });
}

export async function POST(req: Request) {
  const denied = deny(req);
  if (denied) return denied;

  let body: Record<string, unknown>;
  try {
    const parsed: unknown = await req.json();
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error();
    body = parsed as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "bad_json" }, { status: 400 });
  }

  const source = cut(body.from ?? body.source, CAPS.source);
  const summary = cut(body.summary, CAPS.summary);
  const transcript = cut(body.transcript, CAPS.transcript);
  if (!source) return NextResponse.json({ error: "from_required" }, { status: 400 });
  if (!summary && !transcript) {
    return NextResponse.json({ error: "summary_or_transcript_required" }, { status: 400 });
  }

  const scope = typeof body.scope === "string" ? body.scope : "gbtn";
  if (!SCOPES.has(scope)) return NextResponse.json({ error: "bad_scope" }, { status: 400 });
  const client = cut(body.client ?? body.client_slug, 80);
  if (scope === "client" && !client) {
    return NextResponse.json({ error: "client_required_for_client_scope" }, { status: 400 });
  }

  let recordedAt = new Date().toISOString();
  if (typeof body.at === "string") {
    const t = Date.parse(body.at);
    if (Number.isNaN(t)) return NextResponse.json({ error: "bad_at" }, { status: 400 });
    recordedAt = new Date(t).toISOString();
  }

  const actions = Array.isArray(body.actions) ? body.actions.slice(0, 50) : null;
  const duration =
    typeof body.duration_seconds === "number" && body.duration_seconds >= 0
      ? Math.round(body.duration_seconds)
      : null;

  const row = {
    source,
    external_id: cut(body.external_id, 200),
    scope,
    client_slug: scope === "personal" ? null : client,
    title: cut(body.title, CAPS.title),
    recorded_at: recordedAt,
    duration_seconds: duration,
    summary,
    transcript,
    action_items: actions,
    contact_id: uuidOrNull(body.contact_id),
    company_id: uuidOrNull(body.company_id),
    deal_id: uuidOrNull(body.deal_id),
    created_by_agent: cut(body.by, CAPS.by) ?? source,
  };

  const { data, error } = await db().from(TABLE).insert(row).select("id").single();
  if (error) {
    // A retried push with the same external_id is a success, not an error.
    if (error.code === "23505" && row.external_id) {
      return NextResponse.json({ ok: true, duplicate: true });
    }
    if (error.code === "23503") {
      return NextResponse.json({ error: "unknown_client_or_crm_id" }, { status: 400 });
    }
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  return NextResponse.json({ ok: true, id: data.id });
}
