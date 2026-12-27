import { usd } from "@/lib/vantage/format";
import type { CheckRow, Forecast, ForecastLine, WeekStatus } from "@/lib/cash-forecast/model";

/**
 * The 13 week forecast as the client reads it: headline numbers, cash at the
 * end of each week, then every line behind it. No server imports: the GBTN
 * editor renders it live while someone types.
 */

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const shortDay = (iso: string) => `${MONTHS[Number(iso.slice(5, 7)) - 1]} ${Number(iso.slice(8, 10))}`;
export const dollars = (n: number) => {
  const r = Math.round(n);
  return `${r < 0 ? "-" : ""}$${Math.abs(r).toLocaleString("en-US")}`;
};
const cell = (n: number) => (Math.round(n) === 0 ? "" : dollars(n));

const STATUS: Record<WeekStatus, { word: string; text: string; bar: string }> = {
  ok: { word: "OK", text: "text-muted", bar: "bg-navy-2" },
  low: { word: "Low", text: "text-watch", bar: "bg-watch" },
  out: { word: "Out of cash", text: "text-loss", bar: "bg-loss" },
};

function Tile({ label, value, note, tone = "text-muted" }: { label: string; value: string; note: string; tone?: string }) {
  return (
    <div className="rounded-xl border border-line bg-white px-4 py-3">
      <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-caption">{label}</p>
      <p className="mt-1 text-xl font-bold tracking-tight text-ink tabular-nums">{value}</p>
      <p className={`mt-0.5 text-xs ${tone}`}>{note}</p>
    </div>
  );
}

