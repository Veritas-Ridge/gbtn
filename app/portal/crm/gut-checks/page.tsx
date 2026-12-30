import Link from "next/link";
import { requireAdmin } from "@/lib/auth";
import { CrmNav } from "@/components/portal/crm/crm-nav";
import { SetUpButton } from "@/components/portal/crm/gut-checks-client";
import { Badge } from "@/components/portal/crm/ui";
import { EmptyState, PortalHeader, PortalShell } from "@/components/portal/ui";
import { formatDate } from "@/lib/format";
import { labelOf, REVENUE_BANDS } from "@/lib/gut-check";
import { callTime } from "@/lib/gut-check-intake/model";
import { listQueue } from "@/lib/gut-check-intake/service";
import { statusOf } from "@/lib/gut-check-intake/status";

/** Every Gut Check and where it's up to. Admins only: employees never see a client's numbers. */
export default async function GutChecksPage() {
  await requireAdmin();
  const rows = await listQueue();

  return (
    <PortalShell wide>
      <PortalHeader title="Gut Checks" subtitle="From the form to an assessment ready before the call." />
      <CrmNav />
      <div className="mt-6">
        {rows === null ? (
          <EmptyState title="Not switched on yet" body="Migration 0050 has to be run before Gut Checks show here." />
        ) : rows.length === 0 ? (
          <EmptyState title="No Gut Checks yet" body="When someone sends the form on the website, they show here." />
        ) : (
          <ul className="divide-y divide-line rounded-2xl border border-line bg-white ring-soft">
            {rows.map((r) => {
              const s = statusOf(r.intake);
              const i = r.intake;
              return (
                <li key={r.submissionId} className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0 text-sm">
                    <div className="flex flex-wrap items-center gap-2">
                      {i ? (
                        <Link href={`/portal/crm/gut-checks/${i.id}`} className="font-semibold text-ink hover:text-brand-700">{r.business}</Link>
                      ) : (
                        <span className="font-semibold text-ink">{r.business}</span>
                      )}
                      <Badge tone={s.tone}>{s.label}</Badge>
                    </div>
                    <p className="mt-1 text-muted">
                      {r.name}, {labelOf(REVENUE_BANDS, r.revenueBand)}. Sent {formatDate(r.submittedAt)}.
                    </p>
                    {i?.call_at ? <p className="mt-0.5 text-muted">{i.call_status === "cancelled" ? "Was booked for" : "Call"} {callTime(i.call_at)}.</p> : null}
                    {i?.setup_status === "needs_person" && i.setup_error ? <p className="mt-1 text-loss">{i.setup_error}</p> : null}
                  </div>
                  {!i || i.setup_status !== "done" ? <SetUpButton submissionId={r.submissionId} business={r.business} again={i?.setup_status === "needs_person"} /> : null}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </PortalShell>
  );
}
