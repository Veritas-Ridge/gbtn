import { NextResponse } from "next/server";
import { getSession, sessionCan } from "@/lib/auth";
import { connectHome } from "@/lib/gut-check-intake/service";
import { createAdminClient } from "@/lib/supabase/admin";
import { qboConfigured } from "@/lib/vantage/qbo/config";
import { FIRM, startAuthorization, STATE_COOKIE, STATE_COOKIE_PATH, STATE_TTL_MS } from "@/lib/vantage/qbo/oauth";

/**
 * Start Sign in with Intuit for one client: GET /api/vantage/qbo/connect?client=<id>.
 * ?client=firm connects GBTN's own company instead; it shares this route and
 * callback so there's one redirect address to register with Intuit.
 *
 * Nothing gates /api/* in this app (middleware only sniffs /portal cookies),
 * so the gate is here: a signed-in GBTN admin, or that client's own admin
 * (manage_users). Responds with redirects, never JSON, because a browser
 * follows this link.
 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const clientId = url.searchParams.get("client") ?? "";
  const session = await getSession();
  if (!session) return NextResponse.redirect(new URL("/login", req.url));
  if (clientId === FIRM) {
    // GBTN's own books, for Acquire's Profit page. Platform admins only.
    if (!session.isAdmin) return NextResponse.redirect(new URL("/portal", req.url));
    if (!qboConfigured()) return NextResponse.redirect(new URL("/portal/crm/profit?qbo=not_configured", req.url));
    return withNonce(startAuthorization({ clientId: FIRM, userId: session.user.id }));
  }
  if (!/^[0-9a-f-]{36}$/i.test(clientId) || !sessionCan(session, clientId, "manage_users")) {
    return NextResponse.redirect(new URL("/portal", req.url));
  }
  const { data: client } = await createAdminClient().from("clients").select("id").eq("id", clientId).maybeSingle();
  if (!client) return NextResponse.redirect(new URL("/portal", req.url));
  if (!qboConfigured()) return NextResponse.redirect(new URL(`${await connectHome(clientId, session.isAdmin)}?client=${encodeURIComponent(clientId)}&qbo=not_configured`, req.url));

  return withNonce(startAuthorization({ clientId, userId: session.user.id }));
}

function withNonce({ url, nonce }: { url: string; nonce: string }) {
  const res = NextResponse.redirect(url);
  res.cookies.set(STATE_COOKIE, nonce, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: STATE_COOKIE_PATH,
    maxAge: Math.floor(STATE_TTL_MS / 1000),
  });
  return res;
}
