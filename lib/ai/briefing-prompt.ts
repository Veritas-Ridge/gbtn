import type { BooksRead } from "@/lib/briefing/books";
import type { OperatingRead } from "@/lib/briefing/operating";
import { money, percent } from "@/lib/financials/metrics";

// Builds the grounded prompt for the AI CFO briefing. The model writes the
// narrative, but every number it's allowed to use is computed here and handed
// to it as facts — it is told, explicitly, not to invent figures. That's what
// keeps an "AI summary" from drifting away from the books.

const pct = (v: number | null) => (v == null ? "n/a" : percent(v));
const m = (v: number | null | undefined) => (v == null ? "n/a" : money(v));

export const BRIEFING_SYSTEM = `
You are the operator-CFO for a client of Growth by the Numbers, writing a short briefing for the client's owner. You are pragmatic, direct, and numerate. You sound like a CFO who has run the P&L of a growing service business, not like a chatbot.

Hard rules:
- Use ONLY the figures in the FACTS block. Never invent, estimate, or extrapolate a number that isn't given. If you want to make a point that needs a number you don't have, make the point qualitatively instead.
- Round money the way the facts present it. Don't imply more precision than you're given.
- No preamble, no sign-off, no "as an AI". Start with the single most important thing.
- Plain text only: no markdown headers, no tables, no bullet characters. Short paragraphs a person can read on their phone.
- Never join words or clauses with a dash. Use a period, a comma or a colon.
- Describe the business only as the facts do. If no operating system is connected, stay with the books: don't guess at jobs, backlog, staffing or pipeline.

Write three short sections, each 2-4 sentences, separated by a blank line:
1. Where the business stands this month (profitability and the one number that matters most).
2. What's moving and why (the biggest driver behind the trend, from the facts).
3. The one or two things to do next to scale profitably. Make them concrete and tied to the levers in the facts (overhead lines, cash, and the operating numbers when there are any).

Total length: under 220 words. Be specific and useful, not generic.
`.trim();

export function buildBriefingPrompt(books: BooksRead, systems: OperatingRead[]): string {
  const operating = systems.filter((o) => !o.noAi);
  const { fpa, cash } = books;
  const latest = fpa.kpis[fpa.kpis.length - 1];
  const monthLabel = latest?.label ?? "the latest month";

  // Top SG&A lines by latest-month % of revenue, and the biggest movers.
  const lastIdx = fpa.months.length - 1;
  const sgaLatest = [...fpa.sga]
    .map((l) => ({ label: l.label, pct: l.pctByMonth[lastIdx] }))
    .filter((l) => l.pct != null)
    .sort((a, b) => (b.pct ?? 0) - (a.pct ?? 0))
    .slice(0, 6)
    .map((l) => `  - ${l.label}: ${pct(l.pct)} of revenue`)
    .join("\n");

  const movers = fpa.movers
    .slice(0, 5)
    .map(
      (mv) =>
        `  - ${mv.label} (${mv.group}): ${mv.deltaDollars >= 0 ? "+" : "-"}${m(Math.abs(mv.deltaDollars))} vs prior month` +
        (mv.deltaBps == null ? "" : ` (${mv.deltaBps >= 0 ? "+" : "-"}${Math.abs(Math.round(mv.deltaBps))} bps of revenue)`)
    )
    .join("\n");

  const cashFacts = cash
    ? [
        `  - Cash at month end: ${m(cash.cash)}`,
        cash.owedToYou < 0
          ? `  - Customer balances are negative (${m(cash.owedToYou)}): more credits and prepayments than open invoices. Don't describe this as money customers owe.`
          : `  - Owed by customers: ${m(cash.owedToYou)}${cash.collectDays == null ? "" : `, about ${Math.round(cash.collectDays)} days of revenue`}`,
        `  - Owed to suppliers: ${m(cash.youOwe)}`,
      ].join("\n")
    : "  (no balance sheet for this month)";

  const operatingFacts = operating.length
    ? operating.map((o) => `From ${o.source}:\n${o.facts.map((f) => `  - ${f}`).join("\n")}`).join("\n\n")
    : "No operating system is connected for this client.";

  return `
FACTS for ${monthLabel}

Profitability (this month):
  - Revenue: ${m(latest?.revenue)}
  - Gross margin: ${pct(latest?.grossMargin)}
  - EBITDA margin: ${pct(latest?.ebitdaMargin)}
  - Operating expense as % of revenue: ${pct(latest?.opexRatio)}
  - Revenue growth vs prior month: ${pct(latest?.revenueGrowth)}

Overhead (SG&A) as % of revenue this month, largest first:
${sgaLatest || "  (none)"}

Biggest month-over-month spend movers:
${movers || "  (none)"}

Cash:
${cashFacts}

Operations:
${operatingFacts}

Write the briefing now, following the rules exactly.
`.trim();
}
