"use client";

import { ResponsiveContainer, ComposedChart, Bar, Line, XAxis, YAxis, Tooltip, CartesianGrid, Legend } from "recharts";
import { useActionState } from "react";
import type { BooksRead } from "@/lib/briefing/books";
import type { OperatingRead } from "@/lib/briefing/operating";
import type { Tone } from "@/lib/financials/scoreboard";
import { money } from "@/lib/financials/metrics";
import { generateBriefingAction, type GenerateState } from "@/app/portal/briefing/actions";
import { OperatingChart } from "./operating-chart";
import { OrdersPanels } from "./orders-panels";
import { MUTED, NAVY, STEEL, TAUPE, Panel, short, thousands, tipStyle } from "./chart-bits";

const TONE: Record<Tone, string> = { good: "text-profit", watch: "text-watch", bad: "text-loss", plain: "text-ink" };

function Signal({ label, value, note, sub, tone }: { label: string; value: string; note?: string | null; sub?: string | null; tone: Tone }) {
  return (
    <div className="rounded-2xl border border-line bg-white p-5 ring-soft">
      <p className="text-xs font-semibold uppercase tracking-wide text-caption">{label}</p>
      <p className={`mt-2 text-2xl font-bold tracking-tight ${note ? "text-ink" : TONE[tone]}`}>{value}</p>
      {note ? <p className={`mt-0.5 text-xs font-semibold ${TONE[tone]}`}>{note}</p> : null}
      {sub ? <p className="mt-0.5 text-xs text-muted">{sub}</p> : null}
    </div>
  );
}

type AiSummary = { content: string; model: string | null; generatedAt: string };

// AI narrative when present, deterministic read otherwise. Generation is
// admin-only (it bills GBTN's key); everyone else reads the cached summary.
function TheRead({
  ai,
  fallback,
  clientId,
  isAdmin,
}: {
  ai: AiSummary | null;
  fallback: string;
  clientId: string;
  isAdmin: boolean;
}) {
  const [state, action, pending] = useActionState<GenerateState, FormData>(generateBriefingAction, {});
  const stamp = ai
    ? new Date(ai.generatedAt).toLocaleDateString("en-US", { timeZone: "America/Phoenix" })
    : null;

  return (
    <div className="rounded-2xl border border-line bg-paper-soft/40 p-5 ring-soft">
      <div className="flex items-center justify-between gap-3">
        <p className="text-xs font-semibold uppercase tracking-wide text-caption">
          The read{ai ? <span className="ml-2 font-normal normal-case text-caption">AI · {ai.model ?? "opus"} · {stamp}</span> : null}
        </p>
        {isAdmin ? (
          <form action={action}>
            <input type="hidden" name="clientId" value={clientId} />
            <button
              type="submit"
              disabled={pending}
              className="btn btn-sm btn-secondary"
            >
              {pending ? "Generating…" : ai ? "Regenerate" : "Generate AI summary"}
            </button>
          </form>
        ) : null}
      </div>

      {ai ? (
        <div className="mt-3 grid gap-x-10 gap-y-4 text-sm leading-relaxed text-ink [grid-template-columns:repeat(auto-fit,minmax(24rem,1fr))]">
          {ai.content.split(/\n\s*\n/).map((para, i) => (
            <p key={i}>{para}</p>
          ))}
        </div>
      ) : (
        <p className="mt-2 text-sm leading-relaxed text-ink">{fallback}</p>
      )}

      {state.error ? <p className="mt-2 text-xs text-loss">{state.error}</p> : null}
      {isAdmin && !ai ? (
        <p className="mt-2 text-xs text-caption">
          The read above comes straight from the numbers. Generate an AI written one (needs an Anthropic key under
          Admin → Integrations).
        </p>
      ) : null}
    </div>
  );
}

