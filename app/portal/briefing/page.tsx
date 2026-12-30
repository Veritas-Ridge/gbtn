import { getSession, getActiveClient, requireCapability } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { loaded } from "@/lib/supabase/read";
import { createAdminClient } from "@/lib/supabase/admin";
import { PortalHeader, PortalShell, EmptyState, NoClientState } from "@/components/portal/ui";
import { Briefing } from "@/components/portal/briefing/briefing";
import { buildBooksRead } from "@/lib/briefing/books";
import { loadOperating } from "@/lib/briefing/sources";
import { loadFinancialItems, periodsFrom } from "@/lib/financials/source";
import { DataSourceNote } from "@/components/portal/data-source-note";

export default async function BriefingPage({
  searchParams,
}: {
  searchParams: Promise<{ client?: string }>;
}) {
  const { client: clientParam } = await searchParams;
  const session = await getSession();
  const activeClient = await getActiveClient(clientParam);
  // Same gate as Financials — this is the P&L, plus operations.
  if (activeClient) await requireCapability(activeClient.id, "financials");

  if (!activeClient) {
    return (
      <PortalShell wide>
        <PortalHeader title="CFO Briefing" />
        <div className="mt-8">
          <NoClientState isAdmin={Boolean(session?.isAdmin)} />
        </div>
      </PortalShell>
    );
  }

  // Gated above (requireCapability financials): live QuickBooks history when
  // the client has it, else the month-end uploads.
  const supabase = await createClient();
  const src = await loadFinancialItems(supabase, activeClient.id);
  const books = buildBooksRead(src.items, periodsFrom(src));
  const operating = books ? await loadOperating(activeClient.id, src.items) : [];

  // Latest cached AI briefing (read via service role — the requireCapability
  // gate above is the real check, and a platform admin may not be a member).
  const { data: summary } = loaded("the briefing", await createAdminClient()
    .from("ai_summaries")
    .select("content, model, generated_at")
    .eq("client_id", activeClient.id)
    .eq("kind", "cfo_briefing")
    .order("generated_at", { ascending: false })
    .limit(1)
    .maybeSingle());

  return (
    <PortalShell wide>
      <PortalHeader
        title="CFO Briefing"
        subtitle={`${activeClient.name} · ${operating.length ? "operations and financials, joined" : "what the books say this month"}`}
      />
      <DataSourceNote src={src} isAdmin={Boolean(session?.isAdmin)} clientId={activeClient.id} />
      <div className="mt-8">
        {books ? (
          <Briefing
            books={books}
            operating={operating}
            clientId={activeClient.id}
            isAdmin={Boolean(session?.isAdmin)}
            aiSummary={
              summary
                ? { content: summary.content, model: summary.model, generatedAt: summary.generated_at }
                : null
            }
          />
        ) : (
          <EmptyState
            title="No financials yet"
            body="The briefing starts from the books. Connect QuickBooks in Vantage settings and approve the account mapping, or load a month end workbook on the Financials tab."
            icon={
              <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" aria-hidden="true">
                <path d="M4 19V5m0 14h16M8 13l3 3 3-6 3 4" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            }
          />
        )}
      </div>
    </PortalShell>
  );
}
