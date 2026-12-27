"use client";

import { useActionState, useState, useTransition } from "react";
import {
  makeRazzleKeyAction,
  setAnthropicKeyAction,
  testAnthropicKeyAction,
  testRazzleKeyAction,
  type IntegrationState,
  type RazzleKeyState,
} from "@/app/portal/admin/integrations-actions";

type KeyInfo = { configured: boolean; hint: string | null; updatedAt: string | null };

export function Integrations({
  anthropic,
  razzle,
}: {
  anthropic: KeyInfo;
  razzle: KeyInfo;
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
            <span className="rounded bg-brand-50 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-brand-700">
              Connected · ····{anthropic.hint}
            </span>
          ) : (
            <span className="rounded bg-stone-100 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-stone-600">
              Not connected
            </span>
          )}
        </div>
        <p className="mt-1 text-sm text-muted">
          One key powers the AI summary on every client&apos;s CFO Briefing. The key is encrypted in the vault and
          never shown again — paste a new one to rotate it.
        </p>

        <form action={action} className="mt-3 flex flex-wrap items-center gap-2">
          <input
            type="password"
            name="key"
            autoComplete="off"
            placeholder="sk-ant-…"
            className="w-72 rounded-md border border-line px-3 py-2 text-sm text-ink placeholder:text-caption focus:border-ink focus:outline-none"
          />
          <button
            type="submit"
            disabled={pending}
            className="rounded-md bg-ink px-4 py-2 text-sm font-semibold text-cream transition-colors hover:bg-ink-soft disabled:opacity-60"
          >
            {pending ? "Saving…" : anthropic.configured ? "Replace key" : "Save key"}
          </button>
          <button
            type="button"
            disabled={testing || !anthropic.configured}
            onClick={() => startTest(async () => setTest(await testAnthropicKeyAction()))}
            className="rounded-md border border-line px-4 py-2 text-sm font-semibold text-ink transition-colors hover:bg-paper-soft disabled:opacity-50"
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
          <span className="rounded bg-brand-50 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-brand-700">
            Key saved · ····{info.hint}
          </span>
        ) : (
          <span className="rounded bg-paper-tint px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-muted">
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
              className="rounded-md bg-ink px-4 py-2 text-sm font-semibold text-cream hover:bg-ink-soft disabled:opacity-60"
            >
              {busy ? "Working…" : "Make a new key"}
            </button>
            <button type="button" onClick={() => setAsking(false)} className="text-sm text-muted hover:text-ink">
              Cancel
            </button>
          </>
        ) : (
          <button
            type="button"
            disabled={busy}
            onClick={() => (info.configured ? setAsking(true) : make())}
            className="rounded-md bg-ink px-4 py-2 text-sm font-semibold text-cream transition-colors hover:bg-ink-soft disabled:opacity-60"
          >
            {busy ? "Working…" : info.configured ? "Replace key" : "Make key"}
          </button>
        )}
        <button
          type="button"
          disabled={busy || !info.configured}
          onClick={() => start(async () => setTest(await testRazzleKeyAction()))}
          className="rounded-md border border-line px-4 py-2 text-sm font-semibold text-ink transition-colors hover:bg-paper-soft disabled:opacity-50"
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
