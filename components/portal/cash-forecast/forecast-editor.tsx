"use client";

import { useMemo, useState, useTransition } from "react";
import {
  publishForecastAction,
  refreshCashAction,
  savePlanAction,
  startPlanAction,
  unpublishForecastAction,
  type ForecastActionState,
} from "@/app/portal/cash-forecast/actions";
import {
  accountCounts,
  buildForecast,
  CADENCE_LABEL,
  CADENCES,
  plural,
  type Cadence,
  type CashPull,
  type Direction,
  type ForecastSettings,
  type OpenDoc,
  type PlanItem,
} from "@/lib/cash-forecast/model";
import { dollars, ForecastView, shortDay } from "./forecast-view";

const primary =
  "font-label inline-flex items-center justify-center rounded-md bg-gradient-brand px-5 py-2.5 text-xs font-semibold uppercase tracking-[0.14em] text-cream ring-soft transition-all hover:brightness-110 disabled:opacity-60";
const quiet =
  "rounded-md border border-line bg-white px-4 py-2 text-xs font-semibold text-ink transition-colors hover:bg-paper-soft disabled:opacity-60";
const field =
  "rounded-md border border-line bg-white px-2.5 py-1.5 text-sm text-ink focus:border-navy-2 focus:outline-none focus:ring-2 focus:ring-brand-100";
const card = "rounded-2xl border border-line bg-white p-5 ring-soft";

/**
 * GBTN's side of the cash forecast: refresh, edit the plan, date the big
 * invoices, publish. The forecast above the plan recalculates as you type;
 * nothing is stored until Save and nothing reaches the client until Publish.
 */
