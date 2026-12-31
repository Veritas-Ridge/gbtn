// ───────────────────────────────────────────────────────────────────────────
// Growth by the Numbers - central content config.
// Edit copy here and it propagates across the whole site.
// ───────────────────────────────────────────────────────────────────────────

import { GUT_CHECK, type PillarKey } from "./gut-check";

export const site = {
  name: "Growth by the Numbers",
  shortName: "GBTN",
  /** Legal entity behind the brand — used in legal notices and copyright. */
  legalName: "Tyler M Briggs Inc",
  tagline:
    "Fractional CFO, COO and software for founder-led service businesses. Know your margin by service, job and team.",
  /** Where the firm is based. Must match the Google Business Profile. */
  city: "Queen Creek",
  domain: "growthbythenumbers.com",
  url: "https://growthbythenumbers.com",
  /** The host that actually serves the site (the bare domain 308s here). Search
   *  signals (canonicals, sitemap, share cards, schema) must name this one. */
  canonicalUrl: "https://www.growthbythenumbers.com",
  founder: {
    name: "Tyler Briggs",
    title: "Founder, President & CFO",
    location: "Arizona · Remote nationwide",
    email: "tyler@tylermbriggs.com",
    phone: "480.407.8503",
    phoneHref: "tel:+14804078503",
    linkedin: "https://www.linkedin.com/in/tylermarkbriggs",
    youtube: "https://www.youtube.com/@Growthbythenumbers",
    /** Two lines under every guide he signs. */
    bio: "Tyler Briggs is a fractional CFO in Arizona and the founder of Growth by the Numbers. As President and CFO of an HVAC company, he helped scale it from about $30M to more than $100M in revenue in three years.",
    // Every "Book a 30 minute call" button opens this. Blank falls back to /contact.
    calendly: "https://calendly.com/tyler-tylermbriggs/30min",
  },
  /** The firm's own accounts, named in the schema so search engines can tie them together. */
  profiles: {
    instagram: "https://www.instagram.com/growthbythenumbers/",
    podcast: "https://podcasts.apple.com/us/podcast/growth-by-the-numbers/id1846946220",
  },
} as const;

// ── Firm positioning ────────────────────────────────────────────────────────
// One buyer: founder-led service businesses doing $5M to $50M, in any industry
// where the thing being sold is a service. PE-backed service platforms are the second audience, reached through the top rung of
// the ladder. What they buy is three things together (see `seats`): a CFO or
// COO in the seat, and the software and AI the company runs on. The four pillars (lib/gut-check.ts) are the method; the free Gut
// Check is the secondary, lower-commitment path, not the headline offer.
export const positioning = {
  badge: "For founder-led service businesses",
  hero: {
    /** Says what we are in plain words, since the headline is a hook. */
    label: "Fractional CFO and COO for service businesses",
    headline: "You're selling more than ever.",
    accent: "So where's the profit?",
    subhead:
      "We're the fractional CFO or COO for founder-led service businesses doing $5M to $50M. We also build and run your software. You see margin by service and team, cash 13 weeks out, and one system from lead to payment.",
  },
} as const;

/** The scroll story under the home hero. Each chapter matches a formation in
 *  components/marketing/block-scene.ts, in this order after the hero. */
export const story = {
  sales: {
    title: "Every block is a job you sold.",
    body: "Revenue is up, the team is busy, and from the top line it all looks healthy.",
  },
  margin: {
    title: "Now look at what each one made.",
    body: "Same jobs, measured by margin. The red ones cost you money. Clean books tell you what happened last month. They don't tell you which work to stop selling.",
  },
  pillars: {
    title: "Four pillars hold the business up.",
    body: "Every dollar you spend funds one of them. We score all four, so you fix the leak that costs the most first.",
  },
  growth: {
    title: "Fix the leaks and growth starts to pay.",
    body: "A weekly scorecard, a cash forecast 13 weeks out and one system from lead to payment keep it that way.",
  },
  note: "The blocks are an illustration, not client data.",
} as const;

