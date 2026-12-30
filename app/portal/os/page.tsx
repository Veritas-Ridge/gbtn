import { getActiveClient, getSession, requireCapability, sessionCan } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { NoClientState, PortalHeader, PortalShell } from "@/components/portal/ui";
import { VantageHome } from "@/components/portal/os/vantage-home";
import { buildPillars } from "@/lib/financials/pillars";
import { loadFinancialItems } from "@/lib/financials/source";
import { about, buildReport } from "@/lib/gut-check-report/model";
import { getPublished } from "@/lib/gut-check-report/service";
import { listOperating, PROVIDER_NAME } from "@/lib/operating/service";
import { phoenixDate } from "@/lib/operating/snapshots";
import { getFeed } from "@/lib/ops/feed";
import { clientFeatures } from "@/lib/portal/features";
import { buildFlow, flowFromGutCheck, lastFull, NO_MONTH } from "@/lib/vantage/flow";

/**
 * Vantage, the client's side of it. (Connections and account mapping live at
 * /portal/vantage, "Vantage settings".) One month as a flow, from the client's own
 * CRM, job system and books (lib/vantage/flow.ts), with the levers under it. A
 * client with none of those connected gets its Gut Check's year instead.
 *
 * Same gate as Financials: gate first, fetch second.
 */
export default async function VantageHomePage({ searchParams }: { searchParams: Promise<{ client?: string; month?: string }> }) {
  const sp = await searchParams;
  const client = await getActiveClient(sp.client);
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

  const [published, features, src, systems, feed] = await Promise.all([
    getPublished(client.id),
    clientFeatures([client.id]),
    loadFinancialItems(await createClient(), client.id),
    listOperating(client.id),
    getFeed(client.id),
  ]);
  // A client never gets sent to a page that only says "not ready yet". Staff do,
  // since that's where they set it up. If this didn't load, every link shows.
  const has = (f: "pillars" | "cash") => session.isAdmin || !features || Boolean(features[client.id]?.includes(f));
  const report = published ? buildReport(published.inputs) : null;

  const live = buildFlow({
    books: src.source === "quickbooks" ? buildPillars(src.items) : null,
    systems: (systems ?? []).map((s) => ({ name: PROVIDER_NAME[s.provider], read: s.read })),
    funnel: feed?.funnel ?? null,
  });
  // Counts beat a Gut Check, which is a year at a time. A Gut Check beats dollars alone.
  const yearly = published && !live.counted;
  const flow = yearly ? flowFromGutCheck(published.inputs) : live;
  const today = phoenixDate(Date.now());
  const month =
    flow.months.find((m) => m.ym === sp.month) ??
    lastFull(flow.months, today.slice(0, 7));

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
          ? { title: "Prepare their Gut Check", body: "Check the numbers, then publish. They see it from here once you do. Only GBTN sees this note.", href: gutCheck, action: "Open the Gut Check" }
          : { title: "Your Gut Check is on its way", body: "GBTN is going over your numbers. It shows up here when it's ready.", ...(has("pillars") ? { href: `/portal/pillars${q}`, action: "See your Four Pillars" } : { href: `/portal/briefing${q}`, action: "Read your CFO Briefing" }) };

  return (
    <PortalShell>
      <VantageHome
        clientName={client.name}
        flow={flow}
        month={month ?? { ...NO_MONTH, ym: today.slice(0, 7) }}
        today={today}
        monthHref={`/portal/os${q}`}
        period={yearly ? report!.period : undefined}
        connectHref={sessionCan(session, client.id, "manage_users") ? `/portal/vantage${q}` : null}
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