export function ForecastEditor({
  clientId,
  clientName,
  pull,
  pulledAt,
  items: savedItems,
  settings: savedSettings,
  published,
}: {
  clientId: string;
  clientName: string;
  pull: CashPull | null;
  pulledAt: string | null;
  items: PlanItem[];
  settings: ForecastSettings;
  published: { at: string; asOf: string; note: string | null } | null;
}) {
  const [items, setItems] = useState(savedItems);
  const [settings, setSettings] = useState(savedSettings);
  const [note, setNote] = useState(published?.note ?? "");
  const [busy, start] = useTransition();
  const [result, setResult] = useState<ForecastActionState>({});

  // Take the server's version whenever it changes (after a save or a new plan).
  const saved = JSON.stringify([savedItems, savedSettings]);
  const [seen, setSeen] = useState(saved);
  if (saved !== seen) {
    setSeen(saved);
    setItems(savedItems);
    setSettings(savedSettings);
  }
  const dirty = JSON.stringify([items, settings]) !== saved;
  const forecast = useMemo(() => (pull ? buildForecast(pull, settings, items) : null), [pull, settings, items]);

  const act = (work: () => Promise<ForecastActionState>) => start(async () => setResult(await work()));
  const patch = (id: string, p: Partial<PlanItem>) => setItems((xs) => xs.map((x) => (x.id === id ? { ...x, ...p } : x)));
  const set = (p: Partial<ForecastSettings>) => setSettings((s) => ({ ...s, ...p }));
  const setDate = (key: string, value: string) =>
    setSettings((s) => {
      const dates = { ...s.dates };
      if (value) dates[key] = value;
      else delete dates[key];
      return { ...s, dates };
    });
  const add = (direction: Direction) =>
    setItems((xs) => [...xs, { id: crypto.randomUUID(), direction, label: "", amount: 0, cadence: "monthly", date: pull?.asOf ?? null, coveredWeeks: 0 }]);

  const when = (iso: string) => new Date(iso).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short", timeZone: "America/Phoenix" });

  return (
    <div className="space-y-6">
      <div className={card}>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <p className="text-sm font-semibold text-ink">QuickBooks</p>
            <p className="mt-1 max-w-2xl text-sm text-muted">
              {pull && pulledAt
                ? `Last read ${when(pulledAt)}: ${plural(pull.invoices.length, "open invoice")} and ${plural(pull.bills.length, "open bill")}. It refreshes every night.`
                : "Read bank balances and every open invoice and bill. Nothing in QuickBooks changes."}
            </p>
          </div>
          <button type="button" className={pull ? quiet : primary} disabled={busy} onClick={() => act(() => refreshCashAction(clientId))}>
            {busy ? "Working…" : pull ? "Refresh" : "Read QuickBooks"}
          </button>
        </div>
        <Result result={result} />
      </div>

      {pull && forecast ? (
        <>
          {items.length === 0 ? (
            <div className={card}>
              <p className="text-sm font-semibold text-ink">Add the plan</p>
              <p className="mt-1 max-w-2xl text-sm text-muted">
                The numbers below only hold invoices and bills already in QuickBooks. Start from this client&apos;s last three months, then fix the dates and amounts you know.
              </p>
              <button type="button" className={`${primary} mt-4`} disabled={busy} onClick={() => act(() => startPlanAction(clientId))}>
                Start from their history
              </button>
            </div>
          ) : null}

          <ForecastView forecast={forecast} showNotes />

          <div className={card}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-sm font-semibold text-ink">The plan</p>
                <p className="mt-1 max-w-3xl text-sm text-muted">
                  Money that isn&apos;t an invoice or bill yet. &quot;Already covered&quot; is how many weeks today&apos;s open invoices or bills cover, so it isn&apos;t counted twice.
                </p>
              </div>
              {items.length ? (
                <button
                  type="button"
                  className={quiet}
                  disabled={busy}
                  onClick={() => {
                    if (confirm("Replace every plan line with a new start from their history?")) act(() => startPlanAction(clientId));
                  }}
                >
                  Start over from history
                </button>
              ) : null}
            </div>
            <PlanTable title="Money in" rows={items.filter((i) => i.direction === "in")} patch={patch} remove={(id) => setItems((xs) => xs.filter((x) => x.id !== id))} add={() => add("in")} />
            <PlanTable title="Money out" rows={items.filter((i) => i.direction === "out")} patch={patch} remove={(id) => setItems((xs) => xs.filter((x) => x.id !== id))} add={() => add("out")} />

            <div className="mt-6 grid gap-4 border-t border-line pt-5 sm:grid-cols-2 lg:grid-cols-4">
              <label className="text-sm font-medium text-ink">
                Lowest balance they&apos;re OK with
                <input
                  type="number"
                  min={0}
                  className={`${field} mt-1.5 w-full`}
                  value={settings.minCash ?? ""}
                  onChange={(e) => set({ minCash: e.target.value === "" ? null : Number(e.target.value) })}
                />
              </label>
              <label className="text-sm font-medium text-ink">
                Days customers pay late
                <input type="number" min={0} max={90} className={`${field} mt-1.5 w-full`} value={settings.lateDays || ""} placeholder="0" onChange={(e) => set({ lateDays: Number(e.target.value) || 0 })} />
              </label>
              <fieldset className="sm:col-span-2">
                <legend className="text-sm font-medium text-ink">Accounts that count as cash</legend>
                <ul className="mt-1.5 space-y-1">
                  {pull.accounts.map((a) => (
                    <li key={a.id}>
                      <label className="flex items-center gap-2 text-sm text-muted">
                        <input
                          type="checkbox"
                          className="accent-brand-700"
                          checked={accountCounts(a, settings)}
                          onChange={(e) => set({ accounts: { ...settings.accounts, [a.id]: e.target.checked } })}
                        />
                        <span>
                          {a.name}, {dollars(a.balance)}
                        </span>
                      </label>
                    </li>
                  ))}
                  {pull.accounts.length === 0 ? <li className="text-sm text-muted">QuickBooks has no bank accounts for this client.</li> : null}
                </ul>
              </fieldset>
            </div>

            <div className="mt-5 flex flex-wrap items-center gap-3">
              <button type="button" className={quiet} disabled={busy || !dirty} onClick={() => act(() => savePlanAction({ clientId, items, settings }))}>
                {busy ? "Saving…" : "Save changes"}
              </button>
              {dirty ? <span className="text-sm text-watch">You have unsaved changes.</span> : null}
            </div>
          </div>

          <Docs title="Open invoices" kind="invoice" docs={pull.invoices} settings={settings} setDate={setDate} />
          <Docs title="Open bills" kind="bill" docs={pull.bills} settings={settings} setDate={setDate} />

          <div className={card}>
            <p className="text-sm font-semibold text-ink">Share with {clientName}</p>
            <p className="mt-1 text-sm text-muted">
              {published
                ? `They see the forecast as of ${shortDay(published.asOf)}, published ${when(published.at)}. Publishing again replaces it.`
                : "Nothing is shared yet. They'll see the numbers, chart and table above, plus your note. The checks list stays with you."}
            </p>
            <label className="mt-4 block text-sm font-medium text-ink" htmlFor="forecast-note">
              What changed and what to do about it <span className="font-normal text-caption">(optional)</span>
            </label>
            <textarea id="forecast-note" rows={3} value={note} onChange={(e) => setNote(e.target.value)} className={`${field} mt-1.5 w-full`} />
            <div className="mt-4 flex flex-wrap items-center gap-2">
              <button type="button" className={primary} disabled={busy || dirty || items.length === 0} onClick={() => act(() => publishForecastAction({ clientId, note }))}>
                Publish to client
              </button>
              {published ? (
                <button
                  type="button"
                  className={quiet}
                  disabled={busy}
                  onClick={() => {
                    if (confirm("Take the forecast down from the client's portal?")) act(() => unpublishForecastAction(clientId));
                  }}
                >
                  Take down
                </button>
              ) : null}
              {dirty ? <span className="text-sm text-watch">Save your changes first.</span> : null}
            </div>
            <Result result={result} />
          </div>
        </>
      ) : null}
    </div>
  );
}

