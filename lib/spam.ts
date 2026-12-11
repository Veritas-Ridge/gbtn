// Spam scoring for the public contact form.
//
// Built from the real inbox: every one of the first 20 contact-form
// submissions (Aug to Dec 2026) was a vendor pitch (SEO reports, backlinks,
// B2B lead lists, promo videos, Instagram growth, freelance writers). A real
// prospect is a home service owner talking about margin, cash, jobs and
// crews, and may well mention Google ads or SEO in passing, so no single weak
// word flags a message. Each pattern adds points; FLAG_AT or more is flagged.
//
// A flagged message is still SAVED (contact_submissions.spam_reason), so a
// false positive is never lost. It just skips the email alert and the CRM.
//
// Pure and dependency free on purpose: no "server-only", so it can be checked
// with plain Node against sample messages.

export const FLAG_AT = 2;

/** Seconds a human needs, at minimum, to fill in the form. */
export const MIN_FILL_SECONDS = 3;

type Signal = { label: string; re: RegExp; points: number };

const SIGNALS: Signal[] = [
  // Strong: vendor templates. One is enough.
  { label: "with your permission", re: /\bwith your permission\b/i, points: 2 },
  { label: "backlinks", re: /\bback-?links?\b|\blink[- ]building\b|\bguest posts?\b/i, points: 2 },
  { label: "seo pitch", re: /\bseo (report|packages?|strategy|audit|services?|proposal)\b/i, points: 2 },
  { label: "freelance writer", re: /\bfreelance (writer|copywriter|designer|developer)\b/i, points: 2 },
  { label: "lead list vendor", re: /freeb2bdata|\bb2b (data|lead)|\blead finder\b|\bemail list\b|\bcontact list\b/i, points: 2 },
  { label: "promo video", re: /\b(impactful|explainer|promo(tional)?) video\b|\bvideo to advertise\b/i, points: 2 },
  { label: "#1 on google", re: /#\s?1 (on|of|in) google|\bfirst page of google\b/i, points: 2 },
  { label: "unsubscribe", re: /\bunsubscribe\b|\bopt[- ]out\b/i, points: 2 },

  // Weak: common in pitches, but a real owner might say any one of these.
  { label: "mentions our domain", re: /growthbythenumbers\.com/i, points: 1 },
  { label: "contains a link", re: /https?:\/\/|\bwww\.\S+|\b\S+\.(com|org|net|io|business|biz|co)\/\S*/i, points: 1 },
  { label: "talks about our website", re: /\byour (website|site|web ?page|page)\b/i, points: 1 },
  { label: "just visited", re: /\bi (just|recently) (visited|came across|looked at|took a (quick )?look at)\b|\btook a quick look at\b/i, points: 1 },
  { label: "may i send", re: /\b(may|can|shall) i send\b|\bwould you like (me|us) to send\b|\bsend (you|them) over\b/i, points: 1 },
  { label: "reply yes/no", re: /\breply (with )?["“]?\s?(yes|no|quote|remove|stop)\b/i, points: 1 },
  { label: "not interested", re: /\bif (you're|you’re|you are )?\s?not interested\b|\bnot interested, no problem\b/i, points: 1 },
  { label: "seo", re: /\bseo\b/i, points: 1 },
  { label: "rankings", re: /\b(google|search) rank(ing)?s?\b|\bsearch results\b|\borganic (traffic|visitors|visits)\b/i, points: 1 },
  { label: "instagram", re: /\binstagram\b/i, points: 1 },
  { label: "followers", re: /\bfollowers\b/i, points: 1 },
  { label: "web design audit", re: /\bdesign[- ]related issues\b|\baudit report\b|\bscreenshot highlighting\b/i, points: 1 },
  { label: "price list", re: /\bprice list\b|\bour (packages|prices start)\b|\bpackages,? and pricing\b/i, points: 1 },
];

export type SpamVerdict = { score: number; reasons: string[]; flagged: boolean };

export function scoreSpam(
  fields: { name?: string | null; company?: string | null; message: string },
  opts: { fillSeconds?: number | null } = {},
): SpamVerdict {
  const text = [fields.name, fields.company, fields.message].filter(Boolean).join("\n");
  const reasons: string[] = [];
  let score = 0;
  for (const s of SIGNALS) {
    if (s.re.test(text)) {
      score += s.points;
      reasons.push(s.label);
    }
  }
  // The browser reports how long the form was open. Missing means the post did
  // not come from our page with JavaScript running: suspicious, not proof.
  if (opts.fillSeconds == null) {
    score += 1;
    reasons.push("no fill timer");
  }
  return { score, reasons, flagged: score >= FLAG_AT };
}

/** Parse the hidden timer field. Returns null when absent or malformed. */
export function parseFillSeconds(raw: FormDataEntryValue | null): number | null {
  if (typeof raw !== "string" || raw.trim() === "") return null;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? n : null;
}