// What a client gets: people in the seat plus the system they run. Every line
// here is something we do or have built. Client results and usage figures stay
// out until that client agrees to them being published.
export const seats = [
  {
    id: "cfo",
    label: "The CFO seat",
    title: "Know where the money goes",
    body: "A senior finance lead who turns your books into decisions, without the cost of a full-time CFO.",
    points: [
      "Margin by service, job and team",
      "Cash forecast 13 weeks out",
      "Pricing, budgets and lender reporting",
    ],
  },
  {
    id: "coo",
    label: "The COO seat",
    title: "Get the work running without you",
    body: "An operations lead who fixes the handoffs between sales, scheduling and delivery, and holds the team to the plan.",
    points: [
      "A weekly meeting run on the scorecard",
      "Clear owners, dates and written processes",
      "Less that only the owner can do",
    ],
  },
  {
    id: "software",
    label: "Software and AI",
    title: "Run on one system",
    body: "We build and run the tools your team works in, connected to the systems you already have.",
    points: [
      "Leads, quotes, jobs and payments in one place",
      "Your financials and job numbers behind one login",
      "AI for the repetitive work, people for the decisions",
    ],
  },
] as const;

/** Where AI earns its keep. Shown on Services. */
export const aiUses = [
  {
    title: "It listens to the calls",
    body: "AI writes a summary of each recorded call, so managers can see what customers asked for and coach from what was said.",
  },
  {
    title: "It drafts the monthly briefing",
    body: "A short, plain-English read on your month, written only from figures in your own books. It's told never to make up a number.",
  },
  {
    title: "It helps with follow-up",
    body: "It drafts the next message to a lead from the history on file. Your team decides what goes out.",
  },
] as const;

/** The primary call to action, used by the nav, hero and closing band. */
export const primaryCta = {
  label: "Book a 30 minute call",
  href: site.founder.calendly || "/contact",
} as const;

/** The secondary, lower-commitment path: send in your numbers for a score. */
export const gutCheckCta = {
  label: `Get a free ${GUT_CHECK.name}`,
  href: GUT_CHECK.path,
} as const;

export const nav = [
  { label: "Services", href: "/services" },
  { label: "Results", href: "/results" },
  { label: GUT_CHECK.name, href: GUT_CHECK.path },
  { label: "About", href: "/about" },
  { label: "Contact", href: "/contact" },
] as const;

/** One page per seat, for people searching for the role by name. */
export const cfoPage = { label: "Fractional CFO", href: "/fractional-cfo" } as const;
export const cooPage = { label: "Fractional COO", href: "/fractional-coo" } as const;

/** HVAC landing page, kept for search. Linked from the footer. */
export const hvacPage = {
  label: "Fractional CFO for HVAC",
  href: "/fractional-cfo-for-hvac",
} as const;

/** Search guide with the valuation calculator. */
export const valuationGuide = {
  label: "HVAC valuation calculator",
  href: "/guides/hvac-business-valuation",
} as const;

/** Search guide with the free Excel template. */
export const cashGuide = {
  label: "13 week cash flow template",
  href: "/guides/13-week-cash-flow-forecast",
  template: "/downloads/gbtn-13-week-cash-flow-template.xlsx",
} as const;

// Top-line credibility stats (the founder's resume figures), ordered for a home
// services owner: margin and cash first, deal experience last.
export const stats = [
  { value: "$30M → $100M+", label: "HVAC revenue our founder scaled as President & CFO" },
  { value: "18%", label: "Annualized EBITDA growth driven" },
  { value: "$2M+", label: "In annual savings from banking, insurance and vendor terms" },
  { value: "~30%", label: "Faster reporting after a ServiceTitan and Power BI rollout" },
  { value: "20+", label: "Acquisitions taken from diligence to integration" },
  { value: "12+ yrs", label: "Inside PE-backed and owner-led operators" },
] as const;

// GBTN clients, past and present (scrolling band on Home and Results).
// Logos live in public/clients at 2x; width/height are the display size. `dark`
// sets a light-on-dark logo on a navy tile; `withName` keeps the name beside an
// icon-only mark. A client without a logo shows its name in type.
export type ClientLogo = {
  src: string;
  width: number;
  height: number;
  dark?: boolean;
  withName?: boolean;
};

