// Agreement packets (MSA + SOW): shapes, merge fields, the small markup the
// wording is written in, and the checks that stop a bad document going out.
//
// Deliberately NOT server-only: the builder renders its live preview from the
// same functions the PDF uses, so what staff see is what the client signs.
// No contract wording lives here. This repo is public; wording is template
// data in crm_agreement_templates.

export type AgreementKind = "msa_sow" | "msa" | "sow";
export type AgreementStatus = "draft" | "review" | "sending" | "sent" | "signed";
export type TemplateKind = "msa" | "sow";

export const KIND_LABEL: Record<AgreementKind, string> = {
  msa_sow: "MSA and SOW",
  msa: "MSA only",
  sow: "SOW only",
};
export const STATUS_LABEL: Record<AgreementStatus, string> = {
  draft: "Draft",
  review: "Ready for review",
  sending: "Sending",
  sent: "Out for signature",
  signed: "Signed",
};

export const hasMsa = (k: AgreementKind) => k !== "sow";
export const hasSow = (k: AgreementKind) => k !== "msa";
export const isEditable = (s: AgreementStatus) => s === "draft" || s === "review";

export type Advisor = {
  legal_name: string;
  short_name: string;
  entity: string;
  address: string;
  email: string;
  signer_name: string;
  signer_title: string;
};
export const EMPTY_ADVISOR: Advisor = {
  legal_name: "", short_name: "", entity: "", address: "", email: "", signer_name: "", signer_title: "",
};
export const ADVISOR_FIELDS: { key: keyof Advisor; label: string }[] = [
  { key: "legal_name", label: "Legal name" },
  { key: "short_name", label: "Name with d/b/a" },
  { key: "entity", label: "Entity type, as written" },
  { key: "address", label: "Address" },
  { key: "email", label: "Notice email" },
  { key: "signer_name", label: "Who signs" },
  { key: "signer_title", label: "Their title" },
];

export type Section = { id: string; heading: string; body: string };
export type MsaContent = {
  intro: string;
  sections: Section[];
  signature_line: string;
  /** Printed after the signatures, each on a new page. */
  exhibits: Section[];
};
export type MsaTemplate = MsaContent & { advisor: Advisor };

export type Workstream = {
  id: string;
  name: string;
  timing: string;
  purpose: string;
  /** One per line. */
  activities: string;
  /** One per line, written as "Name. What it is." */
  deliverables: string;
};
export const FEE_BASES = ["same", "replaces", "adds"] as const;
export type FeeBasis = (typeof FEE_BASES)[number];
export const FEE_BASIS_LABEL: Record<FeeBasis, string> = {
  same: "Confirms the MSA fee",
  replaces: "Replaces the MSA fee",
  adds: "Added on top of the MSA fee",
};

export type SowContent = {
  intro: string;
  situation: string;
  objective: string;
  approach: string;
  workstreams: Workstream[];
  ownership: string;
  rhythm: string;
  access: string;
  assumptions: string;
  out_of_scope: string;
  term_fee: string;
  fee_basis: FeeBasis;
  /** The sentence each fee basis prints, through {{fee_basis}}. */
  fee_basis_text: Record<FeeBasis, string>;
  signature_line: string;
};
/** Same as the content; its workstreams are the library staff add from. */
export type SowTemplate = SowContent;

export type SowTextKey =
  | "situation" | "objective" | "approach" | "ownership" | "rhythm"
  | "access" | "assumptions" | "out_of_scope" | "term_fee";
export const SOW_SECTIONS: { key: SowTextKey; label: string; hint: string; legal: boolean }[] = [
  { key: "situation", label: "Situation", hint: "What is going on in their business and why they need this.", legal: false },
  { key: "objective", label: "Objective", hint: "What will be true when this phase is done.", legal: false },
  { key: "approach", label: "Approach", hint: "How the work runs. Workstreams print right after this.", legal: false },
  { key: "ownership", label: "Ownership and handover", hint: "Prints after the workstreams. Leave blank if there is no platform or custom build.", legal: true },
  { key: "rhythm", label: "Working rhythm", hint: "Meetings, length and how to reach you.", legal: false },
  { key: "access", label: "Access required", hint: "What the client has to provide.", legal: true },
  { key: "assumptions", label: "Assumptions", hint: "What this scope and fee depend on.", legal: true },
  { key: "out_of_scope", label: "Out of scope", hint: "What this fee does not cover.", legal: true },
  { key: "term_fee", label: "Term and fee", hint: "The fee and dates fill in from Details.", legal: true },
];

