// The one map of the portal: what is in the menu, what sits together as tabs,
// and what search can find. Pure, because the menu, the tabs, the phone bar and
// search all read it in the browser. It only decides which links show. Every
// page still checks access itself.

import { canSeeNav, type ClientRole, type NavKey } from "@/lib/permissions";

/** Something a client only has once it exists. Without it the link is a dead end. */
export type Feature = "cash" | "pillars" | "gutCheck" | "pipeline" | "leads" | "jobs";
export type FeatureMap = Record<string, Feature[]>;

export type NavTab = {
  label: string;
  href: string;
  /** Other words people might type to find it. */
  words?: string;
  key?: NavKey;
  /** Hidden until this client has it. */
  needs?: Feature;
  /** Show it to GBTN admins before the client has it, because they set it up. */
  staffSetUp?: boolean;
  /** Platform admins only. */
  adminOnly?: boolean;
  /** Paths that belong to this tab without being under its address. */
  also?: string[];
};
export type IconName =
  | "home" | "money" | "sales" | "work" | "vantage" | "documents" | "meetings"
  | "today" | "deals" | "people" | "campaigns" | "reports";
export type NavSection = { id: string; label: string; icon: IconName; tabs: NavTab[]; onlySlug?: string };

const CLIENT: NavSection[] = [
  {
    id: "home",
    label: "Home",
    icon: "home",
    tabs: [{ label: "Home", href: "/portal", key: "overview", also: ["/portal/onboarding", "/portal/get-started"], words: "overview start" }],
  },
  {
    id: "money",
    label: "Money",
    icon: "money",
    tabs: [
      { label: "Financials", href: "/portal/financials", key: "financials", words: "profit and loss balance sheet revenue margin statements p&l" },
      { label: "Costs", href: "/portal/fpa", key: "fpa", words: "fp&a overhead sg&a cogs trends spending" },
      { label: "Cash forecast", href: "/portal/cash-forecast", key: "cashForecast", needs: "cash", staffSetUp: true, words: "13 week bank" },
      { label: "CFO Briefing", href: "/portal/briefing", key: "briefing", words: "summary read month" },
    ],
  },
  {
    id: "sales",
    label: "Sales",
    icon: "sales",
    tabs: [
      { label: "Marketing", href: "/portal/marketing", key: "marketing", words: "ads calls spend channels" },
      { label: "Pipeline", href: "/portal/pipeline", key: "pipeline", needs: "pipeline", words: "crm opportunities win rate" },
      { label: "Leads", href: "/portal/leads", key: "leads", needs: "leads", words: "crm" },
      { label: "Quotes and jobs", href: "/portal/jobs", key: "jobs", needs: "jobs", words: "jobber chase schedule bill" },
    ],
  },
  {
    // Four gates decide who has these. See "Four hardcoded floor-daddy gates" in CLAUDE.md.
    id: "ops",
    label: "Operations",
    icon: "work",
    onlySlug: "floor-daddy",
    tabs: [
      { label: "Install pipeline", href: "/portal/ops-reports/install-pipeline", key: "opsReports", words: "ops reports schedule material", also: ["/portal/ops-reports"] },
      { label: "Orders", href: "/portal/ops-reports/orders-pipeline", key: "opsReports", words: "ops reports orders pipeline volume" },
      { label: "Speed to install", href: "/portal/ops-reports/speed-to-install", key: "opsReports", words: "ops reports wait" },
      { label: "Status check", href: "/portal/ops-reports/status-hygiene", key: "opsReports", words: "ops reports status hygiene received" },
      { label: "Levers", href: "/portal/operational-levers", key: "levers", words: "operational levers model" },
      { label: "Pricing", href: "/portal/pricing", key: "pricing", words: "estimate quote" },
    ],
  },
  {
    id: "vantage",
    label: "Vantage",
    icon: "vantage",
    tabs: [
      { label: "Overview", href: "/portal/os", key: "os", words: "vantage operating system pillars" },
      { label: "Four Pillars", href: "/portal/pillars", key: "pillars", needs: "pillars", staffSetUp: true, words: "attract book convert deliver" },
      { label: "Gut Check", href: "/portal/gut-check", key: "gutCheck", needs: "gutCheck", staffSetUp: true, words: "report" },
    ],
  },
  { id: "documents", label: "Documents", icon: "documents", tabs: [{ label: "Documents", href: "/portal/documents", key: "documents", words: "files upload sign" }] },
  { id: "meetings", label: "Meetings", icon: "meetings", tabs: [{ label: "Meetings", href: "/portal/meetings", key: "meetings", words: "video call" }] },
];

const CLIENT_SETTINGS: NavTab[] = [
  { label: "Vantage settings", href: "/portal/vantage", key: "vantage", words: "connections quickbooks jobber crm connect" },
  { label: "Marketing channels", href: "/portal/settings", key: "settings", words: "callrail connect" },
];

