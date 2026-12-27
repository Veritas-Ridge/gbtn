"use client";

import { money } from "@/lib/financials/metrics";

// What the briefing's charts share. Plain category colors, never the status ones.
export const NAVY = "#11294a";
export const STEEL = "var(--color-steel-bright)";
export const TAUPE = "#9a958c";
export const MUTED = "var(--color-caption)";

export const short = (label: string) => label.split(" ")[0];
export const thousands = (n: number) => `$${(n / 1000).toFixed(0)}K`;

export function Panel({ title, caption, children }: { title: string; caption?: string; children: React.ReactNode }) {
  return (
    <section className="rounded-2xl border border-line bg-white p-5 ring-soft">
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="text-sm font-bold text-ink">{title}</h3>
        {caption ? <p className="text-xs text-caption">{caption}</p> : null}
      </div>
      <div className="mt-4">{children}</div>
    </section>
  );
}

export const tipStyle = { borderRadius: 12, border: "1px solid #e7e2d9", fontSize: 12 } as const;
// recharts' Formatter passes a broad ValueType; coerce to a number for money().
export const moneyFmt = (v: unknown) => money(Number(v) || 0);
