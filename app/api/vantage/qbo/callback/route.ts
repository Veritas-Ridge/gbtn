import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { getSession, sessionCan } from "@/lib/auth";
import { checkState, exchangeCode, FIRM, STATE_COOKIE, STATE_COOKIE_PATH } from "@/lib/vantage/qbo/oauth";
import { connectHome, touchIntake } from "@/lib/gut-check-intake/service";
import { saveConnection } from "@/lib/vantage/service";
import { saveFirmConnection, syncFirmBilling } from "@/lib/crm/billing/service";
import { createAdminClient } from "@/lib/supabase/admin";

export const maxDuration = 120;

/**
 * Intuit sends the person back here after Sign in with Intuit. The signed
 * state must match the nonce cookie set by /connect on this same browser,
 * belong to this signed-in person, and be under ten minutes old. Access to
 * the client is checked again here, not trusted from the state.
 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const jar = await cookies();
  const nonce = jar.get(STATE_COOKIE)?.value;
  jar.delete({ name: STATE_COOKIE, path: STATE_COOKIE_PATH });

  const session = await getSession();
  if (!session) return NextResponse.redirect(new URL("/login", req.url));

  const back = async (clientId: string | null, q: string) =>
    clientId === FIRM ? NextResponse.redirect(new URL(`/portal/crm/profit?${q}`, req.url)) :
    NextResponse.redirect(new URL(`${await connectHome(clientId, session.isAdmin)}${clientId ? `?client=${encodeURIComponent(clientId)}&` : "?"}${q}`, req.url));

  const state = checkState(url.searchParams.get("state"), nonce, session.user.id);
  const denied = url.searchParams.get("error");
  if (denied) return back(state?.c ?? null, denied === "access_denied" ? "qbo=cancelled" : "qbo=error");

  const code = url.searchParams.get("code");
  const realmId = url.searchParams.get("realmId");
  if (!state || !code || !realmId) return back(state?.c ?? null, "qbo=expired");
  if (state.c === FIRM) {
    if (!session.isAdmin) return NextResponse.redirect(new URL("/portal", req.url));
    try {
      const db = createAdminClient();
      await saveFirmConnection(db, { realmId, tokens: await exchangeCode(code), userId: session.user.id });
      // A first read that fails is recorded on the connection and shown on the page.
      await syncFirmBilling(db).catch(() => undefined);
      return back(FIRM, "qbo=connected");
    } catch (e) {
      console.error("[crm/firm-qbo] connect failed:", e instanceof Error ? e.message : "unknown");
      return back(FIRM, `qbo=error&message=${encodeURIComponent((e instanceof Error ? e.message : "QuickBooks connection failed.").slice(0, 200))}`);
    }
  }
  if (!sessionCan(session, state.c, "manage_users")) return NextResponse.redirect(new URL("/portal", req.url));

  try {
    const tokens = await exchangeCode(code);
    await saveConnection({ clientId: state.c, realmId, tokens, userId: session.user.id });
    await touchIntake(state.c);
  } catch (e) {
    console.error("[vantage/qbo] connect failed:", e);
    const message = e instanceof Error ? e.message : "QuickBooks connection failed.";
    return back(state.c, `qbo=error&message=${encodeURIComponent(message.slice(0, 200))}`);
  }
  return back(state.c, "qbo=connected");
}
