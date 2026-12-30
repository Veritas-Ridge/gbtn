import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAdmin } from "@/lib/auth";
import { OperatingChart } from "@/components/portal/briefing/operating-chart";
import { CrmNav } from "@/components/portal/crm/crm-nav";
import { ReviewButtons, SetUpButton } from "@/components/portal/crm/gut-checks-client";
import { Badge } from "@/components/portal/crm/ui";
import { PortalHeader, PortalShell } from "@/components/portal/ui";
import { ReadoutView } from "@/components/portal/vantage/readout";
import { answersOf } from "@/lib/gut-check-intake/assess";
import { callTime, type SourceState } from "@/lib/gut-check-intake/model";
import { getIntake } from "@/lib/gut-check-intake/service";
import { statusOf } from "@/lib/gut-check-intake/status";

// "Build now" reads the prospect's systems and calls the AI before it answers.
export const maxDuration = 300;

const card = "rounded-2xl border border-line bg-white p-5 ring-soft";
const SOURCE: Record<SourceState, { label: string; tone: "green" | "blue" | "amber" | "neutral" }> = {
  read: { label: "Read", tone: "green" },
  attached: { label: "Open it yourself", tone: "blue" },
  problem: { label: "Problem", tone: "amber" },
  missing: { label: "Not provided", tone: "neutral" },
};

