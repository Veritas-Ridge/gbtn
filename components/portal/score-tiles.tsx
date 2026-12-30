import Link from "next/link";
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

export function ScoreTiles({ tiles, columns = 4, hrefFor }: { tiles: Tile[]; columns?: 3 | 4; /** Where a tile leads, by its label. */ hrefFor?: (label: string) => string }) {
  return (
    <ul className={`grid grid-cols-2 gap-3 ${COLUMNS[columns]}`}>
      {tiles.map((t) => (
        <li key={t.label} className={`relative flex min-w-0 flex-col items-start gap-1 rounded-2xl border border-line bg-white p-4 ring-soft ${hrefFor ? "transition-colors focus-within:border-steel hover:border-steel" : ""}`}>
          {hrefFor ? (
            <Link href={hrefFor(t.label)} className="text-sm font-medium text-muted outline-none after:absolute after:inset-0">{t.label}</Link>
          ) : <p className="text-sm font-medium text-muted">{t.label}</p>}
          <p className={`font-bold tracking-tight text-ink ${t.value.length > 9 ? "text-lg" : "text-2xl leading-tight sm:text-[28px]"}`}>
            {t.value}
          </p>
          {t.note ? <Chip tone={t.tone}>{t.note}</Chip> : null}
          {t.sub ? <p className="text-xs text-caption">{t.sub}</p> : null}
        </li>
      ))}
    </ul>
  );
}
