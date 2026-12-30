import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { getSession, sessionCan } from "@/lib/auth";
import { checkJobberState, JOBBER_STATE_COOKIE, JOBBER_STATE_PATH } from "@/lib/operating/jobber";
import { connectHome, touchIntake } from "@/lib/gut-check-intake/service";
import { connectJobber, syncOperating } from "@/lib/operating/service";

export const maxDuration = 300;

/**
 * Jobber sends the person back here. The signed state must match the cookie from
 * /connect on this same browser and belong to this person, and access to the
 * client is checked again, not trusted from the state.
 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const jar = await cookies();
  const nonce = jar.get(JOBBER_STATE_COOKIE)?.value;
  jar.delete({ name: JOBBER_STATE_COOKIE, path: JOBBER_STATE_PATH });

  const session = await getSession();
  if (!session) return NextResponse.redirect(new URL("/login", req.url));
  const state = checkJobberState(url.searchParams.get("state"), nonce, session.user.id);
  const back = async (q: string) =>
    NextResponse.redirect(new URL(`${await connectHome(state && sessionCan(session, state.c, "manage_users") ? state.c : null, session.isAdmin)}?${state ? `client=${state.c}&` : ""}jobber=${q}`, req.url));

  if (state && !sessionCan(session, state.c, "manage_users")) return NextResponse.redirect(new URL("/portal", req.url));
  if (url.searchParams.get("error")) return back("cancelled");
  const code = url.searchParams.get("code");
  if (!state || !code) return back("expired");

  try {
    await connectJobber(state.c, code, session.user.id);
  } catch (e) {
    console.error("[operating/jobber] callback:", e instanceof Error ? e.message : "unknown");
    return back("error");
  }
  // A first read that fails is recorded on the connection and shown on the page.
  const first = await syncOperating(state.c, "jobber").catch(() => null);
  await touchIntake(state.c);
  return back(first?.ok ? "connected" : "connected_no_read");
}
