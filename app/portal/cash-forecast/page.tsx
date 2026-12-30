import Link from "next/link";
import { getActiveClient, getSession, requireCapability } from "@/lib/auth";
import { EmptyState, NoClientState, PortalHeader, PortalShell } from "@/components/portal/ui";
import { ForecastEditor } from "@/components/portal/cash-forecast/forecast-editor";
import { ForecastView, shortDay, WeeklyCheck } from "@/components/portal/cash-forecast/forecast-view";
import { getForecastState, getPublishedForecast, getWeeklyCheck } from "@/lib/cash-forecast/service";
import { getConnectionSummary } from "@/lib/vantage/service";
import { site } from "@/lib/site";

// Reading QuickBooks (a server action posted from this page) can be slow.
export const maxDuration = 300;

/**
 * 13 week cash forecast. Same gate as Financials: gate first, fetch second
 * (the loaders use the service role). GBTN admins get the working forecast;
 * everyone else gets only the published snapshot, and the working copy is
 * never fetched for them.
 */
export default async function CashForecastPage({ searchParams }: { searchParams: Promise<{ client?: string }> }) {
  const { client: clientParam } = await searchParams;
  const client = await getActiveClient(clientParam);
  if (!client) {
    const session = await getSession();
    return (
      <PortalShell wide>
        <PortalHeader title="Cash forecast" />
        <div className="mt-8">
          <NoClientState isAdmin={Boolean(session?.isAdmin)} />
        </div>
      </PortalShell>
    );
  }
  const session = await requireCapability(client.id, "financials");
  return (
    <PortalShell wide>
      <PortalHeader title="Cash forecast" subtitle={`${client.name}: the next 13 weeks of cash, week by week`} />
      <div className="mt-8 space-y-6">{session.isAdmin ? <Working clientId={client.id} clientName={client.name} /> : <Shared clientId={client.id} />}</div>
    </PortalShell>
  );
}

async function Shared({ clientId }: { clientId: string }) {
  const [current, check] = await Promise.all([getPublishedForecast(clientId), getWeeklyCheck(clientId)]);
  if (!current) return <EmptyState title="Your forecast isn't ready yet" body="It appears here once Tyler has built it and gone over it with you." />;
  const { forecast, note } = current.published;
  return (
    <>
      <div className="rounded-2xl border border-line bg-white p-5 ring-soft">
        <p className="text-sm font-semibold text-ink">
          From {site.founder.name}, as of {shortDay(forecast.asOf)}
        </p>
        {note ? <p className="mt-2 whitespace-pre-wrap text-sm text-ink">{note}</p> : null}
        <p className="mt-2 text-sm text-muted">This is a planning estimate, not a promise. Tell us about anything big that&apos;s missing.</p>
      </div>
      <ForecastView forecast={forecast} />
      <WeeklyCheck rows={check} />
    </>
  );
}

async function Working({ clientId, clientName }: { clientId: string; clientName: string }) {
  const [state, conn, check] = await Promise.all([getForecastState(clientId), getConnectionSummary(clientId), getWeeklyCheck(clientId)]);
  if (!state.ready) return <EmptyState title="One setup step left" body="Apply migration 0046_cash_forecast.sql, then reload this page." />;
  if (!conn?.connected && !state.pull) {
    return (
      <>
        <EmptyState title="The forecast needs QuickBooks" body="Connect this client's QuickBooks in Vantage settings, then come back here." />
        <p className="text-center text-sm">
          <Link href={`/portal/vantage?client=${clientId}`} className="font-medium text-brand-700 underline-offset-4 hover:underline">
            Open Vantage settings for {clientName}
          </Link>
        </p>
      </>
    );
  }
  return (
    <>
      <ForecastEditor
        key={clientId}
        clientId={clientId}
        clientName={clientName}
        pull={state.pull}
        pulledAt={state.pulledAt}
        items={state.items}
        settings={state.settings}
        published={state.published && state.publishedAt ? { at: state.publishedAt, asOf: state.published.forecast.asOf, note: state.published.note } : null}
      />
      <WeeklyCheck rows={check} />
    </>
  );
}
