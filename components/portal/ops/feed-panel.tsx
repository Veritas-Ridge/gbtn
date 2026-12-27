"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { refreshFeedAction, setFeedModeAction, type FeedState } from "@/app/portal/ops-reports/feed-actions";
import { fmtDate, money } from "@/lib/ops/format";
import type { FeedComparison } from "@/lib/ops/feed";

export type FeedPanelProps = {
  clientId: string;
  mode: "preview" | "live";
  /** Already written out in Phoenix time by the server. */
  refreshed: string | null;
  /** More than a day and a half since a good pull. */
  stale: boolean;
  hasRun: boolean;
  lastError: string | null;
  warnings: string[];
  isAdmin: boolean;
  compare: FeedComparison | null;
};

const count = (n: number) => n.toLocaleString("en-US");

export function FeedPanel(p: FeedPanelProps) {
  const router = useRouter();
  const [state, setState] = useState<FeedState>({});
  const [busy, start] = useTransition();
  const [asking, setAsking] = useState(false);

  const run = (fn: () => Promise<FeedState>) =>
    start(async () => {
      setState({});
      try {
        setState(await fn());
      } catch {
        setState({ error: "That didn't reach the server. Check your connection and retry." });
      }
      setAsking(false);
      router.refresh();
    });

  const live = p.mode === "live";
  const c = p.compare;

  return (
    <section aria-label="Razzle feed" className="mt-4 rounded-lg border border-line bg-white px-5 py-4 ring-soft">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="text-sm">
          <p className="font-semibold text-ink">
            {live ? "These reports read Razzle" : "These reports read the uploaded export"}
          </p>
          <p className="mt-0.5 text-muted">
            {p.refreshed ? `Razzle last refreshed ${p.refreshed}.` : "Razzle has not been read yet."}
            {live ? " It refreshes every morning." : ""}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => run(() => refreshFeedAction(p.clientId))}
            className="rounded-md bg-ink px-4 py-2 text-sm font-semibold text-cream transition-colors hover:bg-ink-soft disabled:opacity-60"
          >
            {busy ? "Working…" : "Refresh now"}
          </button>
          {p.isAdmin && (live || p.hasRun) && !asking ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => setAsking(true)}
              className="rounded-md border border-line px-4 py-2 text-sm font-semibold text-ink transition-colors hover:bg-paper-soft disabled:opacity-60"
            >
              {live ? "Go back to the upload" : "Switch reports to Razzle"}
            </button>
          ) : null}
        </div>
      </div>

      {asking ? (
        <div className="mt-3 flex flex-wrap items-center gap-3 rounded-md bg-paper-tint px-4 py-3 text-sm text-ink">
          <span>
            {live
              ? "Everyone will see the last uploaded export again."
              : "Everyone who opens Ops Reports or the CFO Briefing will see Razzle's orders. You can switch back."}
          </span>
          <button
            type="button"
            disabled={busy}
            onClick={() => run(() => setFeedModeAction(p.clientId, live ? "preview" : "live"))}
            className="rounded-md bg-ink px-3 py-1.5 text-sm font-semibold text-cream hover:bg-ink-soft disabled:opacity-60"
          >
            {live ? "Use the upload" : "Use Razzle"}
          </button>
          <button type="button" disabled={busy} onClick={() => setAsking(false)} className="text-sm text-muted hover:text-ink">
            Cancel
          </button>
        </div>
      ) : null}

      <div role="status">
        {state.error ? <p className="mt-2 text-sm text-loss">Not done: {state.error}</p> : null}
        {state.ok && state.message ? <p className="mt-2 text-sm text-brand-700">{state.message}</p> : null}
      </div>
      {!state.error && p.lastError ? (
        <p className="mt-2 text-sm text-watch">Watch: the last refresh didn&apos;t work. {p.lastError}</p>
      ) : null}
      {p.stale && !p.lastError ? (
        <p className="mt-2 text-sm text-watch">Watch: Razzle has not refreshed in over a day.</p>
      ) : null}

      {p.isAdmin && p.warnings.length ? (
        <ul className="mt-2 space-y-1">
          {p.warnings.map((w) => (
            <li key={w} className="text-xs text-watch">
              Note: {w}
            </li>
          ))}
        </ul>
      ) : null}

      {c && c.from && c.to ? (
        <details className="mt-3 text-sm">
          <summary className="cursor-pointer font-semibold text-ink">Compare Razzle with the last upload</summary>
          <p className="mt-2 text-muted">
            Orders placed {fmtDate(c.from)} to {fmtDate(c.to)}, the days both cover. Only GBTN admins see this.
          </p>
          <div className="mt-2 overflow-x-auto">
            <table className="w-full max-w-xl text-left">
              <thead>
                <tr className="border-b border-line text-xs text-caption">
                  <th className="py-1.5 pr-4 font-semibold">Measure</th>
                  <th className="py-1.5 pr-4 text-right font-semibold">Upload</th>
                  <th className="py-1.5 text-right font-semibold">Razzle</th>
                </tr>
              </thead>
              <tbody className="tabular-nums text-ink">
                {(
                  [
                    ["Orders", count(c.upload.orders), count(c.razzle.orders)],
                    ["Lines", count(c.upload.lines), count(c.razzle.lines)],
                    ["Value", money(c.upload.value), money(c.razzle.value)],
                    ["Canceled orders", count(c.upload.canceled), count(c.razzle.canceled)],
                  ] as const
                ).map(([k, a, b]) => (
                  <tr key={k} className="border-b border-line">
                    <td className="py-1.5 pr-4">{k}</td>
                    <td className="py-1.5 pr-4 text-right">{a}</td>
                    <td className="py-1.5 text-right">{b}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <ul className="mt-2 list-disc space-y-0.5 pl-5 text-muted">
            <li>{count(c.same_total)} orders carry the same total in both.</li>
            <li>{count(c.other_total)} orders are in both with a different total.</li>
            <li>{count(c.only_razzle)} orders are only in Razzle.</li>
            <li>{count(c.only_upload)} orders are only in the upload.</li>
          </ul>
        </details>
      ) : null}
    </section>
  );
}