export const EMPTY_WORKSTREAM: Omit<Workstream, "id"> = {
  name: "", timing: "", purpose: "", activities: "", deliverables: "",
};

export type Details = Record<string, string>;

/** A CRM contact as the builder's pickers show them. */
export type AgreementPerson = { id: string; name: string; title: string; email: string };
/** What the CRM already knows, offered as choices while writing. */
export type AgreementOptions = {
  people: AgreementPerson[];
  /** The company record's own legal details, by detail key. */
  company: Details;
  /** Earlier answers to the same blank on other agreements, newest first. */
  past: Record<string, string[]>;
};

export type AgreementContent = {
  kind: AgreementKind;
  sow_number: number | null;
  advisor: Advisor;
  details: Details;
  msa: MsaContent | null;
  sow: SowContent | null;
};

// ── Details ─────────────────────────────────────────────────────────────────

export type DetailField = {
  key: string;
  label: string;
  hint?: string;
  type?: "text" | "date" | "number" | "email" | "area";
  required?: boolean;
  /** Only shown for a SOW whose MSA was signed outside gbtn. */
  external?: boolean;
};

export const DETAIL_FIELDS: DetailField[] = [
  { key: "client_legal_name", label: "Client legal name", hint: "Exactly as registered with the state.", required: true },
  { key: "client_entity", label: "Entity type, as written", hint: "Example: an Arizona limited liability company" },
  { key: "client_address", label: "Client address", required: true },
  { key: "client_contact", label: "Client lead", hint: "Who you work with day to day.", required: true },
  { key: "signer_name", label: "Who signs", required: true },
  { key: "signer_title", label: "Signer title", required: true },
  { key: "signer_email", label: "Signer email", type: "email", required: true },
  { key: "signer_for", label: "Signs on behalf of", hint: "Only if another company signs for the client. Example: Parent Holdings LLC, its Member" },
  { key: "effective_date", label: "Effective date", type: "date", required: true },
  { key: "initial_term_days", label: "First term, in days", type: "number", required: true },
  { key: "monthly_fee", label: "Monthly fee", type: "number", required: true },
  { key: "sow_title", label: "SOW title", hint: "Example: Fractional Chief Financial Officer" },
  { key: "msa_date", label: "Date of the signed MSA", type: "date", external: true },
  { key: "msa_fee", label: "Monthly fee in that MSA", type: "number", external: true },
];
const KNOWN_KEYS = new Set(DETAIL_FIELDS.map((f) => f.key));
/** Filled by code, never typed. */
const COMPUTED_KEYS = new Set([
  "advisor_legal_name", "advisor_short_name", "advisor_entity", "advisor_address", "advisor_email",
  "advisor_signer", "advisor_signer_title", "initial_term", "monthly_fee_words", "sow_number", "fee_basis",
  "client_signature_name",
]);

const TOKEN = /\{\{\s*([a-z0-9_]+)\s*\}\}/gi;

export function tokensIn(text: string): string[] {
  return [...new Set([...text.matchAll(TOKEN)].map((m) => m[1].toLowerCase()))];
}

function contentTexts(c: AgreementContent): string[] {
  const out: string[] = [];
  if (c.msa && hasMsa(c.kind)) {
    out.push(c.msa.intro, c.msa.signature_line);
    for (const s of [...c.msa.sections, ...c.msa.exhibits]) out.push(s.heading, s.body);
  }
  if (c.sow && hasSow(c.kind)) {
    out.push(c.sow.intro, c.sow.signature_line, c.sow.fee_basis_text[c.sow.fee_basis] ?? "");
    for (const s of SOW_SECTIONS) out.push(c.sow[s.key]);
    for (const w of c.sow.workstreams) out.push(w.name, w.timing, w.purpose, w.activities, w.deliverables);
  }
  return out;
}

/** Blanks the wording asks for beyond the standard ones, in order of appearance. */
export function customDetailKeys(c: AgreementContent): string[] {
  const found = new Set<string>();
  for (const t of contentTexts(c)) for (const k of tokensIn(t)) {
    if (!KNOWN_KEYS.has(k) && !COMPUTED_KEYS.has(k)) found.add(k);
  }
  return [...found];
}

