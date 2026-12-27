import { money, percent } from "@/lib/financials/metrics";
import { monthLabel, rangeLabel, type Finding, type Readout } from "@/lib/vantage/analysis";
import { CASH_LEVELS, type CashLevel } from "@/lib/vantage/cash";

/**
 * The Vantage readout: trailing-twelve-month scorecard, findings with the
 * validation questions for the readout meeting, and the monthly trend as a
 * table. Server component; renders only what computeReadout produced.
 */

const SEVERITY: Record<Finding["severity"], { label: string; tone: string; icon: string }> = {
  high: { label: "Worth asking first", tone: "border-loss/30 bg-loss-tint text-loss", icon: "!" },
  medium: { label: "Worth asking", tone: "border-watch/30 bg-watch-tint text-watch", icon: "?" },
  info: { label: "For context", tone: "border-line bg-paper-soft text-muted", icon: "i" },
};

const CASH_TONE: Record<CashLevel, string> = { healthy: "text-profit", watch: "text-watch", act: "text-loss", stop: "text-loss" };

function Tile({ label, value, note, noteTone = "text-muted" }: { label: string; value: string; note?: string; noteTone?: string }) {
  return (
    <div className="rounded-xl border border-line bg-white px-4 py-3">
      <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-caption">{label}</p>
      <p className="mt-1 text-xl font-bold tracking-tight text-ink tabular-nums">{value}</p>
      {note ? <p className={`mt-0.5 text-xs ${noteTone}`}>{note}</p> : null}
    </div>
  );
}

const days = (n: number | null) => (n == null ? "—" : `${Math.round(n)} days`);

