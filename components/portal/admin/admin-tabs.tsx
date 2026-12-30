"use client";

import { useState, type ReactNode } from "react";

/** One part of the admin page at a time. Every part stays mounted, so a half typed form survives a look elsewhere. */
export function AdminTabs({ tabs }: { tabs: { label: string; body: ReactNode }[] }) {
  const [on, setOn] = useState(0);
  if (tabs.length === 1) return <div className="mt-5">{tabs[0].body}</div>;
  return (
    <>
      <div role="group" aria-label="Show" className="mt-4 flex gap-1 overflow-x-auto">
        {tabs.map((t, i) => (
          <button key={t.label} type="button" aria-pressed={i === on} onClick={() => setOn(i)} className={`btn btn-sm shrink-0 ${i === on ? "btn-primary" : "btn-quiet"}`}>
            {t.label}
          </button>
        ))}
      </div>
      {tabs.map((t, i) => <div key={t.label} hidden={i !== on} className="mt-5">{t.body}</div>)}
    </>
  );
}

/** Buttons that open one form at a time, in place of every form being open. */
export function AddForms({ forms }: { forms: { label: string; note: string; body: ReactNode }[] }) {
  const [on, setOn] = useState<number | null>(null);
  return (
    <section className="mb-5">
      <div className="flex flex-wrap gap-2">
        {forms.map((f, i) => (
          <button key={f.label} type="button" aria-expanded={i === on} onClick={() => setOn(i === on ? null : i)} className="btn btn-secondary aria-expanded:border-ink aria-expanded:bg-brand-50">
            {f.label}
          </button>
        ))}
      </div>
      {forms.map((f, i) => (
        <div key={f.label} hidden={i !== on} className="mt-3 max-w-2xl rounded-2xl border border-line bg-white p-5 ring-soft">
          <p className="mb-4 text-sm text-muted">{f.note}</p>
          {f.body}
        </div>
      ))}
    </section>
  );
}