export function humanizeKey(key: string): string {
  const s = key.replace(/_/g, " ").trim();
  return s.charAt(0).toUpperCase() + s.slice(1);
}

const ONES = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven",
  "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"];
const TENS = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];

export function numberToWords(n: number): string {
  if (!Number.isInteger(n) || n < 0 || n > 999_999_999) return String(n);
  if (n < 20) return ONES[n];
  if (n < 100) return TENS[Math.floor(n / 10)] + (n % 10 ? `-${ONES[n % 10]}` : "");
  if (n < 1000) return `${ONES[Math.floor(n / 100)]} hundred${n % 100 ? ` ${numberToWords(n % 100)}` : ""}`;
  const [size, word] = n < 1_000_000 ? [1000, "thousand"] : [1_000_000, "million"];
  const rest = n % size;
  return `${numberToWords(Math.floor(n / size))} ${word}${rest ? ` ${numberToWords(rest)}` : ""}`;
}

/** Dollars and cents, or null when the text is not a plain money amount. */
export function parseMoney(s: string | undefined | null): number | null {
  const t = String(s ?? "").replace(/[$,\s]/g, "");
  if (!/^\d{1,9}(\.\d{1,2})?$/.test(t)) return null;
  return Math.round(Number(t) * 100) / 100;
}

export function moneyFigure(n: number): string {
  const cents = Math.round(n * 100) % 100 !== 0;
  return `$${n.toLocaleString("en-US", { minimumFractionDigits: cents ? 2 : 0, maximumFractionDigits: 2 })}`;
}

