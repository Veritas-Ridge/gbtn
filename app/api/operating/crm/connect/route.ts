import { NextResponse } from "next/server";
import { getSession, sessionCan } from "@/lib/auth";
import { connectHome } from "@/lib/gut-check-intake/service";
import { CRM_STATE_COOKIE, CRM_STATE_PATH, CRM_STATE_TTL_MS, startCrm } from "@/lib/operating/crm-app";
import { listOperating } from "@/lib/operating/service";

/**
 * Start a HighLevel sign in. With ?client=<id> it's for that workspace, and only
 * a GBTN admin or that client's own admin may start it. Without one, anybody may:
 * nothing is attached until they sign in and confirm at /connect/crm.
 */
export async function GET(req: Request) {
  const clientId = new URL(req.url).searchParams.get("client");
  const session = await getSession();
  if (clientId !== null) {
    if (!session) return NextResponse.redirect(new URL("/login", req.url));
    if (!/^[0-9a-f-]{36}$/i.test(clientId) || !sessionCan(session, clientId, "manage_users")) return NextResponse.redirect(new URL("/portal", req.url));
  }
  const back = async (q: string) =>
    NextResponse.redirect(new URL(clientId ? `${await connectHome(clientId, Boolean(session?.isAdmin))}?client=${clientId}&crm=${q}` : `/connect/crm?problem=${q}`, req.url));
  try {
    // Checked before the sign in, not after: the code HighLevel sends back works once.
    if (clientId && (await listOperating(clientId)) === null) return back("not_ready");
    const { url, nonce } = await startCrm(clientId, session?.user.id ?? null);
    const res = NextResponse.redirect(url);
    res.cookies.set(CRM_STATE_COOKIE, nonce, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: CRM_STATE_PATH,
      maxAge: CRM_STATE_TTL_MS / 1000,
    });
    return res;
  } catch (e) {
    console.error("[operating/crm] connect:", e instanceof Error ? e.message : "unknown");
    return back("not_ready");
  }
}
