import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { microsoftConfig, startMailSignIn, STATE_COOKIE, STATE_COOKIE_PATH, STATE_TTL_MS } from "@/lib/crm/mail/microsoft";

// Start Microsoft sign-in for the signed-in staff member's own mailbox.
// Nothing gates /api/* in this app, so the gate is here.
export async function GET(req: Request) {
  const session = await getSession();
  if (!session?.isStaff) return NextResponse.redirect(new URL("/team", req.url));
  const back = (q: string) => NextResponse.redirect(new URL(`/portal/crm?mail=${q}`, req.url));
  try {
    const cfg = await microsoftConfig();
    if (!cfg) return back("not_configured");
    const { url, nonce } = startMailSignIn(cfg, session.user.id);
    const res = NextResponse.redirect(url);
    res.cookies.set(STATE_COOKIE, nonce, {
      httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: STATE_COOKIE_PATH,
      maxAge: Math.floor(STATE_TTL_MS / 1000),
    });
    return res;
  } catch (e) {
    console.error("[crm/mail] connect", e instanceof Error ? e.message : "failed");
    return back("error");
  }
}