/** "one thousand two hundred dollars ($1,200)" */
export function moneyWords(n: number): string {
  const totalCents = Math.round(n * 100);
  const dollars = Math.floor(totalCents / 100);
  const cents = totalCents % 100;
  const c = cents ? ` and ${String(cents).padStart(2, "0")}/100` : "";
  return `${numberToWords(dollars)}${c} dollar${dollars === 1 && !cents ? "" : "s"} (${moneyFigure(n)})`;
}

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
export function isIsoDate(s: string | undefined | null): s is string {
  const m = ISO_DATE.exec(String(s ?? ""));
  if (!m) return false;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
}
export function longDate(iso: string): string {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-US", {
    timeZone: "UTC", month: "long", day: "numeric", year: "numeric",
  });
}
export function addDays(iso: string, days: number): string {
  return new Date(Date.parse(`${iso}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

export function termDays(details: Details): number | null {
  const t = (details.initial_term_days ?? "").trim();
  return /^\d{1,4}$/.test(t) && +t >= 1 && +t <= 3650 ? +t : null;
}

/** Every value a {{blank}} can take. Missing values are simply absent. */
function mergeVars(c: AgreementContent): Record<string, string> {
  const v: Record<string, string> = {};
  for (const [k, raw] of Object.entries(c.details)) {
    const t = String(raw ?? "").trim();
    if (t) v[k] = t;
  }
  const d = c.details;
  for (const k of ["effective_date", "msa_date"]) {
    if (isIsoDate(d[k])) v[k] = longDate(d[k]);
    else delete v[k];
  }
  // A packet that carries its own MSA dates the SOW's reference from it.
  if (hasMsa(c.kind)) {
    if (v.effective_date) v.msa_date = v.effective_date;
    else delete v.msa_date;
  }
  const fee = parseMoney(d.monthly_fee);
  delete v.monthly_fee;
  if (fee !== null) {
    const words = moneyWords(fee);
    v.monthly_fee = words;
    v.monthly_fee_words = words.charAt(0).toUpperCase() + words.slice(1);
  }
  const days = termDays(d);
  if (days !== null) v.initial_term = `${numberToWords(days)} (${days}) day${days === 1 ? "" : "s"}`;
  if (c.sow_number) v.sow_number = String(c.sow_number);
  const a = c.advisor;
  const put = (k: string, s: string) => { if (s?.trim()) v[k] = s.trim(); };
  put("advisor_legal_name", a.legal_name);
  put("advisor_short_name", a.short_name);
  put("advisor_entity", a.entity);
  put("advisor_address", a.address);
  put("advisor_email", a.email);
  put("advisor_signer", a.signer_name);
  put("advisor_signer_title", a.signer_title);
  if (v.signer_name) v.client_signature_name = v.signer_for ? `${v.signer_name}, for ${v.signer_for}` : v.signer_name;
  return v;
}

export function fill(text: string, vars: Record<string, string>): string {
  return String(text ?? "").replace(TOKEN, (whole, k: string) => vars[k.toLowerCase()] ?? whole);
}

// ── Markup → blocks ─────────────────────────────────────────────────────────
//
//   blank line       ends a paragraph
//   - text           bullet
//   1. text          numbered line
//   1.2 text         numbered clause (hanging number)
//   (a) text         lettered line
//   > text           indented paragraph
//   ## text          sub-heading
//   ### text         small heading
//   **text**         bold

export type Block =
  | { t: "h" | "sub" | "minor" | "p" | "lead" | "quote" | "bullet"; text: string }
  | { t: "num" | "clause" | "letter"; n: string; text: string }
  | { t: "page" };

export function parseMarkup(text: string): Block[] {
  const out: Block[] = [];
  let open: { text: string } | null = null;
  for (const raw of String(text ?? "").split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) { open = null; continue; }
    let b: Block | null = null;
    let m: RegExpExecArray | null;
    if ((m = /^###\s+(.*)$/.exec(line))) b = { t: "minor", text: m[1] };
    else if ((m = /^##\s+(.*)$/.exec(line))) b = { t: "sub", text: m[1] };
    else if ((m = /^>\s*(.*)$/.exec(line))) b = { t: "quote", text: m[1] };
    else if ((m = /^[-•*]\s+(.*)$/.exec(line))) b = { t: "bullet", text: m[1] };
    else if ((m = /^(?:\*\*)?(\d{1,2}\.\d{1,2})(?:\*\*)?\s+(.*)$/.exec(line))) b = { t: "clause", n: m[1], text: m[2] };
    else if ((m = /^(\d{1,2})[.)]\s+(.*)$/.exec(line))) b = { t: "num", n: `${m[1]}.`, text: m[2] };
    else if ((m = /^(\([a-z0-9]{1,3}\))\s+(.*)$/i.exec(line))) b = { t: "letter", n: m[1], text: m[2] };
    if (b) {
      out.push(b);
      open = b.t === "sub" || b.t === "minor" ? null : (b as { text: string });
    } else if (open) {
      open.text += ` ${line}`;
    } else {
      const p: Block = { t: "p", text: line };
      out.push(p);
      open = p;
    }
  }
  return out;
}

export type Run = { text: string; bold: boolean };
export function inlineRuns(text: string): Run[] {
  return text.split(/(\*\*[^*]+\*\*)/).filter(Boolean).map((s) =>
    s.startsWith("**") && s.endsWith("**") && s.length > 4
      ? { text: s.slice(2, -2), bold: true }
      : { text: s, bold: false }
  );
}

export function listLines(s: string): string[] {
  return String(s ?? "").split(/\r?\n/).map((l) => l.replace(/^\s*[-•*]\s+/, "").trim()).filter(Boolean);
}

/** "Name. What it is." → name + description. */
export function splitDeliverable(line: string): { name: string; description: string | null } {
  const m = /^(.{2,90}?)[.:]\s+(.+)$/.exec(line);
  return m ? { name: m[1].trim(), description: m[2].trim() } : { name: line.replace(/\.$/, "").trim(), description: null };
}

// ── Documents ───────────────────────────────────────────────────────────────

export type SignatureParty = { heading: string; name: string; title: string; contact: string };
export type RenderedDoc = {
  key: TemplateKind;
  title: string;
  subtitle: string;
  body: Block[];
  signature: { line: string; advisor: SignatureParty; client: SignatureParty };
  after: Block[];
};

const letter = (i: number) => (i < 26 ? String.fromCharCode(65 + i) : String(i + 1));

export function renderDocs(c: AgreementContent): RenderedDoc[] {
  const vars = mergeVars(c);
  const f = (s: string) => fill(s, vars);
  const blank = (k: string) => vars[k] ?? `{{${k}}}`;
  const clientName = blank("client_legal_name");
  const signature = (line: string, contacts: boolean): RenderedDoc["signature"] => ({
    line: f(line),
    advisor: {
      heading: blank("advisor_short_name"),
      name: blank("advisor_signer"),
      title: blank("advisor_signer_title"),
      contact: contacts ? [vars.advisor_address, vars.advisor_email].filter(Boolean).join("  •  ") : "",
    },
    client: {
      heading: clientName,
      name: blank("client_signature_name"),
      title: blank("signer_title"),
      contact: contacts ? [vars.client_address, vars.signer_email].filter(Boolean).join("  •  ") : "",
    },
  });
  const docs: RenderedDoc[] = [];

  if (hasMsa(c.kind) && c.msa) {
    const body = parseMarkup(f(c.msa.intro));
    for (const s of c.msa.sections) body.push({ t: "h", text: f(s.heading) }, ...parseMarkup(f(s.body)));
    const after: Block[] = [];
    for (const e of c.msa.exhibits) after.push({ t: "page" }, { t: "h", text: f(e.heading) }, ...parseMarkup(f(e.body)));
    docs.push({
      key: "msa",
      title: "Master Services Agreement",
      subtitle: `${blank("advisor_short_name")}  and  ${clientName}`,
      body,
      signature: signature(c.msa.signature_line, true),
      after,
    });
  }

  if (hasSow(c.kind) && c.sow) {
    const s = c.sow;
    const sv = { ...vars, fee_basis: fill(s.fee_basis_text[s.fee_basis] ?? "", vars) };
    const g = (t: string) => parseMarkup(fill(t, sv));
    const body: Block[] = g(s.intro);
    let n = 0;
    const head = (t: string) => body.push({ t: "h", text: `${++n}. ${t}` });
    head("Situation"); body.push(...g(s.situation));
    head("Objective"); body.push(...g(s.objective));
    head("Approach"); body.push(...g(s.approach));
    s.workstreams.forEach((w, i) => {
      const timing = fill(w.timing, sv).trim();
      const name = fill(w.name, sv).trim() || "Untitled";
      body.push({ t: "sub", text: `Workstream ${letter(i)}: ${name}${timing ? ` (${timing})` : ""}` });
      if (w.purpose.trim()) body.push({ t: "lead", text: `Purpose: ${fill(w.purpose, sv).trim()}` });
      const acts = listLines(fill(w.activities, sv));
      if (acts.length) body.push({ t: "minor", text: "Activities" }, ...acts.map((text): Block => ({ t: "bullet", text })));
      const dels = listLines(fill(w.deliverables, sv)).map(splitDeliverable);
      if (dels.length) {
        body.push({ t: "minor", text: "Deliverables" }, ...dels.map((d): Block => ({
          t: "bullet", text: `**${d.name.replace(/\*/g, "")}.**${d.description ? ` ${d.description}` : ""}`,
        })));
      }
    });
    if (s.ownership.trim()) body.push(...g(s.ownership));
    head("Working rhythm"); body.push(...g(s.rhythm));
    head("Access required"); body.push(...g(s.access));
    head("Assumptions"); body.push(...g(s.assumptions));
    head("Out of scope"); body.push(...g(s.out_of_scope));
    head("Term and fee"); body.push(...g(s.term_fee));
    docs.push({
      key: "sow",
      title: `Statement of Work No. ${c.sow_number ?? 1}`,
      subtitle: [vars.sow_title, clientName].filter(Boolean).join("  •  "),
      body,
      signature: signature(s.signature_line, false),
      after: [],
    });
  }
  return docs;
}

/** What the client sees in the email subject and on the signing page. */
export function packetTitle(c: AgreementContent): string {
  const sow = `Statement of Work No. ${c.sow_number ?? 1}`;
  if (c.kind === "msa") return "Master Services Agreement";
  return c.kind === "sow" ? sow : `Master Services Agreement and ${sow}`;
}

// ── Checks ──────────────────────────────────────────────────────────────────

export type Check = { level: "block" | "warn"; text: string; tab: "details" | "msa" | "sow" };
export type CheckContext = {
  /** YYYY-MM-DD in Arizona. */
  today: string;
  /** Monthly fee in the signed MSA this SOW sits under; null when unknown. */
  parentFee: number | null;
  /** True when a signed MSA in gbtn covers this SOW. */
  hasParent: boolean;
  /** Section names that differ from the standard wording. */
  changed: { msa: string[]; sow: string[] };
};

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
// Windows-1252: what the PDF's built-in fonts can print.
const PRINTABLE = /^[\t\n\r\x20-\x7E\u00A0-\u00FF\u0152\u0153\u0160\u0161\u0178\u017D\u017E\u0192\u02C6\u02DC\u2013\u2014\u2018-\u201A\u201C-\u201E\u2020-\u2022\u2026\u2030\u2039\u203A\u20AC\u2122]*$/;

function blockText(b: Block): string {
  return b.t === "page" ? "" : "n" in b ? `${b.n} ${b.text}` : b.text;
}

export function checkAgreement(c: AgreementContent, ctx: CheckContext): Check[] {
  const out: Check[] = [];
  const block = (tab: Check["tab"], text: string) => out.push({ level: "block", tab, text });
  const warn = (tab: Check["tab"], text: string) => out.push({ level: "warn", tab, text });
  const d = c.details;
  const external = c.kind === "sow" && !ctx.hasParent;

  const missing = new Set<string>();
  for (const f of DETAIL_FIELDS) {
    if (f.external && !external) continue;
    const required = f.required || f.external || (f.key === "client_entity" && hasMsa(c.kind)) || (f.key === "sow_title" && hasSow(c.kind));
    if (required && !d[f.key]?.trim()) {
      missing.add(f.key);
      block("details", `${f.label} is missing.`);
    }
  }
  for (const f of ADVISOR_FIELDS) {
    if (!c.advisor[f.key]?.trim()) block("details", `GBTN's own details are incomplete in Standard wording: ${f.label.toLowerCase()}.`);
  }
  if (d.signer_email?.trim() && !EMAIL.test(d.signer_email.trim())) block("details", "Signer email doesn't look right.");
  if (d.signer_email?.trim() && d.signer_email.trim().toLowerCase() === c.advisor.email.trim().toLowerCase()) {
    block("details", "The signer's email is GBTN's own address.");
  }
  if (d.initial_term_days?.trim() && termDays(d) === null) block("details", "First term must be a whole number of days.");
  for (const k of ["effective_date", "msa_date"] as const) {
    if (d[k]?.trim() && !(k === "msa_date" && !external) && !isIsoDate(d[k])) block("details", `${humanizeKey(k)} isn't a real date.`);
  }
  if (isIsoDate(d.effective_date) && d.effective_date < ctx.today) {
    warn("details", `The effective date, ${longDate(d.effective_date)}, has passed. The term, first invoice and access deadlines run from it.`);
  }
  const fee = parseMoney(d.monthly_fee);
  if (d.monthly_fee?.trim() && (fee === null || fee <= 0)) block("details", "Monthly fee must be a dollar amount above zero.");

  if (hasSow(c.kind) && c.sow) {
    if (c.kind === "msa_sow" && c.sow.fee_basis !== "same") {
      block("sow", "This SOW goes out with its MSA, so it has to confirm the MSA fee.");
    }
    if (c.kind === "sow") {
      const msaFee = external ? parseMoney(d.msa_fee) : ctx.parentFee;
      if (c.sow.fee_basis === "same") {
        if (msaFee === null) { if (!missing.has("msa_fee")) block("sow", "The fee in the signed MSA couldn't be read, so this SOW can't confirm it."); }
        else if (fee !== null && fee !== msaFee) {
          block("sow", `The SOW fee is ${moneyFigure(fee)} but the MSA says ${moneyFigure(msaFee)}. Match it, or choose Replaces or Added on top.`);
        }
      }
    }
    if (!tokensIn(c.sow.term_fee).includes("monthly_fee") && !tokensIn(c.sow.term_fee).includes("monthly_fee_words")) {
      block("sow", "Term and fee no longer uses the Monthly fee blank, so it can drift from the MSA. Put {{monthly_fee}} back.");
    }
    if (!tokensIn(c.sow.term_fee).includes("fee_basis")) {
      block("sow", "Term and fee no longer says how this fee relates to the MSA. Put {{fee_basis}} back.");
    }
    if (c.sow.workstreams.length === 0) block("sow", "Add at least one workstream.");
    c.sow.workstreams.forEach((w, i) => {
      const label = w.name.trim() || `Workstream ${letter(i)}`;
      if (!w.name.trim()) block("sow", `Workstream ${letter(i)} needs a name.`);
      if (listLines(w.deliverables).length === 0) block("sow", `${label} has no deliverables.`);
    });
    for (const s of SOW_SECTIONS) {
      if (s.key !== "ownership" && !c.sow[s.key].trim()) block("sow", `${s.label} is empty.`);
    }
  }
  if (hasMsa(c.kind) && c.msa) {
    const all = c.msa.sections.map((s) => s.body).join("\n");
    const t = tokensIn(all);
    if (!t.includes("monthly_fee") && !t.includes("monthly_fee_words")) {
      block("msa", "The MSA no longer uses the Monthly fee blank. Put {{monthly_fee}} back in the fee section.");
    }
  }

  for (const doc of renderDocs(c)) {
    const label = doc.key === "msa" ? "MSA" : "SOW";
    const signed = [
      doc.title, doc.subtitle, ...doc.body.map(blockText), ...doc.after.map(blockText), doc.signature.line,
      ...[doc.signature.advisor, doc.signature.client].flatMap((p) => [p.heading, p.name, p.title, p.contact]),
    ];
    const joined = signed.join("\n");
    for (const k of tokensIn(joined)) {
      if (missing.has(k) || (k === "client_signature_name" && missing.has("signer_name")) || (k === "initial_term" && missing.has("initial_term_days"))) continue;
      if (k.startsWith("advisor_")) continue;
      if ((k === "monthly_fee" || k === "monthly_fee_words") && missing.has("monthly_fee")) continue;
      if (k === "msa_date" && missing.has("effective_date")) continue;
      block(COMPUTED_KEYS.has(k) ? doc.key : "details", `${label}: "${humanizeKey(k)}" isn't filled in.`);
    }
    for (const m of new Set([...joined.matchAll(/\$?\[[^\]\n]{0,80}\]/g)].map((x) => x[0]))) {
      block(doc.key, `${label} still has a bracket: ${m}`);
    }
    if (doc.body.some((b) => /_{4,}/.test(blockText(b)))) warn(doc.key, `${label} has a blank line (____) outside the exhibits.`);
    const bad = [...joined].find((ch) => !PRINTABLE.test(ch));
    if (bad) block(doc.key, `${label} has a character that can't be printed: ${bad}`);
  }
  if (hasMsa(c.kind) && ctx.changed.msa.length) warn("msa", `MSA wording changed from standard: ${ctx.changed.msa.join(", ")}.`);
  if (hasSow(c.kind) && ctx.changed.sow.length) warn("sow", `SOW terms changed from standard: ${ctx.changed.sow.join(", ")}.`);
  const seen = new Set<string>();
  return out.filter((x) => !seen.has(x.text) && seen.add(x.text));
}

