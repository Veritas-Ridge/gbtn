import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { checkMailState, microsoftConfig, STATE_COOKIE, STATE_COOKIE_PATH } from "@/lib/crm/mail/microsoft";
import { connectMailbox, syncMailboxes } from "@/lib/crm/mail/sync";
import { createAdminClient } from "@/lib/supabase/admin";

export const maxDuration = 120;

// Microsoft sends the person back here. The signed state must match the nonce
// cookie from /connect in this browser and belong to this signed-in person.
export async function GET(req: Request) {
  const url = new URL(req.url);
  const jar = await cookies();
  const nonce = jar.get(STATE_COOKIE)?.value;
  jar.delete({ name: STATE_COOKIE, path: STATE_COOKIE_PATH });
  const back = (q: string) => NextResponse.redirect(new URL(`/portal/crm?mail=${q}`, req.url));

  const session = await getSession();
  if (!session?.isStaff) return NextResponse.redirect(new URL("/team", req.url));
  if (url.searchParams.get("error")) return back(url.searchParams.get("error") === "access_denied" ? "cancelled" : "error");
  const code = url.searchParams.get("code");
  if (!code || !checkMailState(url.searchParams.get("state"), nonce, session.user.id)) return back("expired");
  try {
    const cfg = await microsoftConfig();
    if (!cfg) return back("not_configured");
    const db = createAdminClient();
    await connectMailbox(db, cfg, session.user.id, code);
    // A first read that fails is recorded on the connection; the schedule retries it.
    await syncMailboxes(db, { userId: session.user.id }).catch(() => undefined);
    return back("connected");
  } catch (e) {
    console.error("[crm/mail] callback", e instanceof Error ? e.message : "failed");
    return back("error");
  }
}
