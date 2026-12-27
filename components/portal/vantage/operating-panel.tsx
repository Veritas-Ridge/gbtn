"use client";

import { useState, useTransition } from "react";
import {
  connectClockifyAction,
  disconnectOperatingAction,
  syncOperatingAction,
} from "@/app/portal/vantage/operating-actions";
import { useAsk } from "@/components/portal/ask";
import type { VantageActionState } from "@/app/portal/vantage/actions";

export type OperatingView = {
  provider: "clockify" | "jobber";
  accountName: string | null;
  /** Already written out in Phoenix time by the server. */
  readAt: string | null;
  lastError: string | null;
};

const NAMES = { clockify: "Clockify", jobber: "Jobber" } as const;

/** The system a client runs its work in, for the CFO Briefing. */
export function OperatingPanel({ clientId, clientName, connections }: { clientId: string; clientName: string; connections: OperatingView[] }) {
  const ask = useAsk();
  const [pending, start] = useTransition();
  const [result, setResult] = useState<VantageActionState>({});
  const [key, setKey] = useState("");
  const [workspace, setWorkspace] = useState("");
  const run = (fn: () => Promise<VantageActionState>) =>
    start(async () => {
      setResult({});
      try {
        const r = await fn();
        setResult(r);
        if (r.ok) setKey("");
      } catch {
        setResult({ error: "That didn't reach the server. Check your connection and retry." });
      }
    });
  const has = (p: OperatingView["provider"]) => connections.some((c) => c.provider === p);

  return (
    <section aria-label="Operating system" className="rounded-2xl border border-line bg-white p-5 ring-soft">
      <p className="text-sm font-semibold text-ink">Where the work happens</p>
      <p className="mt-1 max-w-2xl text-sm text-muted">
        Connect the system {clientName} runs its work in and the CFO Briefing reads it beside the books. Access is read
        only, it refreshes every night, and only monthly totals are kept: no customer, project or staff names.
      </p>

      {connections.map((c) => (
        <div key={c.provider} className="mt-4 flex flex-col gap-3 border-t border-line pt-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="text-sm">
            <p className="font-semibold text-ink">
              {NAMES[c.provider]}
              {c.accountName ? <span className="font-normal text-muted">, {c.accountName}</span> : null}
            </p>
            <p className="mt-0.5 text-xs text-caption">{c.readAt ? `Last read ${c.readAt}.` : "Not read yet."}</p>
            {c.lastError ? <p className="mt-1 text-sm text-watch">Last refresh failed: {c.lastError}</p> : null}
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn btn-secondary" disabled={pending} onClick={() => run(() => syncOperatingAction(clientId, c.provider))}>
              {pending ? "Working…" : "Refresh now"}
            </button>
            {c.provider === "jobber" && c.lastError ? (
              <a href={`/api/operating/jobber/connect?client=${encodeURIComponent(clientId)}`} className="btn btn-secondary">
                Reconnect
              </a>
            ) : null}
            <button
              type="button"
              className="btn btn-danger"
              disabled={pending}
              onClick={async () => {
                if (await ask.confirm({ title: `Disconnect ${NAMES[c.provider]}?`, body: "Its saved sign-in and totals are deleted, and the briefing stops showing it.", action: "Disconnect", danger: true })) run(() => disconnectOperatingAction(clientId, c.provider));
              }}
            >
              Disconnect
            </button>
          </div>
        </div>
      ))}

      {!has("jobber") ? (
        <div className="mt-4 flex flex-col gap-3 border-t border-line pt-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="text-sm">
            <p className="font-semibold text-ink">Jobber</p>
            <p className="mt-0.5 text-muted">Quotes and jobs. Sign in as a Jobber admin of this company.</p>
          </div>
          <a href={`/api/operating/jobber/connect?client=${encodeURIComponent(clientId)}`} className="btn btn-secondary">
            Connect Jobber
          </a>
        </div>
      ) : null}

      {!has("clockify") ? (
        <form
          className="mt-4 border-t border-line pt-4 text-sm"
          onSubmit={(e) => {
            e.preventDefault();
            run(() => connectClockifyAction(clientId, key, workspace));
          }}
        >
          <p className="font-semibold text-ink">Clockify</p>
          <p className="mt-0.5 text-muted">
            Hours, billable and not. Use a workspace owner&apos;s or admin&apos;s key, from Clockify under Preferences,
            Advanced. It&apos;s stored encrypted and never shown again.
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <input
              aria-label="Clockify API key"
              type="password"
              autoComplete="off"
              value={key}
              onChange={(e) => setKey(e.target.value)}
              placeholder="API key"
              className="field w-72 max-w-full"
            />
            <input
              aria-label="Clockify workspace ID, only if the key opens more than one"
              value={workspace}
              onChange={(e) => setWorkspace(e.target.value)}
              placeholder="Workspace ID (optional)"
              className="field w-60 max-w-full"
            />
            <button type="submit" className="btn btn-secondary" disabled={pending || !key.trim()}>
              {pending ? "Working…" : "Connect Clockify"}
            </button>
          </div>
        </form>
      ) : null}

      {result.error ? <p className="mt-3 text-sm text-loss">{result.error}</p> : null}
      {result.message ? <p className="mt-3 text-sm text-profit">{result.message}</p> : null}
    </section>
  );
}
