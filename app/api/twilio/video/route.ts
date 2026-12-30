import { NextResponse } from "next/server";
import { validateTwilioSignature } from "@/lib/crm/twilio";
import { onRoomEvent } from "@/lib/meetings/service";

// Twilio Video telling us who came and went, and when a room closes. The
// signature is the only gate. Set per room in lib/meetings/video.ts, so there
// is nothing to paste into the Twilio Console.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
/** A room closing writes its notes after the response. */
export const maxDuration = 300;

function fullUrl(req: Request): string {
  const h = req.headers;
  const proto = h.get("x-forwarded-proto") ?? "https";
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "";
  const { pathname, search } = new URL(req.url);
  return `${proto}://${host}${pathname}${search}`;
}

export async function POST(req: Request) {
  const p = Object.fromEntries(new URLSearchParams(await req.text())) as Record<string, string>;
  if (!(await validateTwilioSignature(fullUrl(req), p, req.headers.get("x-twilio-signature")))) {
    return NextResponse.json({ error: "invalid signature" }, { status: 403 });
  }
  if (p.RoomSid && p.StatusCallbackEvent) {
    const at = Number.isNaN(Date.parse(p.Timestamp ?? "")) ? new Date().toISOString() : p.Timestamp;
    try {
      await onRoomEvent({
        event: p.StatusCallbackEvent,
        roomSid: p.RoomSid,
        participantSid: p.ParticipantSid,
        identity: /^[0-9a-f-]{36}$/.test(p.ParticipantIdentity ?? "") ? p.ParticipantIdentity : undefined,
        seconds: Number(p.ParticipantDuration) || 0,
        at,
      });
    } catch (e) {
      console.error("[meetings] room event:", p.StatusCallbackEvent, e instanceof Error ? e.message : "failed");
      return NextResponse.json({ error: "try again" }, { status: 500 });
    }
  }
  return NextResponse.json({ ok: true });
}
