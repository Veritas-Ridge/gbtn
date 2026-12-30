import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { getSession, sessionCan } from "@/lib/auth";
import { connectHome, touchIntake } from "@/lib/gut-check-intake/service";
import { checkCrmState, CRM_STATE_COOKIE, CRM_STATE_PATH, exchangeCrmCode, NotOneLocation, type CrmInstall } from "@/lib/operating/crm-app";
import { asConnection, CLAIM_COOKIE, CLAIM_PATH, CLAIM_TTL_MS, locationName, savePending } from "@/lib/operating/crm-install";
import { connectCrm, LocationTaken, syncOperating } from "@/lib/operating/service";

export const maxDuration = 300;

/**
 * HighLevel sends people back here, from two places:
 *
 *   Connect in Vantage     carries our signed state. It has to be fresh, ours, and
 *                          match this browser's cookie, or nothing is exchanged.
 *   The Marketplace        may carry no state at all, so nothing shows who began
 *                          it. The install waits at /connect/crm until a signed in
 *                          person sees the location's name and confirms.
 *
 * Only the first kind, for the same person who is still that workspace's admin,
 * is attached straight away.
 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const jar = await cookies();
  const nonce = jar.get(CRM_STATE_COOKIE)?.value;
  jar.delete({ name: CRM_STATE_COOKIE, path: CRM_STATE_PATH });

  const go = (path: string) => NextResponse.redirect(new URL(path, req.url));
  const session = await getSession();
  const raw = url.searchParams.get("state");
  const state = raw ? checkCrmState(raw, nonce) : null;
  if (raw && !state) return go("/connect/crm?problem=expired");

  const mine = state?.c && session && state.u === session.user.id && sessionCan(session, state.c, "manage_users") ? state.c : null;
  const back = async (q: string) => go(mine ? `${await connectHome(mine, session!.isAdmin)}?client=${mine}&crm=${q}` : `/connect/crm?problem=${q}`);

  if (url.searchParams.get("error")) return back("cancelled");
  const code = url.searchParams.get("code");
  if (!code) return back("expired");

  let install: CrmInstall;
  try {
    install = await exchangeCrmCode(code);
  } catch (e) {
    if (e instanceof NotOneLocation) return back("one_location");
    console.error("[operating/crm] callback:", e instanceof Error ? e.message : "unknown");
    return back("error");
  }

  try {
    if (mine) {
      await connectCrm(mine, asConnection(install, await locationName(install)), session!.user.id);
      // A first read that fails is recorded on the connection and shown on the page.
      await syncOperating(mine, "gohighlevel").catch(() => null);
      await touchIntake(mine);
      const home = await connectHome(mine, session!.isAdmin);
      return go(home === "/portal/get-started" ? `${home}?client=${mine}&crm=connected` : `/portal/pipeline?client=${mine}&crm=connected`);
    }
    // Tied to whoever began it or is signed in now; to nobody when it's neither.
    const claim = await savePending(install, state?.u ?? session?.user.id ?? null);
    const res = go("/connect/crm");
    res.cookies.set(CLAIM_COOKIE, claim, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: CLAIM_PATH,
      maxAge: CLAIM_TTL_MS / 1000,
    });
    return res;
  } catch (e) {
    console.error("[operating/crm] callback:", e instanceof Error ? e.message : "unknown");
    return back(e instanceof LocationTaken ? "taken" : mine ? "other_location" : "error");
  }
}
