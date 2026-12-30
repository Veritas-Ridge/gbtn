"use client";

import Link from "next/link";
import { useState, useTransition, type ReactNode } from "react";
import { saveGutCheckAction, unpublishGutCheckAction, type GutCheckActionState } from "@/app/portal/gut-check/actions";
import { useAsk } from "@/components/portal/ask";
import { buildReport, parseInputs, periodLabel, TOLD_FIELDS, YM, type GutCheckInputs, type Told } from "@/lib/gut-check-report/model";
import { GutCheckReportView } from "./report";

const NUMBERS = [
  { key: "leads", label: "Leads", hint: "Everyone who called, wrote or filled in a form" },
  { key: "booked", label: "Booked", hint: "Leads that got an appointment" },
  { key: "jobs", label: "Jobs sold", hint: "Booked leads that bought" },
  { key: "marketing", label: "Marketing spend ($)", hint: "Ads, agencies and lead fees, not sales pay" },
  { key: "sales", label: "Sales ($)", hint: "From those jobs" },
  { key: "directCost", label: "Cost of doing the work ($)", hint: "Labor, materials and subcontractors" },
] as const;
type NumberKey = (typeof NUMBERS)[number]["key"];

export type EditorStart = { to: string; numbers: Partial<Record<NumberKey, number>>; told: Partial<Told>; start: string };
type Form = { to: string; numbers: Record<NumberKey, string>; told: Record<keyof Told, string>; start: string };

const text = (v: number | null | undefined) => (v == null ? "" : String(v));
/** "$1,234" and "62%" are fine. Empty is null; anything else that isn't a number is NaN, which the check refuses. */
const number = (s: string) => {
  const t = s.replace(/[$,%\s]/g, "");
  return t === "" ? null : Number(t);
};

function toForm(s: EditorStart): Form {
  return {
    to: s.to,
    numbers: Object.fromEntries(NUMBERS.map((f) => [f.key, text(s.numbers[f.key])])) as Form["numbers"],
    told: Object.fromEntries(TOLD_FIELDS.map((f) => [f.key, text(s.told[f.key])])) as Form["told"],
    start: s.start,
  };
}
const toRaw = (f: Form) => ({
  to: f.to,
  ...Object.fromEntries(NUMBERS.map((n) => [n.key, number(f.numbers[n.key])])),
  told: Object.fromEntries(TOLD_FIELDS.map((t) => [t.key, number(f.told[t.key])])),
  start: f.start,
});

function Field({ id, label, hint, children }: { id: string; label: string; hint?: string; children: ReactNode }) {
  return (
    <div>
      <label htmlFor={id} className="field-label">{label}</label>
      {children}
      {hint ? <p id={`${id}-hint`} className="mt-1 text-xs text-caption">{hint}</p> : null}
    </div>
  );
}

/**
 * GBTN's side of the Gut Check: type or check the numbers, see the report change
 * as you type, then publish. The server checks everything again.
 */