export const clients: readonly {
  name: string;
  note?: string;
  href: string;
  logo?: ClientLogo;
}[] = [
  {
    name: "Floor Daddy",
    note: "Flooring sales & installation",
    href: "https://floordaddy.com/",
    logo: { src: "/clients/floor-daddy.webp", width: 210, height: 80 },
  },
  {
    name: "Best Landscaping Groups",
    note: "Landscaping",
    href: "https://bestlandscapinggroups.com/",
    logo: { src: "/clients/best-landscaping-groups.webp", width: 72, height: 72, withName: true },
  },
  {
    name: "Air Lily",
    note: "Heating & cooling",
    href: "https://airlily.com/",
    logo: { src: "/clients/air-lily.webp", width: 170, height: 64 },
  },
  {
    name: "Tempe Design Center",
    note: "Building materials",
    href: "https://tempedesigncenter.com/",
    logo: { src: "/clients/tempe-design-center.webp", width: 64, height: 64, withName: true },
  },
  {
    name: "Hungry Investments",
    note: "Real estate development",
    href: "https://hungry-inc.com/",
    logo: { src: "/clients/hungry-investments.webp", width: 165, height: 48, dark: true },
  },
  {
    name: "Empresarios",
    note: "Home service owner community",
    href: "https://joinempresarios.com/",
    logo: { src: "/clients/empresarios.webp", width: 220, height: 48, dark: true },
  },
  {
    name: "MarcorSEN Engineering",
    note: "Forensic structural engineering",
    href: "https://www.marcorforensicexpert.com/",
    logo: { src: "/clients/marcorsen.webp", width: 219, height: 56 },
  },
];

// ── Productized engagements (the real GBTN offer ladder) ────────────────────
// The free Gut Check is step zero; these are the paid rungs after it. `fixes`
// tags each rung with the pillars it works on ("company" = company level).
export type FixArea = PillarKey | "company";

export const fixLabels: Record<FixArea, string> = {
  attract: "Attract",
  book: "Book",
  convert: "Convert",
  deliver: "Deliver",
  company: "Company level",
};

export const gutCheckStep = {
  tier: "Step zero",
  title: GUT_CHECK.name,
  price: "Free",
  summary:
    "Send in your numbers and we score all four pillars: what's working, what's leaking, and what it takes to get dialed in. On the show named, anonymous, or as a private review.",
  points: [
    "About two minutes to submit",
    "Scored from your real P&L and balance sheet",
    `A written ${GUT_CHECK.fixName} plan, ranked by dollars`,
  ],
} as const;

export const services = [
  {
    id: "profit",
    tier: "Diagnostic",
    rung: "diagnose",
    rungLabel: "Diagnose",
    eyebrow: "Start here",
    title: "Profit by the Numbers",
    timeline: "2 to 4 weeks",
    summary:
      "A fast, forensic read on where margin and cash are leaking: by service, job, team and location. You get the ranked plan to stop it, and most owners see measurable improvement inside 30 days.",
    deliverables: [
      "Margin bridge + root-cause driver tree (price / mix / labor / material / overhead)",
      "13-week cash forecast baseline + working-capital opportunities",
      "Full Gut Check scorecard across Attract, Book, Convert and Deliver",
      "Top-10 action plan with owners, timing, and expected impact",
      "Leadership- and sponsor-ready readout",
    ],
    forWho: "Owners whose revenue is up but whose profit isn't.",
    fixes: ["convert", "deliver"],
  },
  {
    id: "scale",
    tier: "Build + Cadence",
    rung: "install",
    rungLabel: "Install",
    eyebrow: "Build the engine",
    title: "Scale by the Numbers",
    timeline: "6 to 12 weeks, then a retainer",
    summary:
      "We put a CFO or COO in the seat, build the software your team runs on, and start the weekly rhythm that makes it stick. Software is scoped and quoted on its own, so you only build what pays.",
    deliverables: [
      "A CFO, a COO, or both, working alongside your managers",
      "Weekly KPI dashboard + decision rhythm",
      "One system from lead to payment, built in stages",
      "Budget + rolling forecast (best / base / downside)",
      "Unit economics by service / team / channel",
      "Monthly close cadence + leadership pack",
      "Pricing + compensation alignment workshop",
    ],
    forWho: "Companies with multiple teams or locations ready to run on one system.",
    fixes: ["attract", "book", "convert", "deliver"],
  },
  {
    id: "institutional",
    tier: "PE-Ready Platform",
    rung: "institutionalize",
    rungLabel: "Institutionalize",
    eyebrow: "Institutional grade",
    title: "Institutional-Grade Scale",
    timeline: "3 to 6+ months",
    summary:
      "The full investor-grade finance stack (board reporting, controls, systems, and M&A integration) so value creation becomes repeatable and the platform is ready for its next phase.",
    deliverables: [
      "Board / IC pack with KPI bridges and cohort views",
      "Controls, policy library, and approval matrix",
      "ERP / BI build leadership (selection to implementation)",
      "M&A diligence + 30/60/90 integration playbook",
      "Lender package + covenant-ready reporting",
    ],
    forWho: "Service platforms preparing for PE, add-ons, a recap or an exit.",
    fixes: ["company"],
  },
] as const;

