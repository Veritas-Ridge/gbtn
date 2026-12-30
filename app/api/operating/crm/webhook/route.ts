import { NextResponse } from "next/server";
import { KeyUnavailable, readUninstall, verifyCrmWebhook } from "@/lib/operating/crm-app";
import { dropPending } from "@/lib/operating/crm-install";
import { crmUninstalled } from "@/lib/operating/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

const MAX_BYTES = 64 * 1024;

/**
 * HighLevel tells us when the app is uninstalled. The signature, over the exact
 * bytes sent, is the only gate and is checked before the body is read as JSON.
 *
 * Anything but a 2xx is sent again, up to 12 times, so only a problem that a
 * retry can fix answers with a 5xx, and handling the same one twice is harmless.
 */
export async function POST(req: Request) {
  if (Number(req.headers.get("content-length") ?? 0) > MAX_BYTES) return NextResponse.json({ error: "too large" }, { status: 413 });
  const raw = Buffer.from(await req.arrayBuffer());
  if (raw.length > MAX_BYTES) return NextResponse.json({ error: "too large" }, { status: 413 });
  try {
    if (!(await verifyCrmWebhook(raw, req.headers.get("x-ghl-signature"), req.headers.get("x-ghl-signature-kid")))) {
      return NextResponse.json({ error: "invalid signature" }, { status: 401 });
    }
    const gone = await readUninstall(raw);
    // INSTALL and everything else: the sign in itself is what connects a location.
    if (!gone) return NextResponse.json({ ok: true, result: "ignored" });
    await dropPending(gone);
    await crmUninstalled(gone);
    return NextResponse.json({ ok: true });
  } catch (e) {
    console.error("[operating/crm] webhook:", e instanceof Error ? e.message : "unknown");
    return NextResponse.json({ error: "try again" }, { status: e instanceof KeyUnavailable ? 503 : 500 });
  }
}
