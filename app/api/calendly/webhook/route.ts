import { after, NextResponse } from "next/server";
import { readCalendlyConfig } from "@/lib/crm/calendly";
import { recogniseClient } from "@/lib/crm/client-booking";
import { joinLink, parseDelivery, toBooking, verifyCalendlySignature } from "@/lib/crm/calendly-booking";
import { intakeAfterBooking } from "@/lib/gut-check-intake/service";
import { meetingAfterBooking } from "@/lib/meetings/service";
import { createAdminClient } from "@/lib/supabase/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Bookings and cancellations from Calendly. The signature is the only gate.
//
// Status codes matter here. Calendly retries anything but a 2xx for 24 hours
// and then turns the whole connection off, so only a failure that a retry can
// fix may answer with an error. Never answer 410: that deletes the connection.
export async function POST(req: Request) {
  const signature = req.headers.get("calendly-webhook-signature");
  if (!signature) return NextResponse.json({ error: "invalid signature" }, { status: 403 });

  let config: Awaited<ReturnType<typeof readCalendlyConfig>>;
  try {
    config = await readCalendlyConfig();
  } catch (e) {
    console.error("calendly webhook: could not read the connection:", e);
    return NextResponse.json({ error: "try again" }, { status: 503 });
  }
  if (!config) return NextResponse.json({ error: "not connected" }, { status: 503 });

  const raw = await req.text();
  if (!verifyCalendlySignature(raw, signature, config.signingKey)) {
    return NextResponse.json({ error: "invalid signature" }, { status: 403 });
  }

  const delivery = parseDelivery(raw);
  if (!delivery) {
    // Signed by Calendly but not in a shape we know. A retry would be the same.
    console.error("calendly webhook: unreadable delivery");
    return NextResponse.json({ ok: true, result: "ignored" });
  }
  if (delivery.payload.scheduled_event.event_type !== config.eventTypeUri) {
    return NextResponse.json({ ok: true, result: "ignored" });
  }

  const booking = toBooking(delivery, { connectedAt: config.connectedAt, owner: config.owner || null });
  const db = createAdminClient();
  if (booking.status === "scheduled") await recogniseClient(db, booking);
  const { data, error } = await db.rpc("crm_ingest_booking", { p: booking });
  if (error) {
    console.error("calendly webhook: could not save a booking:", error.code, error.message);
    return NextResponse.json({ error: "try again" }, { status: 500 });
  }
  // The booking is saved, so nothing after this may change the answer.
  after(intakeAfterBooking);
  after(() =>
    meetingAfterBooking({
      ...booking,
      link: joinLink(delivery),
      title: `${delivery.payload.scheduled_event.name?.trim() || "Call"} with ${`${booking.first_name} ${booking.last_name}`.trim() || booking.email}`,
    })
  );
  return NextResponse.json({ ok: true, result: data });
}