// Common add-on sprints. Pricing is a consultation conversation, not a rate card.
export const addOns = [
  { name: "13-week cash forecast + cash war room" },
  { name: "Pricing & gross-margin reset sprint" },
  { name: "AP/AR cleanup + collections playbook" },
  { name: "Job / location profitability build" },
  { name: "Vendor negotiation sprint" },
  { name: "Post-acquisition integration sprint (30/60/90)" },
] as const;

// Who GBTN serves: one primary buyer, one adjacent audience.
export const audiences = [
  {
    title: "Founder-led service businesses, $5M to $50M",
    body: "If you sell a service, the same principles apply. Our best fit is a business where revenue is growing faster than profit, and the founder is still the finance department.",
    points: [
      "Margin by service, job, team and location",
      "Cash that keeps up with growth and slow months",
      "Pricing, recurring revenue and close rates that pay off",
    ],
  },
  {
    title: "Service platforms and their sponsors",
    body: "Owners getting ready to sell, and PE-backed roll-ups that need investor-grade reporting, add-ons that actually integrate, and covenant-ready cash.",
    points: [
      "Exit and quality of earnings readiness",
      "Board, sponsor and lender reporting",
      "Add-on acquisition integration",
    ],
  },
] as const;

// "How it works": a call, a diagnostic, then run it every week.
export const process = [
  {
    step: "01",
    title: "Book a 30 minute call",
    body: "Tell us the number that keeps you up at night. If we can move it, we'll show you how. If we can't, we'll point you somewhere better.",
  },
  {
    step: "02",
    title: "Find the leaks",
    body: "In 2 to 4 weeks you see margin by service, job and team, a 13 week cash forecast, and the top 10 fixes ranked by dollars, each with an owner and a date.",
  },
  {
    step: "03",
    title: "Run on the numbers",
    body: "Your CFO or COO runs the weekly scorecard with your team, on software built for how you work, so margin and cash compound quarter after quarter.",
  },
] as const;

