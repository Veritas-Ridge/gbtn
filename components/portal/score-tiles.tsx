import type { ReactNode } from "react";
import type { Tile, Tone } from "@/lib/financials/scoreboard";

// The number tiles Home and Financials share, so a change reads the same on both.

const PILL: Record<Tone, string> = {
  good: "bg-profit-tint text-profit",
  watch: "bg-watch-tint text-watch",
  bad: "bg-loss-tint text-loss",
  plain: "bg-paper-tint text-muted",
};
const COLUMNS = { 3: "lg:grid-cols-3", 4: "xl:grid-cols-4" };

export function Chip({ tone, children }: { tone: Tone; children: ReactNode }) {
  return (
    <span className={`inline-flex whitespace-nowrap rounded-full px-2.5 py-0.5 text-[13px] font-semibold ${PILL[tone]}`}>
      {children}
    </span>
  );
}

export function ScoreTiles({ tiles, columns = 4 }: { tiles: Tile[]; columns?: 3 | 4 }) {
  return (
    <ul className={`grid grid-cols-2 gap-3 sm:gap-4 ${COLUMNS[columns]}`}>
      {tiles.map((t) => (
        <li key={t.label} className="flex min-w-0 flex-col items-start gap-1.5 rounded-2xl border border-line bg-white p-4 ring-soft sm:p-5">
          <p className="text-[15px] text-muted">{t.label}</p>
          <p className={`font-bold tracking-tight text-ink ${t.value.length > 9 ? "text-lg" : "text-[26px] leading-tight sm:text-[32px]"}`}>
            {t.value}
          </p>
          {t.note ? <Chip tone={t.tone}>{t.note}</Chip> : null}
          {t.sub ? <p className="text-sm text-caption">{t.sub}</p> : null}
        </li>
      ))}
    </ul>
  );
}