/** GBTN's own work. Staff only. */
const FIRM: NavSection[] = [
  { id: "today", label: "Today", icon: "today", tabs: [{ label: "Today", href: "/portal/crm" }] },
  {
    id: "deals",
    label: "Deals",
    icon: "deals",
    tabs: [
      { label: "Deals", href: "/portal/crm/deals", words: "pipeline board" },
      { label: "Agreements", href: "/portal/crm/agreements", words: "msa sow contract sign" },
      // Prospects' own numbers.
      { label: "Gut Checks", href: "/portal/crm/gut-checks", adminOnly: true, words: "assessment prospect" },
    ],
  },
  {
    id: "people",
    label: "People",
    icon: "people",
    tabs: [
      { label: "Contacts", href: "/portal/crm/contacts" },
      { label: "Companies", href: "/portal/crm/companies" },
    ],
  },
  {
    id: "work",
    label: "Work",
    icon: "work",
    tabs: [
      { label: "Tasks", href: "/portal/crm/tasks", words: "to do follow up" },
      { label: "Cases", href: "/portal/crm/cases", words: "tickets support" },
      { label: "Ops Board", href: "/portal/ops-board", words: "projects" },
    ],
  },
  { id: "firm-meetings", label: "Meetings", icon: "meetings", tabs: [{ label: "Meetings", href: "/portal/crm/meetings", words: "video call" }] },
  { id: "campaigns", label: "Campaigns", icon: "campaigns", tabs: [{ label: "Campaigns", href: "/portal/crm/campaigns", words: "email drip" }] },
  {
    id: "reports",
    label: "Reports",
    icon: "reports",
    tabs: [
      { label: "Sales", href: "/portal/crm/overview", words: "overview pipeline sources" },
      // Billing and what people cost.
      { label: "Profit", href: "/portal/crm/profit", adminOnly: true, words: "billing invoices" },
      { label: "Hours", href: "/portal/crm/hours", words: "time timesheet" },
    ],
  },
];

const FIRM_SETTINGS: NavTab[] = [{ label: "CRM settings", href: "/portal/crm/settings", adminOnly: true, words: "twilio callrail outlook quickbooks" }];

export type Viewer = { isAdmin: boolean; isStaff: boolean };
export type Space = { sections: NavSection[]; settings: NavTab[] };

const keep = (sections: NavSection[]) => sections.filter((s) => s.tabs.length > 0);

/** What this person can open for one client. Must match what the pages allow, or links bounce home. */
export function clientSpace(
  viewer: Viewer,
  client: { id: string; slug: string } | null,
  role: ClientRole | null,
  features: FeatureMap | null
): Space {
  // Employees have no client data at all.
  if (!client || (viewer.isStaff && !viewer.isAdmin)) return { sections: [], settings: [] };
  const has = features?.[client.id] ?? null;
  const can = (t: NavTab) =>
    canSeeNav(t.key!, role, viewer.isAdmin) &&
    // No answer about features means show the link: the page explains itself.
    (!t.needs || !has || has.includes(t.needs) || Boolean(t.staffSetUp && viewer.isAdmin));
  return {
    sections: keep(CLIENT.filter((s) => !s.onlySlug || s.onlySlug === client.slug).map((s) => ({ ...s, tabs: s.tabs.filter(can) }))),
    settings: CLIENT_SETTINGS.filter(can),
  };
}

export function firmSpace(viewer: Viewer): Space {
  if (!viewer.isStaff) return { sections: [], settings: [] };
  const can = (t: NavTab) => viewer.isAdmin || !t.adminOnly;
  return { sections: keep(FIRM.map((s) => ({ ...s, tabs: s.tabs.filter(can) }))), settings: FIRM_SETTINGS.filter(can) };
}

const under = (path: string, base: string) =>
  base === "/portal" || base === "/portal/crm" || base === "/portal/ops-reports" ? path === base : path === base || path.startsWith(`${base}/`);

export const tabMatches = (t: NavTab, path: string) => under(path, t.href) || Boolean(t.also?.some((a) => under(path, a)));

export function locate(sections: NavSection[], path: string): { section: NavSection; tab: NavTab } | null {
  for (const section of sections) for (const tab of section.tabs) if (tabMatches(tab, path)) return { section, tab };
  return null;
}

/** Whose space a page belongs to. Null: it belongs to the person, so the menu stays where it was. */
export function spaceOf(path: string): "firm" | "client" | null {
  if (path === "/portal/crm" || path.startsWith("/portal/crm/") || path.startsWith("/portal/ops-board")) return "firm";
  if (path.startsWith("/portal/account") || path.startsWith("/portal/admin")) return null;
  return "client";
}