export function ForecastView({ forecast: f, showNotes = false }: { forecast: Forecast; showNotes?: boolean }) {
  const low = f.weeks[f.lowest];
  const last = f.weeks[f.weeks.length - 1];
  const change = last.ending - f.opening;
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Tile label="Cash now" value={usd(f.opening)} note={`In QuickBooks, ${shortDay(f.asOf)}`} />
        <Tile label="Lowest week" value={usd(low.ending)} note={`${STATUS[low.status].word}, week ${f.lowest + 1}, ending ${shortDay(low.end)}`} tone={STATUS[low.status].text} />
        <Tile
          label={f.minCash != null ? "Weeks below minimum" : "Weeks out of cash"}
          value={String(f.weeksBelow)}
          note={f.minCash != null ? `Minimum is ${usd(f.minCash)}` : "No minimum set"}
          tone={f.weeksBelow ? STATUS[low.status].text : "text-muted"}
        />
        <Tile label="Cash in 13 weeks" value={usd(last.ending)} note={`${change >= 0 ? "Up" : "Down"} ${usd(Math.abs(change))} from now`} />
      </div>
      <Chart f={f} />
      <Table f={f} />
      {showNotes && f.notes.length ? (
        <div className="rounded-2xl border border-line bg-white p-5 ring-soft">
          <p className="text-sm font-semibold text-ink">Check before you publish</p>
          <ul className="mt-3 list-disc space-y-1.5 pl-5 text-sm text-muted">
            {f.notes.map((n) => (
              <li key={n}>{n}</li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}

function Chart({ f }: { f: Forecast }) {
  const top = Math.max(1, f.minCash ?? 0, ...f.weeks.map((w) => w.ending));
  const bottom = Math.min(0, ...f.weeks.map((w) => w.ending));
  const pct = (v: number) => ((v - bottom) / (top - bottom)) * 100;
  return (
    <div className="rounded-2xl border border-line bg-white p-5 ring-soft">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-semibold text-ink">Cash at the end of each week</p>
        {f.minCash ? (
          <p className="flex items-center gap-2 text-xs text-muted">
            <span className="w-6 border-t border-dashed border-steel" aria-hidden /> Minimum {usd(f.minCash)}
          </p>
        ) : null}
      </div>
      <div className="relative mt-9 h-52" role="img" aria-label={`Cash by week. Lowest is ${dollars(f.weeks[f.lowest].ending)} in week ${f.lowest + 1}. The table below has every figure.`}>
        <div className="absolute inset-x-0 border-t border-line" style={{ bottom: `${pct(0)}%` }} />
        {f.minCash ? (
          <div className="pointer-events-none absolute inset-x-0 z-10 border-t border-dashed border-steel-bright" style={{ bottom: `${pct(f.minCash)}%` }} />
        ) : null}
        <div className="absolute inset-0 flex gap-1 sm:gap-2">
          {f.weeks.map((w, i) => {
            const at = pct(Math.max(0, w.ending));
            const base = pct(Math.min(0, w.ending));
            return (
              <div key={w.start} className="group relative flex-1">
                <div
                  className={`absolute inset-x-0 mx-auto max-w-10 ${w.ending >= 0 ? "rounded-t" : "rounded-b"} ${STATUS[w.status].bar} group-hover:opacity-80`}
                  style={{ bottom: `${base}%`, height: `${Math.max(0.5, at - base)}%` }}
                />
                {i === f.lowest ? (
                  <span className="absolute left-1/2 z-20 -translate-x-1/2 whitespace-nowrap rounded bg-white/85 px-1 text-xs font-semibold tabular-nums text-ink" style={{ bottom: `calc(${at}% + 3px)` }}>
                    {usd(w.ending)}
                  </span>
                ) : null}
                <div
                  className={`pointer-events-none absolute top-0 z-30 hidden w-44 rounded-lg border border-line bg-white p-3 text-xs text-muted shadow-lg group-hover:block ${i < 6 ? "left-0" : "right-0"}`}
                >
                  <p className="font-semibold text-ink">
                    Week {i + 1}, {shortDay(w.start)} to {shortDay(w.end)}
                  </p>
                  <Tip label="In" value={dollars(w.cashIn)} />
                  <Tip label="Out" value={dollars(w.cashOut)} />
                  <Tip label="Left" value={dollars(w.ending)} strong />
                </div>
              </div>
            );
          })}
        </div>
      </div>
      <div className="mt-2 flex gap-1 sm:gap-2" aria-hidden>
        {f.weeks.map((w, i) => (
          <div key={w.start} className="min-w-0 flex-1 text-center text-[11px] leading-tight text-caption">
            <span className="sm:hidden">{i + 1}</span>
            <span className="hidden sm:inline">{shortDay(w.end)}</span>
            {w.status !== "ok" ? <span className={`block font-semibold ${STATUS[w.status].text}`}>{w.status === "low" ? "Low" : "Out"}</span> : null}
          </div>
        ))}
      </div>
    </div>
  );
}

function Tip({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  return (
    <p className={`mt-1 flex justify-between gap-3 ${strong ? "font-semibold text-ink" : ""}`}>
      <span>{label}</span>
      <span className="tabular-nums">{value}</span>
    </p>
  );
}

const first = "sticky left-0 z-10 bg-white py-2 pr-4 text-left";

function Table({ f }: { f: Forecast }) {
  const rows = (dir: ForecastLine["direction"]) =>
    f.lines
      .filter((l) => l.direction === dir)
      .map((l) => (
        <tr key={l.key}>
          <th scope="row" className={`${first} font-normal text-muted`}>
            {l.label}
          </th>
          {l.weeks.map((v, i) => (
            <td key={i} className="px-2 py-2 text-right text-muted">
              {cell(v)}
            </td>
          ))}
        </tr>
      ));
  const total = (label: string, pick: (w: Forecast["weeks"][number]) => number) => (
    <tr className="border-t border-line font-semibold text-ink">
      <th scope="row" className={`${first} font-semibold`}>
        {label}
      </th>
      {f.weeks.map((w) => (
        <td key={w.start} className="px-2 py-2 text-right">
          {dollars(pick(w))}
        </td>
      ))}
    </tr>
  );
  return (
    <div className="rounded-2xl border border-line bg-white p-5 ring-soft">
      <p className="text-sm font-semibold text-ink">Week by week</p>
      <div className="mt-3 overflow-x-auto" tabIndex={0} role="region" aria-label="Forecast by week">
        <table className="w-full min-w-[72rem] text-sm tabular-nums">
          <thead className="text-xs text-caption">
            <tr>
              <th scope="col" className={`${first} font-semibold`}>
                Week ending
              </th>
              {f.weeks.map((w) => (
                <th key={w.start} scope="col" className="px-2 py-2 text-right font-semibold">
                  {shortDay(w.end)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows("in")}
            {total("Total in", (w) => w.cashIn)}
            {rows("out")}
            {total("Total out", (w) => w.cashOut)}
            {total("Cash at end of week", (w) => w.ending)}
            <tr>
              <th scope="row" className={`${first} font-normal text-muted`}>
                Status
              </th>
              {f.weeks.map((w) => (
                <td key={w.start} className={`px-2 py-2 text-right text-xs font-semibold ${STATUS[w.status].text}`}>
                  {STATUS[w.status].word}
                </td>
              ))}
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** How close last week's forecast came. Hidden until there is a week to compare. */
export function WeeklyCheck({ rows }: { rows: CheckRow[] }) {
  const done = rows.filter((r) => r.actual != null);
  if (done.length === 0) return null;
  return (
    <div className="rounded-2xl border border-line bg-white p-5 ring-soft">
      <p className="text-sm font-semibold text-ink">How close we came</p>
      <p className="mt-1 text-sm text-muted">Each week&apos;s forecast against the QuickBooks balance once the week was over.</p>
      <div className="mt-3 overflow-x-auto">
        <table className="w-full max-w-2xl text-sm tabular-nums">
          <thead className="text-xs text-caption">
            <tr>
              <th scope="col" className="py-2 text-left font-semibold">Week of</th>
              <th scope="col" className="px-2 py-2 text-right font-semibold">Forecast</th>
              <th scope="col" className="px-2 py-2 text-right font-semibold">Actual</th>
              <th scope="col" className="px-2 py-2 text-right font-semibold">Difference</th>
            </tr>
          </thead>
          <tbody className="text-muted">
            {done.map((r) => (
              <tr key={r.weekStart} className="border-t border-line">
                <th scope="row" className="py-2 text-left font-normal">{shortDay(r.weekStart)}</th>
                <td className="px-2 py-2 text-right">{dollars(r.forecast)}</td>
                <td className="px-2 py-2 text-right text-ink">{dollars(r.actual!)}</td>
                <td className="px-2 py-2 text-right">
                  {dollars(Math.abs(r.difference!))} {r.difference! >= 0 ? "more" : "less"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
