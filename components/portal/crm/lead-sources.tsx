import Link from "next/link";
import type { ChannelRow, LeadReport } from "@/lib/crm/channels";
import { formatCurrency } from "@/lib/format";

export const LEAD_PERIODS = [
  { key: "90d", label: "90 days", days: 90 },
  { key: "12m", label: "12 months", days: 365 },
  { key: "all", label: "All time", days: null },
] as const;
export type LeadPeriod = (typeof LEAD_PERIODS)[number];

function wonValue(r: ChannelRow): string {
  const parts = [
    r.wonOnce ? formatCurrency(Math.round(r.wonOnce)) : "",
    r.wonMonthly ? `${formatCurrency(Math.round(r.wonMonthly))}/mo` : "",
  ].filter(Boolean);
  return parts.join(" + ") || "$0";
}

function Cells({ r }: { r: ChannelRow }) {
  return [r.leads, r.real, r.booked, r.deals, r.won, wonValue(r)].map((v, i) => (
    <td key={i} className="whitespace-nowrap px-3 py-2.5 text-right tabular-nums">{v}</td>
  ));
}

function Top({ title, items, empty }: { title: string; items: [string, number][]; empty: string }) {
  return (
    <div className="min-w-0">
      <h3 className="text-sm font-semibold text-ink">{title}</h3>
      {items.length === 0 ? <p className="mt-2 text-sm text-muted-soft">{empty}</p> : (
        <ul className="mt-2 flex flex-col gap-1.5">
          {items.map(([name, n]) => (
            <li key={name} className="flex justify-between gap-3 text-sm">
              <span className="min-w-0 truncate text-muted" title={name}>{name === "/" ? "Home page" : name}</span>
              <span className="font-semibold tabular-nums text-ink">{n}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function LeadSources({ report, period }: { report: LeadReport | null; period: LeadPeriod }) {
  return (
    <section id="leads" className="mt-4 scroll-mt-6 rounded-2xl border border-line bg-white ring-soft">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-6 py-4">
        <div>
          <h2 className="text-base font-bold text-ink">Where leads come from</h2>
          <p className="mt-0.5 text-xs text-muted-soft">People who first reached us in this period, and what has come of them since.</p>
        </div>
        <nav className="flex gap-4 text-sm" aria-label="Period">
          {LEAD_PERIODS.map((p) => (
            <Link
              key={p.key} href={`/portal/crm/overview?leads=${p.key}`} scroll={false}
              aria-current={p.key === period.key ? "page" : undefined}
              className={p.key === period.key ? "font-semibold text-ink" : "text-muted hover:text-ink"}
            >
              {p.label}
            </Link>
          ))}
        </nav>
      </div>
      {!report ? (
        <p className="px-6 py-8 text-center text-sm text-muted">Lead numbers aren&apos;t available right now.</p>
      ) : report.rows.length === 0 ? (
        <p className="px-6 py-8 text-center text-sm text-muted">No leads in this period.</p>
      ) : (
        <>
          <div className="overflow-x-auto px-3 py-2">
            <table className="w-full text-sm text-ink">
              <thead>
                <tr className="text-xs text-muted-soft">
                  <th scope="col" className="px-3 py-2 text-left font-medium">Found us through</th>
                  {["Leads", "Real leads", "Booked a call", "Deals", "Won", "Won value"].map((h) => (
                    <th key={h} scope="col" className="whitespace-nowrap px-3 py-2 text-right font-medium">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {report.rows.map((r) => (
                  <tr key={r.channel}>
                    <th scope="row" className="whitespace-nowrap px-3 py-2.5 text-left font-medium">{r.channel}</th>
                    <Cells r={r} />
                  </tr>
                ))}
              </tbody>
              {report.rows.length > 1 ? (
                <tfoot>
                  <tr className="border-t border-line font-semibold">
                    <th scope="row" className="px-3 py-2.5 text-left">Total</th>
                    <Cells r={report.total} />
                  </tr>
                </tfoot>
              ) : null}
            </table>
          </div>
          <div className="grid gap-6 border-t border-line px-6 py-4 sm:grid-cols-2">
            <Top title="First page they saw" items={report.pages} empty="No visits recorded yet." />
            <Top title="Campaigns" items={report.campaigns} empty="No campaign links used yet." />
          </div>
          <p className="border-t border-line px-6 py-3 text-xs text-muted-soft">
            Real leads leaves out anyone marked as junk, and so does every column after it. People you add by hand count
            once they have a deal or you set how they found us on their contact page.
          </p>
        </>
      )}
    </section>
  );
}