export function ReadoutView({ readout, historyFrom, historyTo }: { readout: Readout; historyFrom: string | null; historyTo: string | null }) {
  const { scorecard: sc, cash, findings, coverage, months, limits } = readout;
  const span = months.length ? `${rangeLabel(months[0].month, months[months.length - 1].month)} (${months.length} month${months.length === 1 ? "" : "s"})` : null;
  const recent = months.slice(-12).reverse();
  const coverageWarn = (coverage.plShareUnmapped ?? 0) >= 1 || (coverage.bsShareUnmapped ?? 0) >= 1;

  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-line bg-white p-5 ring-soft">
        <div className="flex flex-col gap-1 sm:flex-row sm:items-baseline sm:justify-between">
          <p className="text-sm font-semibold text-ink">Readout</p>
          <p className="text-xs text-caption">
            {span ? `Books in QuickBooks: ${span}` : historyFrom && historyTo ? `Pulled ${rangeLabel(historyFrom.slice(0, 7), historyTo.slice(0, 7))}, no activity found` : null}
            {sc ? ` · Scorecard: ${sc.scope === "t12" ? "last 12 months" : "year to date"}` : ""}
          </p>
        </div>

        {sc ? (
          <div className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-4">
            <Tile
              label={sc.scope === "t12" ? "Revenue, last 12 months" : `Revenue, ${sc.months} months`}
              value={money(sc.revenue)}
              note={
                sc.revenueGrowth != null
                  ? `${sc.revenueGrowth >= 0 ? "Up" : "Down"} ${Math.abs(sc.revenueGrowth).toFixed(1)}% on the year before`
                  : sc.scope === "ytd"
                    ? rangeLabel(sc.from, sc.to)
                    : undefined
              }
            />
            <Tile label="Gross margin" value={percent(sc.grossMargin)} />
            <Tile label="Delivery margin" value={percent(sc.deliveryMargin)} note="After all Deliver costs" />
            <Tile label="EBITDA margin" value={percent(sc.ebitdaMargin)} />
            <Tile label="Attract cost" value={percent(sc.stageShare.attract)} note="Of revenue" />
            <Tile label="Days to collect" value={days(sc.dso)} note={`As of ${monthLabel(sc.to)}`} />
            {cash ? (
              <Tile
                label="Cash cushion"
                value={cash.usable <= 0 ? "None" : `${cash.weeks.toFixed(1)} weeks`}
                note={`${CASH_LEVELS.find((l) => l.key === cash.level)!.label}, as of ${monthLabel(cash.month)}`}
                noteTone={CASH_TONE[cash.level]}
              />
            ) : null}
          </div>
        ) : (
          <p className="mt-3 text-sm text-muted">No P&amp;L activity found in the pulled months.</p>
        )}

        {limits.length ? (
          <p className="mt-4 text-xs text-muted">
            <span className="font-semibold text-ink">What these books can't show yet.</span> {limits.join(" ")}
          </p>
        ) : null}

        {coverageWarn ? (
          <p className="mt-4 rounded-lg border border-watch/30 bg-watch-tint px-3 py-2 text-xs text-watch">
            Not yet in the numbers:{" "}
            {[
              (coverage.plShareUnmapped ?? 0) >= 0.05 ? `${percent(coverage.plShareUnmapped, 1)} of P&L activity` : null,
              (coverage.bsShareUnmapped ?? 0) >= 0.05 ? `${percent(coverage.bsShareUnmapped, 1)} of balances` : null,
            ]
              .filter(Boolean)
              .join(" and ")}{" "}
            {(coverage.plShareUnmapped ?? 0) >= 0.05 && (coverage.bsShareUnmapped ?? 0) >= 0.05 ? "sit" : "sits"} on accounts without an approved mapping
            {coverage.unmappedAccounts.length ? ` (${coverage.unmappedAccounts.slice(0, 4).join(", ")})` : ""}. Approve them
            in Account mapping to include them.
          </p>
        ) : null}
      </div>

      <div className="rounded-2xl border border-line bg-white p-5 ring-soft">
        <p className="text-sm font-semibold text-ink">What the books say</p>
        <p className="mt-1 text-sm text-muted">Patterns found in the history, each with the question to ask in the readout meeting.</p>
        {findings.length === 0 ? (
          <p className="mt-4 text-sm text-muted">
            No cash, margin, collections, overhead or seasonal pattern cleared the thresholds.
          </p>
        ) : (
          <ul className="mt-4 space-y-3">
            {findings.map((f, i) => {
              const s = SEVERITY[f.severity];
              return (
                <li key={`${f.kind}-${f.from}-${i}`} className="rounded-xl border border-line p-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${s.tone}`}>
                      <span aria-hidden className="font-bold">{s.icon}</span>
                      {s.label}
                    </span>
                    <span className="text-xs text-caption">{rangeLabel(f.from, f.to)}</span>
                  </div>
                  <p className="mt-2 text-sm font-semibold text-ink">{f.title}</p>
                  <p className="mt-1 text-sm text-muted">{f.detail}</p>
                  <p className="mt-2 border-l-2 border-steel pl-3 text-sm text-ink">
                    <span className="font-semibold">Ask:</span> {f.question}
                  </p>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {recent.length > 0 ? (
        <div className="rounded-2xl border border-line bg-white p-5 ring-soft">
          <p className="text-sm font-semibold text-ink">Last {recent.length} months</p>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[40rem] text-right text-sm tabular-nums">
              <thead>
                <tr className="text-[11px] font-semibold uppercase tracking-[0.12em] text-caption">
                  <th className="pb-2 text-left">Month</th>
                  <th className="pb-2">Revenue</th>
                  <th className="pb-2">Gross margin</th>
                  <th className="pb-2">EBITDA margin</th>
                  <th className="pb-2">Overhead</th>
                  <th className="pb-2">Cash</th>
                  <th className="pb-2">Receivables</th>
                  <th className="pb-2">Days to collect</th>
                </tr>
              </thead>
              <tbody>
                {recent.map((m) => (
                  <tr key={m.month} className="border-t border-line text-ink">
                    <td className="py-2 text-left">{monthLabel(m.month)}</td>
                    <td className="py-2">{money(m.revenue)}</td>
                    <td className="py-2">{percent(m.grossMargin)}</td>
                    <td className="py-2">{percent(m.ebitdaMargin)}</td>
                    <td className="py-2">{money(m.overhead)}</td>
                    <td className="py-2">{money(m.cash)}</td>
                    <td className="py-2">{money(m.ar)}</td>
                    <td className="py-2">{days(m.dso)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}
    </div>
  );
}