export function Briefing({
  books,
  operating,
  clientId,
  isAdmin,
  aiSummary,
}: {
  books: BooksRead;
  operating: OperatingRead[];
  clientId: string;
  isAdmin: boolean;
  aiSummary: AiSummary | null;
}) {
  const { scoreboard: sb, cash } = books;
  const read = [...books.reads, ...operating.flatMap((o) => o.reads)].join(" ");
  const chart = books.months;

  return (
    <div className="space-y-8">
      <p className="text-xs text-caption">
        Books through <span className="font-semibold text-muted">{sb.period}</span>.{" "}
        {operating.map((o) => (
          <span key={o.source}>
            {o.source} as of <span className="font-semibold text-muted">{o.asOf ?? "an unknown date"}</span>, which runs ahead of the closed books.{" "}
          </span>
        ))}
        {operating.length === 0 && isAdmin ? "No operating system is connected for this client yet, so this reads the books alone. Connect one on the Vantage page." : null}
      </p>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <Signal label="EBITDA margin" value={sb.margin.value} note={sb.margin.headline} tone={sb.margin.tone} />
        {sb.tiles.map((t) => (
          <Signal key={t.label} {...t} />
        ))}
      </div>

      <TheRead ai={aiSummary} fallback={read} clientId={clientId} isAdmin={isAdmin} />

      {operating.map((o) => (
        <section key={o.source} aria-label={o.source} className="space-y-8">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {o.signals.map((s) => (
              <Signal key={s.label} {...s} />
            ))}
          </div>
          {o.orders ? <OrdersPanels report={o.orders} opsAsOf={o.asOf} /> : null}
          {o.chart ? <OperatingChart chart={o.chart} /> : null}
        </section>
      ))}

      {chart.length > 1 ? (
        <Panel title="Revenue and margin" caption="is growth turning into profit?">
          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={chart} margin={{ top: 8, right: 8, bottom: 4, left: 8 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#eee7db" vertical={false} />
                <XAxis dataKey="label" tickFormatter={short} tick={{ fontSize: 12, fill: MUTED }} axisLine={false} tickLine={false} />
                <YAxis yAxisId="d" tickFormatter={thousands} tick={{ fontSize: 12, fill: MUTED }} axisLine={false} tickLine={false} width={48} />
                <YAxis yAxisId="p" orientation="right" tickFormatter={(v) => `${Math.round(v)}%`} tick={{ fontSize: 12, fill: MUTED }} axisLine={false} tickLine={false} width={44} />
                <Tooltip contentStyle={tipStyle} formatter={(v: unknown, n: unknown) => (n === "Revenue" ? money(Number(v) || 0) : `${Number(v).toFixed(1)}%`)} />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Bar yAxisId="d" dataKey="revenue" name="Revenue" fill={STEEL} radius={[3, 3, 0, 0]} maxBarSize={34} />
                <Line yAxisId="p" dataKey="grossMargin" name="Gross margin" stroke={NAVY} strokeWidth={2.2} dot={{ r: 3 }} />
                <Line yAxisId="p" dataKey="ebitdaMargin" name="EBITDA margin" stroke={TAUPE} strokeWidth={2.2} dot={{ r: 3 }} />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </Panel>
      ) : null}

      {cash ? (
        <Panel title="Cash and what's owed" caption={`end of ${sb.period}`}>
          <dl className="grid gap-4 sm:grid-cols-3">
            {[
              { label: "In the bank", value: money(cash.cash), sub: null },
              { label: "Customers owe you", value: money(cash.owedToYou), sub: cash.owedToYou < 0 ? "Negative: more credits than open invoices" : cash.collectDays == null ? null : `About ${Math.round(cash.collectDays)} days of revenue` },
              { label: "You owe suppliers", value: money(cash.youOwe), sub: null },
            ].map((r) => (
              <div key={r.label}>
                <dt className="text-xs text-caption">{r.label}</dt>
                <dd className="mt-1 text-xl font-bold text-ink">{r.value}</dd>
                {r.sub ? <dd className="text-xs text-muted">{r.sub}</dd> : null}
              </div>
            ))}
          </dl>
        </Panel>
      ) : null}
    </div>
  );
}
