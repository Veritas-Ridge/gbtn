"use client";

import { useState, useTransition } from "react";
import {
  connectClockifyAction,
  connectGhlAction,
  connectHousecallAction,
  disconnectOperatingAction,
  setListsAction,
  syncOperatingAction,
} from "@/app/portal/vantage/operating-actions";
import { useAsk } from "@/components/portal/ask";
import { useIsAdmin } from "@/components/portal/staff-context";
import type { VantageActionState } from "@/app/portal/vantage/actions";

const NAMES = { clockify: "Clockify", jobber: "Jobber", housecallpro: "Housecall Pro", gohighlevel: "CRM" } as const;

export type OperatingView = {
  provider: keyof typeof NAMES;
  accountName: string | null;
  /** Already written out in Phoenix time by the server. */
  readAt: string | null;
  lastError: string | null;
  via: "key" | "app";
  /** Uninstalled on the other side: nothing is read until it is connected again. */
  disconnected: boolean;
};

type ListsProvider = "jobber" | "gohighlevel";
type ListsSwitchState = { on: boolean; lastError: string | null };

/** The system a client runs its work in, for the CFO Briefing. */
/** `crmApp` is true once GBTN's Marketplace app is saved, so a HighLevel account can be connected by signing in. */
/** `lists` is the switches for the lists that hold names: null when they can't be offered. */
export function OperatingPanel({ clientId, clientName, connections, crmApp, lists }: { clientId: string; clientName: string; connections: OperatingView[]; crmApp: boolean; lists: Record<ListsProvider, ListsSwitchState> | null }) {
  const ask = useAsk();
  const isAdmin = useIsAdmin();
  const [pending, start] = useTransition();
  const [result, setResult] = useState<VantageActionState>({});
  const [key, setKey] = useState("");
  const [workspace, setWorkspace] = useState("");
  const [hcp, setHcp] = useState("");
  const [ghl, setGhl] = useState("");
  const [location, setLocation] = useState("");
  const run = (fn: () => Promise<VantageActionState>) =>
    start(async () => {
      setResult({});
      try {
        const r = await fn();
        setResult(r);
        if (r.ok) {
          setKey("");
          setHcp("");
          setGhl("");
        }
      } catch {
        setResult({ error: "That didn't reach the server. Check your connection and retry." });
      }
    });
  const has = (p: OperatingView["provider"]) => connections.some((c) => c.provider === p && !c.disconnected);
  const crmHref = `/api/operating/crm/connect?client=${encodeURIComponent(clientId)}`;

  return (
    <section aria-label="Operating system" className="rounded-2xl border border-line bg-white p-5 ring-soft">
      <p className="text-sm font-semibold text-ink">Where the work happens</p>
      <p className="mt-1 max-w-2xl text-sm text-muted">
        Connect the systems {clientName} runs its work in and the CFO Briefing reads them beside the books. Access is read
        only and it refreshes every night. Only monthly totals are kept, with no customer, project or staff names
        {lists ? ", unless an admin turns on the lists under Jobber or the CRM" : ""}.
      </p>

      {connections.map((c) => (
        <div key={c.provider} className="mt-4 flex flex-col gap-3 border-t border-line pt-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="text-sm">
            <p className="font-semibold text-ink">
              {NAMES[c.provider]}
              {c.accountName ? <span className="font-normal text-muted">, {c.accountName}</span> : null}
            </p>
            <p className="mt-0.5 text-xs text-caption">{c.disconnected ? "Uninstalled from your CRM. Its sign-in and totals are deleted here." : c.readAt ? `Last read ${c.readAt}.` : "Not read yet."}</p>
            {c.lastError ? <p className="mt-1 text-sm text-watch">Last refresh failed: {c.lastError}</p> : null}
            {lists && !c.disconnected && (c.provider === "jobber" || c.provider === "gohighlevel") ? (
              <ListsSwitch clientId={clientId} clientName={clientName} provider={c.provider} state={lists[c.provider]} pending={pending} run={run} />
            ) : null}
          </div>
          <div className="flex flex-wrap gap-2">
            {c.provider === "gohighlevel" && !c.disconnected ? (
              <a href={`/portal/pipeline?client=${encodeURIComponent(clientId)}`} className="btn btn-secondary">
                See pipeline
              </a>
            ) : null}
            {c.disconnected ? null : (
              <button type="button" className="btn btn-secondary" disabled={pending} onClick={() => run(() => syncOperatingAction(clientId, c.provider))}>
                {pending ? "Working…" : "Refresh now"}
              </button>
            )}
            {c.via === "app" && crmApp && c.lastError ? (
              <a href={crmHref} className="btn btn-secondary">
                Reconnect
              </a>
            ) : null}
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
                if (await ask.confirm({ title: `${c.disconnected ? "Remove" : "Disconnect"} ${NAMES[c.provider]}?`, body: `Its saved sign-in, totals and any lists are deleted, and the briefing stops showing it.${c.via === "app" && !c.disconnected ? " The app is also uninstalled from your CRM." : ""}`, action: c.disconnected ? "Remove" : "Disconnect", danger: true })) run(() => disconnectOperatingAction(clientId, c.provider));
              }}
            >
              {c.disconnected ? "Remove" : "Disconnect"}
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

      {!has("housecallpro") ? (
        <form
          className="mt-4 border-t border-line pt-4 text-sm"
          onSubmit={(e) => {
            e.preventDefault();
            run(() => connectHousecallAction(clientId, hcp));
          }}
        >
          <p className="font-semibold text-ink">Housecall Pro</p>
          <p className="mt-0.5 text-muted">
            Estimates and jobs. A Housecall Pro admin makes the key in its App Store, under API Key Management. Your
            plan has to include API access. It&apos;s stored encrypted and never shown again.
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <input aria-label="Housecall Pro API key" type="password" autoComplete="off" value={hcp} onChange={(e) => setHcp(e.target.value)} placeholder="API key" className="field w-72 max-w-full" />
            <button type="submit" className="btn btn-secondary" disabled={pending || !hcp.trim()}>
              {pending ? "Working…" : "Connect Housecall Pro"}
            </button>
          </div>
        </form>
      ) : null}

      {!has("gohighlevel") && crmApp ? (
        <div className="mt-4 flex flex-col gap-3 border-t border-line pt-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="text-sm">
            <p className="font-semibold text-ink">Your CRM</p>
            <p className="mt-0.5 text-muted">Opportunities in, won and lost, for CRMs that run on LeadConnector. Sign in and choose one account.</p>
          </div>
          <a href={crmHref} className="btn btn-secondary">
            Connect your CRM
          </a>
        </div>
      ) : null}

      {/* Once the app is saved only GBTN sees this: a whitelabel app can't show the real name to anyone else. */}
      {!has("gohighlevel") && (!crmApp || isAdmin) ? (
        <form
          className="mt-4 border-t border-line pt-4 text-sm"
          onSubmit={(e) => {
            e.preventDefault();
            run(() => connectGhlAction(clientId, ghl, location));
          }}
        >
          <p className="font-semibold text-ink">{crmApp ? "GoHighLevel, with a token instead (GBTN only)" : "GoHighLevel"}</p>
          <p className="mt-0.5 text-muted">
            {crmApp ? "Only if signing in above doesn't work. " : "Opportunities in, won and lost. "}In your own location, open Settings, Private Integrations, and make one that
            can only view opportunities and locations. Paste its token and your location ID.
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <input aria-label="GoHighLevel private integration token" type="password" autoComplete="off" value={ghl} onChange={(e) => setGhl(e.target.value)} placeholder="Private integration token" className="field w-72 max-w-full" />
            <input aria-label="GoHighLevel location ID" value={location} onChange={(e) => setLocation(e.target.value)} placeholder="Location ID" className="field w-60 max-w-full" />
            <button type="submit" className="btn btn-secondary" disabled={pending || !ghl.trim() || !location.trim()}>
              {pending ? "Working…" : "Connect GoHighLevel"}
            </button>
          </div>
        </form>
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

const LISTS = {
  jobber: {
    name: "Quote and job lists",
    href: "/portal/jobs",
    what: "Which quotes to chase, which jobs to schedule and bill, and who is closing. Keeps customer and salesperson names, quote and job titles, and amounts.",
    keeps: (client: string) => `GBTN will keep ${client}'s customer and salesperson names from Jobber, with quote and job titles and amounts. No phone numbers, emails or addresses.`,
    off: "The saved lists are deleted, and so is anything the lead lists took from Jobber. Monthly totals stay.",
  },
  gohighlevel: {
    name: "Lead lists",
    href: "/portal/leads",
    what: "Where leads come from, where they stall, and which became Jobber quotes. Keeps the names of recent leads with no quote and of won customers, with sources, stages, dates and amounts.",
    keeps: (client: string) => `GBTN will keep names of ${client}'s leads from the CRM, with their source, stage and dates. Emails and phone numbers are compared with Jobber to match people, and never saved.`,
    off: "The saved lists are deleted. Monthly totals stay.",
  },
} as const;

function ListsSwitch({ clientId, clientName, provider, state, pending, run }: { clientId: string; clientName: string; provider: ListsProvider; state: ListsSwitchState; pending: boolean; run: (fn: () => Promise<VantageActionState>) => void }) {
  const ask = useAsk();
  const text = LISTS[provider];
  return (
    <div className="mt-3 max-w-xl">
      <p className="font-semibold text-ink">{text.name}: {state.on ? "on" : "off"}</p>
      <p className="mt-0.5 text-muted">{text.what} Only GBTN and people here who can see financials can open them.</p>
      {state.lastError ? <p className="mt-1 text-watch">Last list read failed: {state.lastError}</p> : null}
      <div className="mt-2 flex flex-wrap gap-2">
        {state.on ? <a href={`${text.href}?client=${encodeURIComponent(clientId)}`} className="btn btn-secondary">See lists</a> : null}
        <button
          type="button"
          className="btn btn-secondary"
          disabled={pending}
          onClick={async () => {
            const on = !state.on;
            const yes = await ask.confirm(
              on
                ? { title: `Turn on ${text.name.toLowerCase()}?`, body: `${text.keeps(clientName)} Turn this on only if ${clientName} has agreed. Turning it off deletes the lists.`, action: "Turn on" }
                : { title: `Turn off ${text.name.toLowerCase()}?`, body: text.off, action: "Turn off", danger: true }
            );
            if (yes) run(() => setListsAction(clientId, provider, on));
          }}
        >
          {pending ? "Working…" : state.on ? "Turn off" : "Turn on"}
        </button>
      </div>
    </div>
  );
}