// Founder career timeline / track record.
export const trackRecord = [
  {
    company: "Semper Fi Heating & Cooling",
    role: "President & Chief Financial Officer",
    period: "2022-2025",
    backer: "Pulte Capital",
    sector: "Home Services / HVAC",
    highlight:
      "Scaled the platform from ~$30M to $100M+ in revenue in three years while driving 18% annualized EBITDA growth.",
    points: [
      "Led M&A strategy and executed the company's strategic acquisition end to end, from diligence through post-close integration.",
      "Built and ran the finance function from scratch: FP&A, board-grade reporting, KPI dashboards, SOPs, and a weekly operating cadence.",
      "Directed a multi-entity $100M+ P&L and a 50+ person finance, operations, and technology team inside a 300+ FTE organization.",
      "Implemented ServiceTitan and Power BI, cutting reporting cycle times by roughly 30%.",
      "Negotiated banking, insurance, and vendor terms for $2M+ in annual savings, and partnered with the board and PE sponsor on capital allocation and exit planning.",
    ],
  },
  {
    company: "Panoramic Health",
    role: "Financial Integrations Manager",
    period: "2021-2022",
    backer: "Audax Private Equity",
    sector: "Healthcare Platform",
    highlight:
      "Drove financial integration inside a $450M, Audax-backed nephrology platform spanning 3,400+ employees nationwide and acquiring $20-30M of add-on practices every month.",
    points: [
      "Integrated the platform's add-on pipeline at a pace of roughly four practice acquisitions per month, coordinating data migration and systems setup on tight schedules.",
      "Built KPI frameworks and post-integration assessments that cut variance roughly 20%.",
      "Partnered with Finance & Accounting and the Integration Management Office, leading a 15+ person cross-functional team.",
    ],
  },
  {
    company: "OfferPad",
    role: "Property Success Manager",
    period: "2017-2018",
    backer: "PE-backed iBuyer (later public)",
    sector: "Real Estate / PropTech",
    highlight:
      "Operated inside one of the original iBuyer platforms at national scale.",
    points: [
      "Built national holding procedures and managed renovation scheduling for 500+ homes, with ~250 cycling per month.",
      "Modeled customer-acquisition cost and daily holding costs across MSAs, sharpening unit-economics visibility.",
      "Partnered with PE leadership on the financial models behind investment-committee decisions.",
    ],
  },
  {
    company: "Window Rock Capital Partners",
    role: "Associate",
    period: "2012-2015",
    backer: "Family Office Investment Arm",
    sector: "Real Estate / Funds",
    highlight:
      "Started on the capital side: REIT accounting and fund structuring.",
    points: [
      "Built pro-forma models and pitch materials supporting raises of $100M+, and contributed to $50M+ funded into the platform.",
      "Developed underwriting criteria and acquisition and liquidation models aligned to fund return targets.",
      "Worked directly alongside the founder and senior leadership on investor communications.",
    ],
  },
  {
    company: "Copper Mountain Capital",
    role: "Founder",
    period: "2014-2021",
    backer: "Independent Advisory",
    sector: "Multi-Industry",
    highlight:
      "Founded an advisory practice, the forerunner to Growth by the Numbers.",
    points: [
      "Advised 15+ clients across real estate funds and mid-market operating companies on accounting, FP&A, and capital structuring.",
      "Built acquisition models across $200M+ in aggregate deal value and supported nationwide deal pipelines.",
      "Structured GP/LP funds and SPVs and ran property accounting for 200+ doors.",
    ],
  },
] as const;

// Hard-outcome case study cards.
export const results = [
  {
    metric: "$30M → $100M+",
    title: "From regional contractor to platform",
    sector: "PE-backed home services",
    body: "As President & CFO, professionalized finance and operating discipline to triple-plus revenue in three years, turning a founder-led business into an institutional-grade platform.",
  },
  {
    metric: "18%",
    title: "EBITDA growth, every year",
    sector: "Home services",
    body: "FP&A infrastructure, KPI dashboards, and SOPs created the visibility and accountability that compounded margin year over year.",
  },
  {
    metric: "20+ deals",
    title: "Acquisitions that actually integrate",
    sector: "Healthcare & home services",
    body: "Across two PE-backed platforms, led M&A from target evaluation through the post-close integration where most deals lose their synergies.",
  },
  {
    metric: "$2M+",
    title: "Found in the cost structure",
    sector: "Multi-entity operator",
    body: "Renegotiated banking, insurance, and vendor agreements, with annual savings that dropped straight to EBITDA and enterprise value.",
  },
] as const;

// What makes GBTN different.
export const differentiators = [
  {
    title: "We've run a service P&L",
    body: "Our founder was President and CFO of an HVAC company, owning the numbers behind sales, scheduling and the teams doing the work. We know where a service business hides its margin.",
  },
  {
    title: "Numbers your team actually uses",
    body: "Job costing, close rates and team productivity your managers check every week, not a slide deck nobody opens.",
  },
  {
    title: "Software built around you",
    body: "We start with the data you already have in QuickBooks, your CRM and your job or project tools, then build only what's missing.",
  },
  {
    title: "Ready for a buyer when you are",
    body: "Grow, step back or sell: whatever the goal, we build the books and the story a PE buyer pays a premium for.",
  },
] as const;

// The book.
export const book = {
  title: "Growth by the Numbers",
  subtitle: "The operator's system for turning gut into truth.",
  blurb:
    "The four pillars, the numbers behind each one, and the weekly cadence that move smart, hardworking operators off gut instinct and onto a system that compounds.",
} as const;

/** The review calendar with their details filled in. The booking is matched to the form by email. */
export function reviewCalendar(name: string, email: string): string {
  const url = new URL(site.founder.calendly);
  url.searchParams.set("name", name);
  url.searchParams.set("email", email);
  return url.toString();
}
