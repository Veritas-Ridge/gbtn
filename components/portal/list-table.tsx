import type { ReactNode } from "react";

/** `right` is how many columns at the end hold numbers. */
export function ListTable({ title, note, head, rows, right, empty }: { title: string; note: string; head: string[]; rows: ReactNode[][]; right: number; empty: string }) {
  const side = (i: number) => (i >= head.length - right ? "text-right tabular-nums" : "text-left");
  return (
    <section aria-label={title} className="rounded-2xl border border-line bg-white p-5 ring-soft">
      <h2 className="text-base font-bold text-ink">{title}</h2>
      <p className="mt-1 max-w-2xl text-sm text-muted">{note}</p>
      {rows.length ? (
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[44rem] text-sm">
            <thead>
              <tr className="text-2xs font-semibold uppercase tracking-[0.12em] text-caption">
                {head.map((h, i) => <th key={h} scope="col" className={`pb-2 pr-4 last:pr-0 ${side(i)}`}>{h}</th>)}
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={i} className="border-t border-line align-top text-ink">
                  {r.map((c, j) => <td key={j} className={`py-2 pr-4 last:pr-0 ${side(j)}`}>{c}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="mt-4 text-sm text-muted">{empty}</p>
      )}
    </section>
  );
}
