import Link from "next/link";
import { requireStaff } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { PortalHeader, PortalShell } from "@/components/portal/ui";
import { moneyText, type DealMoney } from "@/lib/crm/deal-money";
import { LEAD_PERIODS, LeadSources } from "@/components/portal/crm/lead-sources";
import { loadLeadReport } from "@/lib/crm/lead-report";
import { getDashboard, getStages } from "@/lib/crm/service";
import { getOpenEngagementRungCounts } from "@/lib/crm/engagements";
import {
  LIFECYCLE_LABEL,
  OFFER_RUNGS,
  RUNG_LABEL,
  type LifecycleStage,
} from "@/lib/crm/types";

/** Leads with recurring money, and names the one time money under it. */
function MoneyStat({ label, money, sub }: { label: string; money: DealMoney; sub: string }) {
  const both = money.monthly > 0 && money.once > 0;
  return (
    <Stat
      label={label}
      value={moneyText(both ? { monthly: money.monthly, once: 0 } : money)}
      sub={both ? `plus ${moneyText({ monthly: 0, once: money.once })}, ${sub}` : sub}
    />
  );
}

function Stat({
  label,
  value,
  sub,
}: {
  label: string;
  value: string;
  sub?: string;
}) {
  return (
    <div className="rounded-2xl border border-line bg-white p-5 ring-soft">
      <p className="text-xs font-medium text-caption">{label}</p>
      <p className="mt-2 text-2xl font-bold tracking-tight text-ink">{value}</p>
      {sub ? <p className="mt-1 text-xs text-muted">{sub}</p> : null}
    </div>
  );
}

function CountRow({ label, value }: { label: string; value: number }) {
  return (
    <li className="flex items-center justify-between text-sm">
      <span className="text-muted">{label}</span>
      <span className="font-semibold text-ink">{value}</span>
    </li>
  );
}

export default async function CrmOverview({ searchParams }: { searchParams: Promise<{ leads?: string }> }) {
  // Every page checks for itself. Layouts don't run on every request.
  await requireStaff();
  const { leads } = await searchParams;
  const period = LEAD_PERIODS.find((p) => p.key === leads) ?? LEAD_PERIODS[0];
  const since = period.days === null ? null : new Date(Date.now() - period.days * 864e5).toISOString();
  const db = await createClient();
  const [d, stages, rungs, leadReport] = await Promise.all([
    getDashboard(db),
    getStages(db),
    getOpenEngagementRungCounts(db),
    loadLeadReport(db, since),
  ]);

  // Open deals by stage. Every stage holding an open deal is listed — including
  // won/lost stages, since a deal can be created open in one — and anything left
  // over (no stage, or a stage that no longer exists) lands in "No stage", so the
  // rows always add up to the open-deal count beside them.
  const stageRows = stages
    .map((s) => ({
      id: s.id,
      label: s.is_won ? `${s.name} (won stage)` : s.is_lost ? `${s.name} (lost stage)` : s.name,
      count: d.openDealsByStage[s.id] ?? 0,
    }))
    .filter((r) => r.count > 0);
  const unstaged = d.openDeals - stageRows.reduce((a, r) => a + r.count, 0);

  return (
    <PortalShell wide>
      <PortalHeader
        title="Sales"
        subtitle="What's in the pipeline, and where leads come from"
      />

      <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <MoneyStat label="Open pipeline" money={d.pipelineValue} sub={`${d.openDeals} open deal${d.openDeals === 1 ? "" : "s"}`} />
        <MoneyStat label="Weighted pipeline" money={d.weightedPipeline} sub="adjusted for the chance of closing" />
        <MoneyStat
          label="Won this month"
          money={d.wonValueThisMonth}
          sub={`${d.wonThisMonth} deal${d.wonThisMonth === 1 ? "" : "s"}`}
        />
        <Stat label="Contacts" value={String(d.contactsTotal)} sub={`${d.msgsSent30d} messages sent in 30 days`} />
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <div className="rounded-2xl border border-line bg-white p-6 ring-soft">
          <h2 className="text-base font-bold text-ink">Open deals by stage</h2>
          {d.openDeals === 0 ? (
            <p className="mt-4 text-sm text-muted">No open deals yet.</p>
          ) : (
            <ul className="mt-4 flex flex-col gap-2">
              {stageRows.map((r) => (
                <CountRow key={r.id} label={r.label} value={r.count} />
              ))}
              {unstaged > 0 ? <CountRow label="No stage" value={unstaged} /> : null}
            </ul>
          )}
          <Link href="/portal/crm/deals" className="mt-4 inline-block text-sm font-medium text-brand-700 hover:underline">
            Go to deals →
          </Link>
        </div>

        <div className="rounded-2xl border border-line bg-white p-6 ring-soft">
          <h2 className="text-base font-bold text-ink">Open engagements by rung</h2>
          {rungs === null ? (
            <p className="mt-4 text-sm text-muted">Engagement counts aren&apos;t available right now.</p>
          ) : rungs.total === 0 ? (
            <p className="mt-4 text-sm text-muted">No open engagements.</p>
          ) : (
            <ul className="mt-4 flex flex-col gap-2">
              {OFFER_RUNGS.map((r) => (
                <CountRow key={r} label={RUNG_LABEL[r]} value={rungs[r]} />
              ))}
              <CountRow label="Unset" value={rungs.unset} />
            </ul>
          )}
          <p className="mt-4 text-xs text-caption">
            Drafts are left out. An admin sets a client&apos;s rung from that client&apos;s
            home page.
          </p>
        </div>
      </div>

      <LeadSources report={leadReport} period={period} />

      <div className="mt-4">
        <div className="rounded-2xl border border-line bg-white p-6 ring-soft">
          <h2 className="text-base font-bold text-ink">Contacts by stage</h2>
          <div className="mt-4 flex flex-col gap-2">
            {(Object.keys(LIFECYCLE_LABEL) as LifecycleStage[]).map((s) => {
              const n = d.contactsByStage[s] ?? 0;
              const pct = d.contactsTotal ? Math.round((n / d.contactsTotal) * 100) : 0;
              return (
                <div key={s} className="flex items-center gap-3">
                  <span className="w-24 shrink-0 text-sm text-muted">{LIFECYCLE_LABEL[s]}</span>
                  <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-paper-soft">
                    <div className="h-full rounded-full bg-steel" style={{ width: `${pct}%` }} />
                  </div>
                  <span className="w-10 shrink-0 text-right text-sm font-semibold text-ink">{n}</span>
                </div>
              );
            })}
          </div>
        </div>

      </div>
    </PortalShell>
  );
}
