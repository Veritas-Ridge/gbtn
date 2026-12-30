import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { channelOf } from "@/lib/attribution";
import { companyName } from "@/lib/crm/company-name";

// Reads what Calendly sends. Nothing here touches the network or the database,
// so it can be checked on its own.

/**
 * Calendly signs `t.rawBody` and sends `t=<seconds>,v1=<hex>`. There is no
 * short age limit on purpose: Calendly retries for 24 hours and doesn't say
 * whether a retry is signed again. A replay does nothing, because each booking
 * is only ever applied once.
 */
export function verifyCalendlySignature(raw: string, header: string | null, key: string): boolean {
  if (!header || !key) return false;
  const parts = new Map(
    header.split(",").map((p) => {
      const i = p.indexOf("=");
      return [p.slice(0, i).trim(), p.slice(i + 1).trim()] as const;
    })
  );
  const t = parts.get("t") ?? "";
  const given = Buffer.from(parts.get("v1") ?? "", "hex");
  if (!/^\d+$/.test(t)) return false;
  const wanted = createHmac("sha256", key).update(`${t}.${raw}`).digest();
  return given.length === wanted.length && timingSafeEqual(given, wanted);
}

const text = z.string().nullish();

const delivery = z.object({
  event: z.string(),
  payload: z.object({
    uri: z.string().min(1),
    email: z.string().min(3),
    name: text,
    first_name: text,
    last_name: text,
    timezone: text,
    created_at: text,
    text_reminder_number: text,
    rescheduled: z.boolean().nullish(),
    old_invitee: text,
    questions_and_answers: z.array(z.object({ question: text, answer: text })).nullish(),
    tracking: z
      .object({ utm_source: text, utm_medium: text, utm_campaign: text, utm_content: text, utm_term: text })
      .nullish(),
    cancellation: z.object({ reason: text, canceler_type: text }).nullish(),
    scheduled_event: z.object({
      name: text,
      start_time: z.string(),
      end_time: text,
      event_type: text,
      location: z.object({ join_url: text, location: text }).nullish().catch(null),
    }),
  }),
});

export type CalendlyDelivery = z.infer<typeof delivery>;

/** Null for anything that isn't a booking or a cancellation. */
export function parseDelivery(raw: string): CalendlyDelivery | null {
  try {
    const d = delivery.safeParse(JSON.parse(raw));
    if (!d.success) return null;
    return d.data.event === "invitee.created" || d.data.event === "invitee.canceled" ? d.data : null;
  } catch {
    return null;
  }
}

/** Zoom and the like send join_url. A link typed in as a custom location comes as text. */
export function joinLink(d: CalendlyDelivery): string {
  const l = d.payload.scheduled_event.location;
  return trimmed(l?.join_url, 500) || trimmed(l?.location, 500);
}

/** Shapes a delivery into what crm_ingest_booking() takes. */
export function toBooking(d: CalendlyDelivery, opts: { connectedAt: string; owner: string | null }) {
  const p = d.payload;
  const ev = p.scheduled_event;
  const status =
    d.event === "invitee.created" ? "scheduled" : p.rescheduled ? "rescheduled" : "cancelled";

  const answers = (p.questions_and_answers ?? [])
    .map((q) => ({ question: oneLine(q.question, 300), answer: trimmed(q.answer, 2000) }))
    .filter((q) => q.question && q.answer);
  const answerTo = (re: RegExp) => answers.find((q) => re.test(q.question))?.answer ?? "";
  const heardFrom = oneLine(answerTo(/hear about|find us|referred/i), 200);

  const full = oneLine(p.name, 200);
  const first = oneLine(p.first_name, 100) || full.split(" ")[0];
  const last = oneLine(p.last_name, 100) || full.split(" ").slice(1).join(" ");

  const attribution = attributionFrom(p.tracking, heardFrom);
  const reason = trimmed(p.cancellation?.reason, 1000);
  const when = phoenixTime(ev.start_time);
  const what = oneLine(ev.name, 200) || "Calendly call";
  const join = joinLink(d);

  const lines = [
    `When: ${when}`,
    p.timezone && p.timezone !== "America/Phoenix" ? `Their time zone: ${oneLine(p.timezone, 60)}` : "",
    join?.startsWith("https://") ? `Join: ${oneLine(join, 500)}` : "",
    status === "cancelled"
      ? `Cancelled by ${p.cancellation?.canceler_type === "host" ? "us" : "them"}${reason ? `: ${reason}` : ""}`
      : "",
    ...answers.map((q) => `${q.question}${/[?:]$/.test(q.question) ? "" : ":"} ${q.answer}`),
    attribution.channel
      ? `Found us through: ${attribution.channel}${attribution.campaign ? `, campaign ${attribution.campaign}` : ""}`
      : "",
    attribution.first_page ? `First page: ${attribution.first_page}` : "",
    attribution.clicked_on ? `Booked from: ${attribution.clicked_on}` : "",
  ];

  return {
    invitee_uri: p.uri,
    old_invitee_uri: p.old_invitee ?? null,
    status,
    email: p.email.trim().toLowerCase(),
    first_name: first,
    last_name: last,
    phone: oneLine(p.text_reminder_number, 40) || oneLine(answerTo(/\b(phone|cell|mobile)\b/i), 40),
    company: companyName(oneLine(answerTo(/\bcompany\b|business name|name of (your|the) business/i), 160)),
    starts_at: ev.start_time,
    ends_at: ev.end_time ?? null,
    booked_at: p.created_at ?? null,
    subject: `${status === "cancelled" ? "Cancelled" : "Booked"}: ${what} · ${when}`,
    body: lines.filter(Boolean).join("\n"),
    meta: {
      provider: "calendly",
      booking_status: status,
      starts_at: ev.start_time,
      revenue_stage: oneLine(answerTo(/revenue/i), 100) || null,
      attribution,
    },
    owner: opts.owner,
    // A call booked before we were connected was never recorded, so its
    // cancellation shouldn't create a lead.
    create_if_missing: !p.created_at || new Date(p.created_at) >= new Date(opts.connectedAt),
  };
}

/** Undoes tagCalendlyLink(). Links shared with their own tags are read as they are. */
function attributionFrom(t: CalendlyDelivery["payload"]["tracking"], heardFrom: string) {
  const source = oneLine(t?.utm_source, 100);
  const medium = oneLine(t?.utm_medium, 100);
  const campaign = oneLine(t?.utm_campaign, 100);
  const ours = medium === "website";
  const page = (v: string | null | undefined) => {
    const s = oneLine(v, 200);
    return ours && s.startsWith("/") ? s : null;
  };
  return {
    channel: !source ? null : ours ? source : channelOf({ page: "/", at: "", source, medium: medium || undefined }),
    campaign: campaign && !(ours && campaign === "none") ? campaign : null,
    first_page: page(t?.utm_content),
    clicked_on: page(t?.utm_term),
    heard_from: heardFrom || null,
  };
}

function phoenixTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "time unknown";
  return `${d.toLocaleString("en-US", {
    timeZone: "America/Phoenix",
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  })} Arizona time`;
}

function trimmed(v: string | null | undefined, max: number): string {
  return (v ?? "").replace(/\u0000/g, "").trim().slice(0, max);
}

function oneLine(v: string | null | undefined, max: number): string {
  return trimmed((v ?? "").replace(/[\u0000-\u001f\u007f]+/g, " "), max);
}