function Result({ result }: { result: ForecastActionState }) {
  return (
    <div aria-live="polite">
      {result.error ? <p className="mt-3 text-sm text-loss">{result.error}</p> : null}
      {result.message ? <p className="mt-3 text-sm text-profit">{result.message}</p> : null}
    </div>
  );
}

function PlanTable({
  title,
  rows,
  patch,
  remove,
  add,
}: {
  title: string;
  rows: PlanItem[];
  patch: (id: string, p: Partial<PlanItem>) => void;
  remove: (id: string) => void;
  add: () => void;
}) {
  return (
    <div className="mt-5">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[52rem] text-sm">
          <caption className="pb-1 text-left text-sm font-semibold text-ink">{title}</caption>
          {rows.length ? (
            <thead className="text-xs text-caption">
              <tr>
                {["Name", "Amount each time", "How often", "Next or first date", "Already covered (weeks)", ""].map((h) => (
                  <th key={h} scope="col" className="py-1.5 pr-3 text-left font-semibold">
                    {h || <span className="sr-only">Remove</span>}
                  </th>
                ))}
              </tr>
            </thead>
          ) : null}
          <tbody>
            {rows.map((r) => {
              const name = r.label || "New line";
              return (
                <tr key={r.id}>
                  <td className="py-1 pr-3">
                    <input aria-label="Name" className={`${field} w-full`} value={r.label} maxLength={80} onChange={(e) => patch(r.id, { label: e.target.value })} />
                  </td>
                  <td className="py-1 pr-3">
                    <input
                      aria-label={`${name}: amount`}
                      type="number"
                      min={0}
                      step="any"
                      className={`${field} w-32 text-right tabular-nums`}
                      value={r.amount || ""}
                      onChange={(e) => patch(r.id, { amount: Math.max(0, Number(e.target.value) || 0) })}
                    />
                  </td>
                  <td className="py-1 pr-3">
                    <select aria-label={`${name}: how often`} className={field} value={r.cadence} onChange={(e) => patch(r.id, { cadence: e.target.value as Cadence })}>
                      {CADENCES.map((c) => (
                        <option key={c} value={c}>
                          {CADENCE_LABEL[c]}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="py-1 pr-3">
                    {r.cadence === "spread" ? (
                      <span className="text-muted">Every day</span>
                    ) : (
                      <input aria-label={`${name}: date`} type="date" className={field} value={r.date ?? ""} onChange={(e) => patch(r.id, { date: e.target.value || null })} />
                    )}
                  </td>
                  <td className="py-1 pr-3">
                    <input
                      aria-label={`${name}: weeks already covered`}
                      type="number"
                      min={0}
                      max={13}
                      step={0.5}
                      className={`${field} w-20 text-right tabular-nums`}
                      value={r.coveredWeeks || ""}
                      placeholder="0"
                      onChange={(e) => patch(r.id, { coveredWeeks: Math.min(13, Math.max(0, Number(e.target.value) || 0)) })}
                    />
                  </td>
                  <td className="py-1 text-right">
                    <button type="button" className="text-xs font-semibold text-muted hover:text-loss" aria-label={`Remove ${name}`} onClick={() => remove(r.id)}>
                      Remove
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <button type="button" className="mt-2 text-sm font-medium text-brand-700 underline-offset-4 hover:underline" onClick={add}>
        Add a line
      </button>
    </div>
  );
}

const PREVIEW = 10;

function Docs({
  title,
  kind,
  docs,
  settings,
  setDate,
}: {
  title: string;
  kind: "invoice" | "bill";
  docs: OpenDoc[];
  settings: ForecastSettings;
  setDate: (key: string, value: string) => void;
}) {
  const [all, setAll] = useState(false);
  if (docs.length === 0) return null;
  const shown = all ? docs : docs.slice(0, PREVIEW);
  return (
    <div className={card}>
      <p className="text-sm font-semibold text-ink">{title}</p>
      <p className="mt-1 text-sm text-muted">Largest first. Set a date when you know better than the due date, or leave one out. Save with the plan above.</p>
      <div className="mt-3 overflow-x-auto">
        <table className="w-full min-w-[44rem] text-sm">
          <thead className="text-xs text-caption">
            <tr>
              <th scope="col" className="py-1.5 pr-3 text-left font-semibold">{kind === "invoice" ? "Customer" : "Vendor"}</th>
              <th scope="col" className="py-1.5 pr-3 text-left font-semibold">Number</th>
              <th scope="col" className="py-1.5 pr-3 text-left font-semibold">Due</th>
              <th scope="col" className="py-1.5 pr-3 text-right font-semibold">Still open</th>
              <th scope="col" className="py-1.5 pr-3 text-left font-semibold">Expected</th>
              <th scope="col" className="py-1.5 text-left font-semibold">Leave out</th>
            </tr>
          </thead>
          <tbody className="text-muted">
            {shown.map((d) => {
              const key = `${kind}:${d.id}`;
              const v = settings.dates[key] ?? "";
              const name = `${d.party} ${d.number ?? ""}`.trim();
              return (
                <tr key={d.id} className="border-t border-line">
                  <td className="py-1.5 pr-3 text-ink">{d.party}</td>
                  <td className="py-1.5 pr-3">{d.number ?? ""}</td>
                  <td className="py-1.5 pr-3">{`${shortDay(d.due)}, ${d.due.slice(0, 4)}`}</td>
                  <td className="py-1.5 pr-3 text-right tabular-nums">{dollars(d.balance)}</td>
                  <td className="py-1.5 pr-3">
                    <input aria-label={`${name}: expected date`} type="date" className={field} disabled={v === "skip"} value={v === "skip" ? "" : v} onChange={(e) => setDate(key, e.target.value)} />
                  </td>
                  <td className="py-1.5">
                    <input aria-label={`Leave out ${name}`} type="checkbox" className="accent-brand-700" checked={v === "skip"} onChange={(e) => setDate(key, e.target.checked ? "skip" : "")} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {docs.length > PREVIEW ? (
        <button type="button" className="mt-2 text-sm font-medium text-brand-700 underline-offset-4 hover:underline" onClick={() => setAll((v) => !v)}>
          {all ? "Show fewer" : `Show all ${docs.length}`}
        </button>
      ) : null}
    </div>
  );
}
