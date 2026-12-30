import { getActiveClient, getSession, requireCapability } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { NoClientState, PortalHeader, PortalShell } from "@/components/portal/ui";
import { VantageHome, type HomePillar } from "@/components/portal/os/vantage-home";
import { buildPillars } from "@/lib/financials/pillars";
import { loadFinancialItems } from "@/lib/financials/source";
import { PILLARS } from "@/lib/gut-check";
import { about, buildReport, usd } from "@/lib/gut-check-report/model";
import { getPublished } from "@/lib/gut-check-report/service";
import { clientFeatures } from "@/lib/portal/features";

/**
 * Vantage, the client's side of it. (Connections and account mapping live at
 * /portal/vantage, "Vantage settings".) Leads with the published Gut Check, then
 * the books, then the plain idea, whichever the client has.
 *
 * Same gate as Financials: gate first, fetch second.
 */
export default async function VantageHomePage({ searchParams }: { searchParams: Promise<{ client?: string }> }) {
  const client = await getActiveClient((await searchParams).client);
  if (!client) {
    const session = await getSession();
    return (
      <PortalShell>
        <PortalHeader title="Vantage" />
        <div className="mt-8"><NoClientState isAdmin={Boolean(session?.isAdmin)} /></div>
      </PortalShell>
    );
  }
  const session = await requireCapability(client.id, "financials");
  const q = `?client=${client.id}`;

  const [published, features] = await Promise.all([getPublished(client.id), clientFeatures([client.id])]);
  // A client never gets sent to a page that only says "not ready yet". Staff do,
  // since that's where they set it up. If this didn't load, every link shows.
  const has = (f: "pillars" | "cash") => session.isAdmin || !features || Boolean(features[client.id]?.includes(f));
  const report = published ? buildReport(published.inputs) : null;
  // The books are only the fallback, so don't read them when there's a report.
  const src = report ? null : await loadFinancialItems(await createClient(), client.id);
  const books = src?.source === "quickbooks" ? buildPillars(src.items) : null;

  let headline = "Every sale passes through four pillars. Vantage shows what happens in each one, and what gets lost in between.";
  let source: string | null = null;
  let pillars: HomePillar[] = PILLARS.map((p) => ({ key: p.key, name: p.name, value: p.headline, label: p.body }));
  if (report) {
    headline = report.headline;
    source = `From your Gut Check, ${report.period}.`;
    pillars = report.pillars.map((p) => ({ key: p.key, name: p.name, value: p.value, label: p.label }));
  } else if (books && books.revenue > 0) {
    const costs = books.cost.attract + books.cost.book + books.cost.convert + books.cost.deliver;
    const left = 100 - Math.round((costs / books.revenue) * 100);
    headline =
      left >= 0
        ? `Out of every $100 you sell, your four pillars use $${100 - left}. That leaves $${left} to run the company and keep.`
        : `Your four pillars cost $${100 - left} for every $100 you sell, before the cost of running the company.`;
    source = `From QuickBooks, ${books.from === books.to ? books.from : `${books.from} to ${books.to}`}.`;
    pillars = PILLARS.map((p) => ({ key: p.key, name: p.name, value: usd(books.cost[p.key]), label: `${(books.share[p.key] ?? 0).toFixed(1)}% of sales` }));
  }

  const gutCheck = `/portal/gut-check${q}`;
  const next =
    report && report.biggest.moreProfit > 0
      ? {
          title: `Start with ${report.biggest.name}`,
          body: `${report.biggest.step}. On its own that's about ${about(report.biggest.moreProfit)} more gross profit a year.`,
          href: gutCheck,
          action: "See your Gut Check",
        }
      : report
        ? { title: "Your Gut Check is ready", body: "What happens between your pillars, and what to ask next.", href: gutCheck, action: "See your Gut Check" }
        : session.isAdmin
          ? { title: "Prepare their Gut Check", body: "Check the numbers, then publish. This page leads with it once you do. Only GBTN sees this note.", href: gutCheck, action: "Open the Gut Check" }
          : { title: "Your Gut Check is on its way", body: "GBTN is going over your numbers. It shows up here when it's ready.", ...(has("pillars") ? { href: `/portal/pillars${q}`, action: "See your Four Pillars" } : { href: `/portal/briefing${q}`, action: "Read your CFO Briefing" }) };

  return (
    <PortalShell>
      <VantageHome
        clientName={client.name}
        headline={headline}
        source={source}
        pillars={pillars}
        next={next}
        links={[
          ...(has("pillars") ? [{ href: `/portal/pillars${q}`, name: "Four Pillars", body: "What each one costs, month by month" }] : []),
          ...(has("cash") ? [{ href: `/portal/cash-forecast${q}`, name: "Cash forecast", body: "The next 13 weeks" }] : []),
          { href: `/portal/briefing${q}`, name: "CFO Briefing", body: "What the numbers say this month" },
        ]}
      />
    </PortalShell>
  );
}
