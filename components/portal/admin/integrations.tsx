"use client";

import { useActionState, useState, useTransition } from "react";
import {
  makeRazzleKeyAction,
  setAnthropicKeyAction,
  setCrmAppAction,
  setJobberAppAction,
  testAnthropicKeyAction,
  testRazzleKeyAction,
  type IntegrationState,
  type RazzleKeyState,
} from "@/app/portal/admin/integrations-actions";
import { keep } from "@/components/portal/crm-connect-forms";

type KeyInfo = { configured: boolean; hint: string | null; updatedAt: string | null };

export function Integrations({
  anthropic,
  razzle,
  jobber,
  crm,
}: {
  anthropic: KeyInfo;
  razzle: KeyInfo;
  jobber: KeyInfo & { callback: string };
  crm: KeyInfo & { callback: string; webhook: string; scopes: readonly string[] };
}) {
  const [state, action, pending] = useActionState<IntegrationState, FormData>(setAnthropicKeyAction, {});
  const [test, setTest] = useState<IntegrationState | null>(null);
  const [testing, startTest] = useTransition();

  return (
    <section className="rounded-2xl border border-line bg-white p-6 ring-card">
      <div className="flex items-baseline justify-between">
        <h2 className="text-lg font-bold text-ink">Integrations</h2>
        <span className="text-xs text-caption">Platform-wide · GBTN account</span>
      </div>

      <div className="mt-5 rounded-xl border border-line p-4">
        <div className="flex items-center gap-2">
          <span className="text-sm font-semibold text-ink">Anthropic (AI CFO briefing)</span>
          {anthropic.configured ? (
            <span className="rounded bg-brand-50 px-1.5 py-0.5 text-2xs font-semibold uppercase tracking-wide text-brand-700">
              Connected · ····{anthropic.hint}
            </span>
          ) : (
            <span className="rounded bg-stone-100 px-1.5 py-0.5 text-2xs font-semibold uppercase tracking-wide text-stone-600">
              Not connected
            </span>
          )}
        </div>
        <p className="mt-1 text-sm text-muted">
          One key powers the AI summary on every client&apos;s CFO Briefing. The key is encrypted in the vault and
          never shown again — paste a new one to rotate it.
        </p>

        <form action={action} className="mt-3 flex flex-wrap items-center gap-2">
          <input aria-label="Anthropic API key"
            type="password"
            name="key"
            autoComplete="off"
            placeholder="sk-ant-…"
            className="field w-72"
          />
          <button
            type="submit"
            disabled={pending}
            className="btn btn-primary"
          >
            {pending ? "Saving…" : anthropic.configured ? "Replace key" : "Save key"}
          </button>
          <button
            type="button"
            disabled={testing || !anthropic.configured}
            onClick={() => startTest(async () => setTest(await testAnthropicKeyAction()))}
            className="btn btn-secondary"
          >
            {testing ? "Testing…" : "Test"}
          </button>
        </form>

        {state.error ? <p className="mt-2 text-sm text-loss">{state.error}</p> : null}
        {state.ok && state.message ? <p className="mt-2 text-sm text-brand-700">{state.message}</p> : null}
        {test?.error ? <p className="mt-2 text-sm text-loss">Test: {test.error}</p> : null}
        {test?.ok && test.message ? <p className="mt-2 text-sm text-brand-700">Test: {test.message}</p> : null}

        <p className="mt-3 text-xs text-caption">
          Get a key at console.anthropic.com → API Keys. The briefing costs a few cents per generation and only runs
          when you click Generate on a client&apos;s CFO Briefing tab.
        </p>
      </div>

      <RazzleCard info={razzle} />
      <JobberCard info={jobber} />
      <CrmCard info={crm} />
    </section>
  );
}

function RazzleCard({ info }: { info: KeyInfo }) {
  const [made, setMade] = useState<RazzleKeyState>({});
  const [test, setTest] = useState<IntegrationState>({});
  const [asking, setAsking] = useState(false);
  const [busy, start] = useTransition();

  const make = () =>
    start(async () => {
      setTest({});
      setMade(await makeRazzleKeyAction());
      setAsking(false);
    });

  return (
    <div className="mt-4 rounded-xl border border-line p-4">
      <div className="flex items-center gap-2">
        <span className="text-sm font-semibold text-ink">Razzle (Floor Daddy orders and levers)</span>
        {info.configured ? (
          <span className="rounded bg-brand-50 px-1.5 py-0.5 text-2xs font-semibold uppercase tracking-wide text-brand-700">
            Key saved · ····{info.hint}
          </span>
        ) : (
          <span className="rounded bg-paper-tint px-1.5 py-0.5 text-2xs font-semibold uppercase tracking-wide text-muted">
            No key yet
          </span>
        )}
      </div>
      <p className="mt-1 text-sm text-muted">
        One read only key lets this portal pull Floor Daddy&apos;s orders and scorecard from Razzle. Make it here, then
        paste it into Razzle under Integrations, GBTN client portal, and switch that card on.
      </p>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        {asking ? (
          <>
            <span className="text-sm text-ink">The feed stops until the new key is saved in Razzle.</span>
            <button
              type="button"
              disabled={busy}
              onClick={make}
              className="btn btn-primary"
            >
              {busy ? "Working…" : "Make a new key"}
            </button>
            <button type="button" onClick={() => setAsking(false)} className="btn btn-quiet">
              Cancel
            </button>
          </>
        ) : (
          <button
            type="button"
            disabled={busy}
            onClick={() => (info.configured ? setAsking(true) : make())}
            className="btn btn-primary"
          >
            {busy ? "Working…" : info.configured ? "Replace key" : "Make key"}
          </button>
        )}
        <button
          type="button"
          disabled={busy || !info.configured}
          onClick={() => start(async () => setTest(await testRazzleKeyAction()))}
          className="btn btn-secondary"
        >
          Test
        </button>
      </div>

      {made.key ? (
        <div className="mt-3 rounded-md bg-paper-tint px-3 py-2">
          <p className="text-xs font-semibold text-ink">Copy this now. It is not shown again.</p>
          <code className="mt-1 block select-all break-all text-xs text-ink">{made.key}</code>
        </div>
      ) : null}
      {made.error ? <p className="mt-2 text-sm text-loss">{made.error}</p> : null}
      {test.error ? <p className="mt-2 text-sm text-loss">Test: {test.error}</p> : null}
      {test.ok && test.message ? <p className="mt-2 text-sm text-brand-700">Test: {test.message}</p> : null}
    </div>
  );
}