const norm = (s: string) => String(s ?? "").replace(/\s+/g, " ").trim();

/** Which contract terms differ from the wording this packet started from. */
export function changedFromStandard(
  c: Pick<AgreementContent, "msa" | "sow" | "kind">,
  std: { msa: MsaContent | null; sow: SowContent | null }
): { msa: string[]; sow: string[] } {
  const msa: string[] = [];
  const sow: string[] = [];
  if (hasMsa(c.kind) && c.msa && std.msa) {
    if (norm(c.msa.intro) !== norm(std.msa.intro)) msa.push("Opening");
    if (norm(c.msa.signature_line) !== norm(std.msa.signature_line)) msa.push("Signature line");
    for (const [mine, theirs] of [[c.msa.sections, std.msa.sections], [c.msa.exhibits, std.msa.exhibits]] as const) {
      for (const s of mine) {
        const o = theirs.find((x) => x.id === s.id);
        if (!o || norm(o.heading) !== norm(s.heading) || norm(o.body) !== norm(s.body)) msa.push(s.heading || "Untitled section");
      }
      for (const o of theirs) if (!mine.some((x) => x.id === o.id)) msa.push(`${o.heading} (removed)`);
    }
  }
  if (hasSow(c.kind) && c.sow && std.sow) {
    for (const s of SOW_SECTIONS) {
      if (!s.legal || norm(c.sow[s.key]) === norm(std.sow[s.key])) continue;
      // Ownership terms are optional: a plain advisory SOW leaves them out.
      if (s.key === "ownership" && !c.sow.ownership.trim()) continue;
      sow.push(s.label);
    }
    if (norm(c.sow.intro) !== norm(std.sow.intro)) sow.push("Opening");
    if (norm(c.sow.signature_line) !== norm(std.sow.signature_line)) sow.push("Signature line");
  }
  return { msa, sow };
}

export function arizonaToday(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Phoenix" }).format(now);
}
