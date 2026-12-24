// Which channel each lead came through, and what came of it. Plain functions
// with no database, so the contact page can share the list of channels.

/** Channels the website records. Matches channelOf() in lib/attribution.ts. */
const TRACKED = [
  "Search", "AI assistant", "LinkedIn", "Facebook or Instagram", "YouTube",
  "Email", "Ads", "Referral site", "Direct", "Other",
];
/** What staff can pick, including ways the website can't see. */
export const CHANNELS = ["Word of mouth", "Event or podcast", ...TRACKED];

export const BEFORE_TRACKING = "Before tracking";
export const NOT_KNOWN = "Not known";

/** When the website started recording visits. */
const TRACKING_SINCE = Date.parse("2026-12-24T19:12:00Z");
/** Sources that mean the person came in through the website or Calendly. */
const INBOUND = new Set(["contact_form", "gut_check", "calendly"]);
/** Where a staff choice is kept in crm_contacts.custom. */
export const CHANNEL_KEY = "found_through";

export type LeadContact = {
  id: string; source: string | null; lifecycle_stage: string; created_at: string; custom: Record<string, unknown> | null;
};
export type LeadActivity = { contact_id: string | null; occurred_at: string; meta: Record<string, unknown> | null };
export type LeadDeal = {
  id: string; contact_id: string | null; status: string; value: number | string | null; value_type: string | null; created_at: string;
};

export type FoundThrough = {
  /** What to show: the staff choice, or what the website recorded. */
  channel: string;
  /** Null unless staff picked one. */
  chosen: string | null;
  /** What applies when nobody has picked one. */
  automatic: string;
  page: string | null;
  campaign: string | null;
  /** Their own words on the form. */
  heardFrom: string | null;
};

const text = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" ? (v as Record<string, unknown>) : {});

export function foundThrough(contact: LeadContact, activities: LeadActivity[]): FoundThrough {
  const touches = [...activities]
    .sort((a, b) => a.occurred_at.localeCompare(b.occurred_at))
    .map((a) => {
      const t = obj(a.meta?.attribution), first = obj(t.first);
      return {
        channel: text(t.channel),
        // Forms keep the whole first visit. Calendly only gives back the page and campaign.
        page: text(first.page) ?? text(t.first_page),
        campaign: text(first.campaign) ?? text(t.campaign),
        heardFrom: text(t.heard_from),
      };
    });
  // A visit by someone staff added by hand says nothing about how we met.
  const inbound = INBOUND.has(contact.source ?? "");
  const old = Date.parse(contact.created_at) < TRACKING_SINCE;
  const touch = inbound && !old ? touches.find((t) => t.channel) : undefined;
  // Tags on a link can say anything, so an unfamiliar channel is just "Other".
  const recorded = touch?.channel ? (TRACKED.includes(touch.channel) ? touch.channel : "Other") : null;
  const automatic = recorded ?? (inbound && old ? BEFORE_TRACKING : NOT_KNOWN);
  const picked = text(contact.custom?.[CHANNEL_KEY]);
  const chosen = picked && CHANNELS.includes(picked) ? picked : null;
  return {
    channel: chosen ?? automatic, chosen, automatic,
    page: touch?.page ?? null,
    campaign: touch?.campaign ?? null,
    heardFrom: touches.find((t) => t.heardFrom)?.heardFrom ?? null,
  };
}

export type ChannelRow = {
  channel: string;
  leads: number;
  /** Leads not marked as junk. Everything to the right counts only these. */
  real: number;
  booked: number;
  deals: number;
  won: number;
  wonOnce: number;
  wonMonthly: number;
};
export type LeadReport = { rows: ChannelRow[]; total: ChannelRow; pages: [string, number][]; campaigns: [string, number][] };

const emptyRow = (channel: string): ChannelRow => ({ channel, leads: 0, real: 0, booked: 0, deals: 0, won: 0, wonOnce: 0, wonMonthly: 0 });

/**
 * Leads that arrived since `since`, and everything that has come of them. A
 * deal counts for the period its contact arrived in, whenever it closed.
 */
export function summarizeLeads(
  data: { contacts: LeadContact[]; activities: LeadActivity[]; deals: LeadDeal[] },
  since: string | null
): LeadReport {
  const inPeriod = (iso: string) => !since || Date.parse(iso) >= Date.parse(since);
  const group = <T extends { contact_id: string | null }>(items: T[]) => {
    const m = new Map<string, T[]>();
    for (const i of items) if (i.contact_id) m.set(i.contact_id, [...(m.get(i.contact_id) ?? []), i]);
    return m;
  };
  const acts = group(data.activities), deals = group(data.deals);
  const rows = new Map<string, ChannelRow>(), pages = new Map<string, number>(), campaigns = new Map<string, number>();
  const row = (c: string) => rows.get(c) ?? rows.set(c, emptyRow(c)).get(c)!;
  const bump = (m: Map<string, number>, k: string | null) => { if (k) m.set(k, (m.get(k) ?? 0) + 1); };
  const addDeals = (r: ChannelRow, list: LeadDeal[]) => {
    for (const d of list) {
      r.deals++;
      if (d.status !== "won") continue;
      r.won++;
      const v = Number(d.value) || 0;
      if (d.value_type === "monthly") r.wonMonthly += v;
      else if (d.value_type === "annual") r.wonMonthly += v / 12;
      else r.wonOnce += v;
    }
  };

  for (const c of data.contacts) {
    if (!inPeriod(c.created_at)) continue;
    const mine = acts.get(c.id) ?? [], theirDeals = deals.get(c.id) ?? [];
    const f = foundThrough(c, mine);
    // Staff also add bookkeepers and other people at a client. Those aren't leads.
    if (!INBOUND.has(c.source ?? "") && !f.chosen && !theirDeals.length) continue;
    const r = row(f.channel);
    r.leads++;
    if (c.lifecycle_stage === "disqualified") continue;
    r.real++;
    if (mine.some((a) => a.meta?.provider === "calendly" && a.meta.booking_status === "scheduled")) r.booked++;
    addDeals(r, theirDeals);
    bump(pages, f.page);
    bump(campaigns, f.campaign);
  }
  // A deal with no contact still counts somewhere, so won value adds up.
  const loose = data.deals.filter((d) => !d.contact_id && inPeriod(d.created_at));
  if (loose.length) addDeals(row(NOT_KNOWN), loose);

  const last = (c: string) => (c === BEFORE_TRACKING ? 2 : c === NOT_KNOWN ? 1 : 0);
  const sorted = [...rows.values()].sort((a, b) =>
    last(a.channel) - last(b.channel) || b.real - a.real || b.leads - a.leads || a.channel.localeCompare(b.channel));
  const total = emptyRow("Total");
  for (const r of sorted) for (const k of ["leads", "real", "booked", "deals", "won", "wonOnce", "wonMonthly"] as const) total[k] += r[k];
  const top = (m: Map<string, number>) => [...m].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 5);
  return { rows: sorted, total, pages: top(pages), campaigns: top(campaigns) };
}