function JobberCard({ info }: { info: KeyInfo & { callback: string } }) {
  const [state, action, pending] = useActionState<IntegrationState, FormData>(setJobberAppAction, {});

  return (
    <div className="mt-4 rounded-xl border border-line p-4">
      <div className="flex items-center gap-2">
        <span className="text-sm font-semibold text-ink">Jobber (field service clients)</span>
        <span className="rounded bg-paper-tint px-1.5 py-0.5 text-2xs font-semibold uppercase tracking-wide text-muted">
          {info.configured ? "App saved" : "No app yet"}
        </span>
      </div>
      <p className="mt-1 text-sm text-muted">
        One Jobber app serves every client. Make it at developer.getjobber.com with read access to quotes and jobs,
        plus clients and users if any client wants quote and job lists with names, and give it this callback address:
      </p>
      <code className="mt-2 block select-all break-all text-xs text-ink">{info.callback}</code>
      <form action={action} className="mt-3 flex flex-wrap items-center gap-2">
        <input aria-label="Jobber client ID" name="clientId" autoComplete="off" placeholder="Client ID" className="field w-60 max-w-full" />
        <input aria-label="Jobber client secret" type="password" name="clientSecret" autoComplete="off" placeholder="Client secret" className="field w-60 max-w-full" />
        <button type="submit" disabled={pending} className="btn btn-secondary">
          {pending ? "Saving…" : info.configured ? "Replace app" : "Save app"}
        </button>
      </form>
      {state.error ? <p className="mt-2 text-sm text-loss">{state.error}</p> : null}
      {state.ok && state.message ? <p className="mt-2 text-sm text-brand-700">{state.message}</p> : null}
    </div>
  );
}

function CrmCard({ info }: { info: KeyInfo & { callback: string; webhook: string; scopes: readonly string[] } }) {
  const [state, action, pending] = useActionState<IntegrationState, FormData>(setCrmAppAction, {});
  const saved = info.configured || Boolean(state.ok);

  return (
    <div className="mt-4 rounded-xl border border-line p-4">
      <div className="flex items-center gap-2">
        <span className="text-sm font-semibold text-ink">HighLevel (whitelabel Marketplace app)</span>
        <span className="rounded bg-paper-tint px-1.5 py-0.5 text-2xs font-semibold uppercase tracking-wide text-muted">
          {saved ? "App saved" : "No app yet"}
        </span>
      </div>
      <p className="mt-1 text-sm text-muted">
        One app serves everyone who installs it. Make it at marketplace.gohighlevel.com with Sub-account as the target
        user, then give it these:
      </p>
      <dl className="mt-3 space-y-2 text-sm">
        {[["Redirect address", info.callback], ["Webhook address", info.webhook], ["Scopes", info.scopes.join(" ")]].map(([k, v]) => (
          <div key={k}>
            <dt className="text-xs text-caption">{k}</dt>
            <dd><code className="block select-all break-all text-xs text-ink">{v}</code></dd>
          </div>
        ))}
      </dl>
      <form onSubmit={keep(action)} className="mt-3 flex flex-wrap items-center gap-2">
        <input aria-label="HighLevel app ID" name="appId" autoComplete="off" placeholder="App ID" className="field w-60 max-w-full" />
        <input aria-label="HighLevel client ID" name="clientId" autoComplete="off" placeholder="Client ID" className="field w-60 max-w-full" />
        <input aria-label="HighLevel client secret" type="password" name="clientSecret" autoComplete="off" placeholder="Client secret" className="field w-60 max-w-full" />
        <input aria-label="HighLevel install link" name="installUrl" autoComplete="off" placeholder="Whitelabel install link, from Advanced Settings, Auth" className="field w-full" />
        <button type="submit" disabled={pending} className="btn btn-secondary">
          {pending ? "Saving…" : saved ? "Replace app" : "Save app"}
        </button>
      </form>
      {state.error ? <p className="mt-2 text-sm text-loss">{state.error}</p> : null}
      {state.ok && state.message ? <p className="mt-2 text-sm text-brand-700">{state.message}</p> : null}
    </div>
  );
}
