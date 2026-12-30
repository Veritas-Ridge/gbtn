import { NextResponse } from "next/server";
import { getSession, sessionCan } from "@/lib/auth";
import { JOBBER_STATE_COOKIE, JOBBER_STATE_PATH, JOBBER_STATE_TTL_MS, startJobber } from "@/lib/operating/jobber";
import { connectHome } from "@/lib/gut-check-intake/service";
import { listOperating } from "@/lib/operating/service";

/**
 * Start a Jobber sign-in for one client: GET /api/operating/jobber/connect?client=<id>.
 * Nothing gates /api/* in this app, so the gate is here: a GBTN admin or that
 * client's own admin. Answers with redirects because a browser follows the link.
 */
export async function GET(req: Request) {
  const clientId = new URL(req.url).searchParams.get("client") ?? "";
  const session = await getSession();
  if (!session) return NextResponse.redirect(new URL("/login", req.url));
  if (!/^[0-9a-f-]{36}$/i.test(clientId) || !sessionCan(session, clientId, "manage_users")) {
    return NextResponse.redirect(new URL("/portal", req.url));
  }
  const back = async (q: string) => NextResponse.redirect(new URL(`${await connectHome(clientId, session.isAdmin)}?client=${clientId}&jobber=${q}`, req.url));
  try {
    // Checked before the sign-in, not after: the code Jobber sends back works once.
    if ((await listOperating(clientId)) === null) return back("not_ready");
    const { url, nonce } = await startJobber(clientId, session.user.id);
    const res = NextResponse.redirect(url);
    res.cookies.set(JOBBER_STATE_COOKIE, nonce, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: JOBBER_STATE_PATH,
      maxAge: JOBBER_STATE_TTL_MS / 1000,
    });
    return res;
  } catch (e) {
    console.error("[operating/jobber] connect:", e instanceof Error ? e.message : "unknown");
    return back("not_configured");
  }
}