/** One Gut Check, for the call. A staff draft: the owner never sees this page. */
export default async function GutCheckPage({ params }: { params: Promise<{ id: string }> }) {
  await requireAdmin();
  const found = await getIntake((await params).id);
  if (!found) notFound();
  const { intake: i, submission: s } = found;
  const a = i.assessment;
  const status = statusOf(i);
  const q = i.client_id ? `?client=${i.client_id}` : "";

  return (
    <PortalShell wide>
      <PortalHeader
        title={String(s.business_name)}
        subtitle={`${s.name}. ${i.call_at ? `${i.call_status === "cancelled" ? "Call cancelled, was" : "Call"} ${callTime(i.call_at)}.` : "No call booked."}`}
        actions={<ReviewButtons id={i.id} canBuild={Boolean(i.client_id) && i.build_status !== "building"} built={Boolean(a)} reviewed={Boolean(i.reviewed_at)} />}
      />
      <CrmNav />

      <div className="mt-6 space-y-6">
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <Badge tone={status.tone}>{status.label}</Badge>
          {a ? <span className="text-muted">Built {callTime(a.builtAt)}.</span> : null}
          {i.owner_done_at ? <span className="text-muted">They said that&apos;s everything.</span> : null}
          {i.client_id ? (
            <>
              <Link href={`/portal/vantage${q}`} className="font-semibold text-brand-700 hover:underline">Vantage</Link>
              <Link href={`/portal/documents${q}`} className="font-semibold text-brand-700 hover:underline">Documents</Link>
            </>
          ) : null}
          {i.crm_contact_id ? <Link href={`/portal/crm/contacts/${i.crm_contact_id}`} className="font-semibold text-brand-700 hover:underline">Contact</Link> : null}
        </div>

        {i.setup_status !== "done" ? (
          <div className={card}>
            <p className="text-sm font-semibold text-ink">Their workspace isn&apos;t set up yet</p>
            <p className="mb-3 mt-1 text-sm text-muted">{i.setup_error ?? "It's set up within a few minutes of a booking."}</p>
            <SetUpButton submissionId={i.submission_id} business={String(s.business_name)} again={Boolean(i.setup_error)} />
          </div>
        ) : null}
        {i.build_error && i.build_status !== "ready" ? (
          <p className="rounded-xl border border-watch/30 bg-watch-tint px-4 py-3 text-sm text-watch">The last build failed: {i.build_error}</p>
        ) : null}

        {a ? (
          <>
            <p className="rounded-xl border border-watch/30 bg-watch-tint px-4 py-3 text-sm text-watch">
              Draft for you. AI wrote the words from the numbers below, so check anything before you say it on the call.
              {a.unreviewed ? ` ${a.unreviewed} QuickBooks accounts were sorted automatically and nobody has approved them.` : ""}
            </p>

            <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
              <section aria-label="Gut Check assessment" className={card}>
                <h2 className="text-base font-bold text-ink">Gut Check assessment</h2>
                {a.narrative?.length ? (
                  a.narrative.map((n) => (
                    <div key={n.heading} className="mt-5">
                      <h3 className="text-sm font-semibold text-ink">{n.heading}</h3>
                      <p className="mt-1 whitespace-pre-line text-sm leading-relaxed text-muted">{n.body}</p>
                    </div>
                  ))
                ) : (
                  <p className="mt-3 text-sm text-muted">{a.narrativeNote ?? "The write up came back empty. Build it again."} The numbers are still here.</p>
                )}
              </section>

              <section aria-label="What came in" className={card}>
                <h2 className="text-base font-bold text-ink">What came in</h2>
                <ul className="mt-3 divide-y divide-line">
                  {a.sources.map((x, n) => (
                    <li key={n} className="py-3 text-sm">
                      <div className="flex items-start justify-between gap-3">
                        <span className="font-semibold text-ink">{x.name}</span>
                        <Badge tone={SOURCE[x.state].tone}>{SOURCE[x.state].label}</Badge>
                      </div>
                      <p className="mt-0.5 break-words text-muted">{x.detail}</p>
                    </li>
                  ))}
                </ul>
              </section>
            </div>

            <h2 className="text-lg font-bold text-ink">Vantage overview</h2>
            {a.readout ? (
              <ReadoutView readout={a.readout} historyFrom={null} historyTo={null} />
            ) : (
              <p className={`${card} text-sm text-muted`}>No QuickBooks history, so there is no overview from the books.</p>
            )}

            {a.files.map((f, n) => (
              <section key={n} className={card}>
                <h3 className="text-sm font-semibold text-ink">{f.kind === "pl" ? "Profit and loss" : "Balance sheet"} from {f.name}</h3>
                <p className="mt-1 text-xs text-caption">Read by keyword from column &ldquo;{f.column}&rdquo;. Nobody has checked it.</p>
                {f.facts.map((x) => <p key={x} className="mt-2 text-sm text-muted">{x}</p>)}
                {f.unmatched.length ? <p className="mt-2 break-words text-xs text-caption">Left out: {f.unmatched.join(", ")}</p> : null}
              </section>
            ))}

            {a.operating.map((o) => (
              <section key={o.source} className={card}>
                <h3 className="text-sm font-semibold text-ink">{o.source}</h3>
                <p className="mt-1 text-xs text-caption">As of {o.asOf ?? "the last read"}</p>
                <dl className="mt-3 grid gap-3 sm:grid-cols-3">
                  {o.signals.map((x) => (
                    <div key={x.label} className="rounded-xl border border-line px-4 py-3">
                      <dt className="text-xs text-caption">{x.label}</dt>
                      <dd className="mt-1 text-xl font-bold tabular-nums text-ink">{x.value}</dd>
                      {x.sub ? <dd className="text-xs text-muted">{x.sub}</dd> : null}
                    </div>
                  ))}
                </dl>
                {o.reads.map((x) => <p key={x} className="mt-3 text-sm text-muted">{x}</p>)}
                {o.chart ? <div className="mt-4"><OperatingChart chart={o.chart} /></div> : null}
              </section>
            ))}
          </>
        ) : i.setup_status === "done" ? (
          <p className={`${card} text-sm text-muted`}>
            Nothing built yet. It builds 15 minutes after they connect or upload something, and the day before the call either way.
          </p>
        ) : null}

        <section aria-label="Their answers" className={card}>
          <h2 className="text-base font-bold text-ink">What they told us</h2>
          <dl className="mt-3 grid gap-4 sm:grid-cols-2">
            {answersOf(s).map(([k, v]) => (
              <div key={k} className="text-sm">
                <dt className="text-xs text-caption">{k}</dt>
                <dd className="mt-0.5 whitespace-pre-line break-words text-ink">{v}</dd>
              </div>
            ))}
          </dl>
        </section>
      </div>
    </PortalShell>
  );
}
