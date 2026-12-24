// What brought a visitor to the site. Shared by the browser, which records it,
// and the form actions, which attach it to the lead. Anything the browser
// sends is untrusted, so the server reads it only through parseAttribution.

export const VISIT_KEY = "gbtn_visit";
export const VISIT_DAYS = 90;

export type Touch = {
  /** Path the visit started on, without its query string. */
  page: string;
  /** When the visit started, ISO. */
  at: string;
  /** Host of the site that sent them. */
  referrer?: string;
  source?: string;
  medium?: string;
  campaign?: string;
  /** Which ad network's click tag was on the link. The tag itself isn't kept. */
  ad?: "google" | "microsoft" | "linkedin";
};

export type Visit = { first: Touch; last: Touch };

const AD_TAGS: Record<string, NonNullable<Touch["ad"]>> = {
  gclid: "google",
  gbraid: "google",
  wbraid: "google",
  msclkid: "microsoft",
  li_fat_id: "linkedin",
};

// First match wins. Mail sits above Search because mail.google.com is both.
const CHANNELS: [RegExp, string][] = [
  [/^mail\.|\.mail\.|^outlook\.|android\.gm$|(^|\.)newsletter$/, "Email"],
  [/(^|\.)linkedin(\.|$)|lnkd\.in/, "LinkedIn"],
  [/(^|\.)youtube(\.|$)|youtu\.be/, "YouTube"],
  [/(^|\.)(facebook|instagram)(\.|$)|^(fb|ig)$/, "Facebook or Instagram"],
  [/(^|\.)(chatgpt|perplexity|claude|gemini|copilot)(\.|$)|chat\.openai/, "AI assistant"],
  [/(^|\.)(google|bing|duckduckgo|ecosia)(\.|$)|search\.yahoo/, "Search"],
];

const PAID = /^(cpc|ppc|paid|paid[ _-]?social|paid[ _-]?search|display|ads?)$/i;

/** Plain name for where a visit came from. */
export function channelOf(t: Touch): string {
  if (t.ad || (t.medium && PAID.test(t.medium))) return "Ads";
  if (t.medium && /^e?-?mail$/i.test(t.medium)) return "Email";
  const from = (t.source || t.referrer || "").toLowerCase();
  if (!from) return "Direct";
  return CHANNELS.find(([re]) => re.test(from))?.[1] ?? (t.source ? "Other" : "Referral site");
}

/** Reads one page load. A referrer on this same site does not count. */
export function touchFrom(url: URL, referrer: string, now: Date): Touch {
  const q = url.searchParams;
  const tag = (k: string) => clean(q.get(k), 100);
  let host: string | undefined;
  try {
    host = referrer ? new URL(referrer).hostname.replace(/^www\./, "") : undefined;
  } catch {
    host = undefined;
  }
  if (host === url.hostname.replace(/^www\./, "")) host = undefined;
  const ad = Object.keys(AD_TAGS).find((k) => q.has(k));
  return compact({
    page: url.pathname.slice(0, 200),
    at: now.toISOString(),
    referrer: clean(host, 100),
    source: tag("utm_source"),
    medium: tag("utm_medium"),
    campaign: tag("utm_campaign"),
    ad: ad ? AD_TAGS[ad] : undefined,
  });
}

/** Adds what we know to a Calendly link, in the tags Calendly keeps. */
export function tagCalendlyLink(href: string, visit: Visit, clickedOn: string): string {
  const url = new URL(href);
  url.searchParams.set("utm_source", channelOf(visit.first));
  url.searchParams.set("utm_medium", "website");
  url.searchParams.set("utm_campaign", visit.first.campaign ?? "none");
  url.searchParams.set("utm_content", visit.first.page);
  url.searchParams.set("utm_term", clickedOn);
  return url.toString();
}

/** Validates a visit from a form or from storage. Junk returns null. */
export function parseAttribution(raw: unknown): Visit | null {
  if (typeof raw !== "string" || !raw || raw.length > 4000) return null;
  try {
    const v = JSON.parse(raw) as { first?: unknown; last?: unknown } | null;
    const first = parseTouch(v?.first);
    if (!first) return null;
    return { first, last: parseTouch(v?.last) ?? first };
  } catch {
    return null;
  }
}

/** Lines for the email alert and the CRM note. */
export function describeAttribution(visit: Visit | null, heardFrom?: string): [string, string][] {
  const lines: [string, string][] = [];
  if (heardFrom) lines.push(["Heard about us", heardFrom]);
  if (visit) {
    lines.push(["First visit", describeTouch(visit.first)]);
    if (visit.last.at !== visit.first.at) lines.push(["Latest visit", describeTouch(visit.last)]);
  }
  return lines;
}

/** What the CRM activity keeps under meta.attribution. */
export function attributionMeta(visit: Visit | null, heardFrom?: string) {
  return {
    channel: visit ? channelOf(visit.first) : null,
    first: visit?.first ?? null,
    last: visit?.last ?? null,
    heard_from: heardFrom ?? null,
  };
}

function describeTouch(t: Touch): string {
  const when = new Date(t.at).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "America/Phoenix",
  });
  const from = t.source ?? t.referrer;
  const campaign = t.campaign ? `, campaign ${t.campaign}` : "";
  return `${channelOf(t)}${from ? ` (${from}${campaign})` : campaign} on ${when}, landed on ${t.page}`;
}

function parseTouch(raw: unknown): Touch | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const page = clean(r.page, 200);
  const at = typeof r.at === "string" ? new Date(r.at) : null;
  if (!page?.startsWith("/") || !at || Number.isNaN(at.getTime())) return null;
  return compact({
    page,
    at: at.toISOString(),
    referrer: clean(r.referrer, 100),
    source: clean(r.source, 100),
    medium: clean(r.medium, 100),
    campaign: clean(r.campaign, 100),
    ad: Object.values(AD_TAGS).find((a) => a === r.ad),
  });
}

function clean(v: unknown, max: number): string | undefined {
  if (typeof v !== "string") return undefined;
  // Control characters could fake extra lines in the CRM note.
  return v.replace(/[\u0000-\u001f\u007f]+/g, " ").trim().slice(0, max) || undefined;
}

function compact(t: Touch): Touch {
  return Object.fromEntries(Object.entries(t).filter(([, v]) => v !== undefined)) as Touch;
}