export function GutCheckEditor({
  clientId,
  clientName,
  initial,
  notes,
  hasDraft,
  published,
}: {
  clientId: string;
  clientName: string;
  initial: EditorStart;
  /** Where the starting numbers came from. Only for a report nobody has saved yet. */
  notes: string[];
  hasDraft: boolean;
  published: { at: string; inputs: GutCheckInputs } | null;
}) {
  const ask = useAsk();
  const [form, setForm] = useState<Form>(() => toForm(initial));
  const [saved, setSaved] = useState(hasDraft);
  const [open, setOpen] = useState(!published);
  const [pending, start] = useTransition();
  const [result, setResult] = useState<GutCheckActionState>({});

  const parsed = parseInputs(toRaw(form));
  const same = parsed.ok && published ? JSON.stringify(parsed.inputs) === JSON.stringify(parseSame(published.inputs)) : false;
  const edit = (next: Form) => {
    setForm(next);
    setResult({});
  };
  const send = (publish: boolean) =>
    start(async () => {
      if (!parsed.ok) return;
      const r = await saveGutCheckAction(clientId, parsed.inputs, publish);
      setResult(r);
      if (r.ok) {
        setSaved(true);
        if (publish) setOpen(false);
      }
    });

  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-line bg-white p-5 ring-soft">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-sm font-semibold text-ink">
              {published ? (same ? `Published ${published.at}` : `Published ${published.at}. Your draft below is different.`) : "Not published. The client can't see this yet."}
            </p>
            <p className="mt-0.5 text-sm text-muted">Only GBTN sees this box.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn btn-secondary" aria-expanded={open} onClick={() => setOpen((v) => !v)}>{open ? "Hide numbers" : "Edit numbers"}</button>
            {saved ? <Link className="btn btn-secondary" href={`/portal/gut-check/print?client=${clientId}&draft=1`}>Print saved draft</Link> : null}
          </div>
        </div>

        {open ? (
          <div className="mt-5 space-y-6 border-t border-line pt-5">
            {notes.length ? (
              <div className="rounded-xl bg-steel-tint px-4 py-3 text-sm text-ink">
                <p className="font-semibold">A head start from their connections. Check each one before you publish.</p>
                <ul className="mt-1 list-disc space-y-0.5 pl-5">{notes.map((n) => <li key={n}>{n}</li>)}</ul>
              </div>
            ) : null}

            <fieldset>
              <legend className="text-sm font-semibold text-ink">Twelve months of numbers</legend>
              <div className="mt-3 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                <Field id="gc-to" label="Last month covered" hint={YM.test(form.to) ? periodLabel(form.to) : "Year and month, like 2026-11"}>
                  <input id="gc-to" type="month" className="field w-full" aria-describedby="gc-to-hint" value={form.to} onChange={(e) => edit({ ...form, to: e.target.value })} />
                </Field>
                {NUMBERS.map((f) => (
                  <Field key={f.key} id={`gc-${f.key}`} label={f.label} hint={f.hint}>
                    <input id={`gc-${f.key}`} inputMode="decimal" autoComplete="off" className="field w-full tabular-nums" aria-describedby={`gc-${f.key}-hint`} value={form.numbers[f.key]} onChange={(e) => edit({ ...form, numbers: { ...form.numbers, [f.key]: e.target.value } })} />
                  </Field>
                ))}
              </div>
            </fieldset>

            <fieldset>
              <legend className="text-sm font-semibold text-ink">What the owner told us</legend>
              <p className="mt-1 text-sm text-muted">A blank shows as &ldquo;Didn&apos;t know&rdquo;. Leave all six blank and the column is left out.</p>
              <div className="mt-3 grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
                {TOLD_FIELDS.map((f) => (
                  <Field key={f.key} id={`gc-told-${f.key}`} label={`${f.label} (${f.unit})`}>
                    <input id={`gc-told-${f.key}`} inputMode="decimal" autoComplete="off" className="field w-full tabular-nums" value={form.told[f.key]} onChange={(e) => edit({ ...form, told: { ...form.told, [f.key]: e.target.value } })} />
                  </Field>
                ))}
              </div>
            </fieldset>

            <Field id="gc-start" label="Where we'd start (optional)" hint="Shown to the client at the end of the report.">
              <textarea id="gc-start" rows={2} maxLength={600} className="field w-full" aria-describedby="gc-start-hint" value={form.start} onChange={(e) => edit({ ...form, start: e.target.value })} />
            </Field>
          </div>
        ) : null}

        <div className="mt-5 flex flex-wrap items-center gap-2">
          <button type="button" className="btn btn-primary" disabled={pending || !parsed.ok || same} onClick={() => send(true)}>
            {pending ? "Saving…" : published ? "Publish changes" : "Publish to client"}
          </button>
          <button type="button" className="btn btn-secondary" disabled={pending || !parsed.ok} onClick={() => send(false)}>Save draft</button>
          {published ? (
            <button
              type="button"
              className="btn btn-danger"
              disabled={pending}
              onClick={async () => {
                if (await ask.confirm({ title: "Take the Gut Check down?", body: `${clientName} stops seeing it. Your draft stays.`, action: "Take down", danger: true })) start(async () => setResult(await unpublishGutCheckAction(clientId)));
              }}
            >
              Take down
            </button>
          ) : null}
        </div>
        <div aria-live="polite">
          {result.error ? <p className="mt-3 text-sm text-loss">{result.error}</p> : null}
          {result.message ? <p className="mt-3 text-sm text-profit">{result.message}</p> : null}
          {!parsed.ok ? <p className="mt-3 text-sm text-muted">{parsed.error} The report shows here once the numbers add up.</p> : null}
        </div>
      </div>

      {parsed.ok ? <GutCheckReportView report={buildReport(parsed.inputs)} clientName={clientName} /> : null}
    </div>
  );
}

/** The database can hand keys back in another order, so both sides go through the same check. */
function parseSame(i: GutCheckInputs) {
  const p = parseInputs(i);
  return p.ok ? p.inputs : null;
}
