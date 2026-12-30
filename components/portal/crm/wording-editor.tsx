"use client";

import { useRouter } from "next/navigation";
import { useDeferredValue, useEffect, useMemo, useState, useTransition, type ReactNode } from "react";
import { AgreementPreview } from "./agreement-preview";
import { Button, ErrorText, Field, TextArea, TextInput } from "./ui";
import { saveTemplateAction } from "@/lib/crm/agreement-actions";
import {
  ADVISOR_FIELDS, EMPTY_ADVISOR, EMPTY_WORKSTREAM, FEE_BASES, FEE_BASIS_LABEL, SOW_SECTIONS, renderDocs,
  type MsaTemplate, type Section, type SowTemplate, type Workstream,
} from "@/lib/crm/agreements/model";

type Loaded<T> = { version: number; body: T; savedAt: string } | null;
const newId = () => crypto.randomUUID();
const BLANK_MSA: MsaTemplate = { advisor: EMPTY_ADVISOR, intro: "", sections: [], signature_line: "", exhibits: [] };
const BLANK_SOW: SowTemplate = {
  intro: "", situation: "", objective: "", approach: "", workstreams: [], ownership: "", rhythm: "", access: "", assumptions: "",
  out_of_scope: "", term_fee: "", fee_basis: "same", fee_basis_text: { same: "", replaces: "", adds: "" }, signature_line: "",
};

export function WordingEditor({ msa: m0, sow: s0 }: { msa: Loaded<MsaTemplate>; sow: Loaded<SowTemplate> }) {
  const router = useRouter();
  const [tab, setTab] = useState<"msa" | "sow">("msa");
  const [msa, setMsa] = useState(m0?.body ?? BLANK_MSA);
  const [sow, setSow] = useState(s0?.body ?? BLANK_SOW);
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  const loaded = tab === "msa" ? m0 : s0;
  const msaDirty = msa !== (m0?.body ?? BLANK_MSA) && JSON.stringify(msa) !== JSON.stringify(m0?.body ?? BLANK_MSA);
  const sowDirty = sow !== (s0?.body ?? BLANK_SOW) && JSON.stringify(sow) !== JSON.stringify(s0?.body ?? BLANK_SOW);
  const dirty = tab === "msa" ? msaDirty : sowDirty;

  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => { if (msaDirty || sowDirty) e.preventDefault(); };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [msaDirty, sowDirty]);

  const slowMsa = useDeferredValue(msa);
  const slowSow = useDeferredValue(sow);
  const doc = useMemo(() => {
    const { advisor, ...content } = slowMsa;
    return renderDocs({ kind: tab, sow_number: 1, advisor, details: {}, msa: content, sow: slowSow })[0];
  }, [tab, slowMsa, slowSow]);

  function save() {
    setError("");
    start(async () => {
      const res = await saveTemplateAction(
        tab === "msa" ? { kind: "msa", version: m0?.version ?? 0, body: msa, note } : { kind: "sow", version: s0?.version ?? 0, body: sow, note }
      );
      if (!res.ok) return setError(res.error);
      setNote("");
      router.refresh();
    });
  }

  return (
    <div className="mt-6">
      <div className="sticky top-(--bar) z-20 flex flex-wrap items-center gap-2 border-b border-line bg-cream py-2">
        {(["msa", "sow"] as const).map((t) => (
          <button
            key={t} onClick={() => setTab(t)} aria-pressed={tab === t} disabled={pending || (tab !== t && dirty)}
            title={tab !== t && dirty ? "Save this one first" : undefined}
            className={`rounded-lg px-3 py-2 text-sm font-semibold disabled:opacity-50 ${tab === t ? "bg-ink text-white" : "text-muted hover:bg-white hover:text-ink"}`}
          >
            {t.toUpperCase()}
          </button>
        ))}
        <span className="text-xs text-muted">{loaded ? `Version ${loaded.version}` : "Not saved yet"}</span>
        <div className="ml-auto flex items-center gap-2">
          <TextInput className="!w-44 sm:!w-60" placeholder="What changed? (optional)" aria-label="What changed" maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} />
          <Button disabled={!dirty || pending} onClick={save}>{pending ? "Saving…" : "Save new version"}</Button>
        </div>
      </div>
      <div className="mt-3"><ErrorText>{error}</ErrorText></div>
      <details className="mt-3 text-sm text-muted">
        <summary className="cursor-pointer font-semibold text-ink">How to format</summary>
        <ul className="mt-2 list-disc space-y-1 pl-5">
          <li>Leave a blank line between paragraphs.</li>
          <li>Start a line with 4.1 for a numbered clause, (a) for a lettered item, or a dash and a space for a bullet.</li>
          <li>Start a line with ## for a small heading. Put ** on both sides of words to make them bold.</li>
          <li>Blanks look like {"{{monthly_fee}}"} and fill in from the Details tab. A new name, like {"{{service_area}}"}, adds its own box there.</li>
        </ul>
      </details>

      <div className="mt-5 grid gap-6 xl:grid-cols-2">
        <div className="min-w-0">
          {tab === "msa" ? <MsaForm v={msa} set={(p) => setMsa((x) => ({ ...x, ...p }))} /> : <SowForm v={sow} set={(p) => setSow((x) => ({ ...x, ...p }))} />}
        </div>
        <div className="min-w-0">
          <div className="overflow-y-auto rounded-2xl border border-line bg-white ring-soft xl:sticky xl:top-32 xl:max-h-[calc(100vh-7rem)]">
            {doc ? <AgreementPreview doc={doc} /> : null}
          </div>
        </div>
      </div>
    </div>
  );
}

function Fold({ title, children, open = false }: { title: string; children: ReactNode; open?: boolean }) {
  return (
    <details open={open} className="mb-3 rounded-xl border border-line bg-white px-4 ring-soft">
      <summary className="cursor-pointer py-3 text-sm font-semibold text-ink">{title}</summary>
      <div className="flex flex-col gap-3 pb-4">{children}</div>
    </details>
  );
}

function Long({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <Field label={label}>
      <TextArea rows={Math.min(20, value.split("\n").length + 4)} value={value} onChange={(e) => onChange(e.target.value)} />
    </Field>
  );
}

function Rows({ index, length, onMove, onRemove }: { index: number; length: number; onMove: (by: number) => void; onRemove: () => void }) {
  return (
    <div className="flex gap-1">
      <Button size="sm" variant="ghost" disabled={index === 0} onClick={() => onMove(-1)}>Move up</Button>
      <Button size="sm" variant="ghost" disabled={index === length - 1} onClick={() => onMove(1)}>Move down</Button>
      <Button size="sm" variant="ghost" className="ml-auto" onClick={onRemove}>Remove</Button>
    </div>
  );
}

function moved<T>(list: T[], i: number, by: number): T[] {
  const next = [...list];
  const [x] = next.splice(i, 1);
  next.splice(i + by, 0, x);
  return next;
}

function Sections({ list, onChange, add }: { list: Section[]; onChange: (l: Section[]) => void; add: string }) {
  const edit = (id: string, p: Partial<Section>) => onChange(list.map((s) => (s.id === id ? { ...s, ...p } : s)));
  return (
    <>
      {list.map((s, i) => (
        <Fold key={s.id} title={s.heading || "Untitled"}>
          <Field label="Heading"><TextInput value={s.heading} onChange={(e) => edit(s.id, { heading: e.target.value })} /></Field>
          <Long label="Text" value={s.body} onChange={(body) => edit(s.id, { body })} />
          <Rows index={i} length={list.length} onMove={(by) => onChange(moved(list, i, by))} onRemove={() => onChange(list.filter((x) => x.id !== s.id))} />
        </Fold>
      ))}
      <Button size="sm" variant="secondary" className="mb-5" onClick={() => onChange([...list, { id: newId(), heading: "", body: "" }])}>{add}</Button>
    </>
  );
}

function MsaForm({ v, set }: { v: MsaTemplate; set: (p: Partial<MsaTemplate>) => void }) {
  return (
    <>
      <Fold title="Our details">
        {ADVISOR_FIELDS.map((f) => (
          <Field key={f.key} label={f.label}>
            <TextInput value={v.advisor[f.key]} onChange={(e) => set({ advisor: { ...v.advisor, [f.key]: e.target.value } })} />
          </Field>
        ))}
      </Fold>
      <Fold title="Opening"><Long label="Text" value={v.intro} onChange={(intro) => set({ intro })} /></Fold>
      <Sections list={v.sections} onChange={(sections) => set({ sections })} add="Add a section" />
      <Fold title="Line above the signatures"><Long label="Text" value={v.signature_line} onChange={(signature_line) => set({ signature_line })} /></Fold>
      <Sections list={v.exhibits} onChange={(exhibits) => set({ exhibits })} add="Add an exhibit" />
    </>
  );
}

function SowForm({ v, set }: { v: SowTemplate; set: (p: Partial<SowTemplate>) => void }) {
  const ws = (id: string, p: Partial<Workstream>) => set({ workstreams: v.workstreams.map((w) => (w.id === id ? { ...w, ...p } : w)) });
  return (
    <>
      <Fold title="Opening"><Long label="Text" value={v.intro} onChange={(intro) => set({ intro })} /></Fold>
      {SOW_SECTIONS.map((s) => (
        <Fold key={s.key} title={s.label}>
          <Long label={s.legal ? "Standard text" : "Starting text (can be blank)"} value={v[s.key]} onChange={(t) => set({ [s.key]: t })} />
        </Fold>
      ))}
      <h2 className="mb-2 mt-6 text-sm font-bold text-ink">Workstreams to pick from</h2>
      {v.workstreams.map((w, i) => (
        <Fold key={w.id} title={w.name || "Untitled"}>
          <Field label="Name"><TextInput value={w.name} onChange={(e) => ws(w.id, { name: e.target.value })} /></Field>
          <Field label="Timing"><TextInput value={w.timing} onChange={(e) => ws(w.id, { timing: e.target.value })} /></Field>
          <Field label="Purpose"><TextInput value={w.purpose} onChange={(e) => ws(w.id, { purpose: e.target.value })} /></Field>
          <Long label="Activities, one per line" value={w.activities} onChange={(activities) => ws(w.id, { activities })} />
          <Long label="Deliverables, one per line, as: Name. What it is." value={w.deliverables} onChange={(deliverables) => ws(w.id, { deliverables })} />
          <Rows index={i} length={v.workstreams.length} onMove={(by) => set({ workstreams: moved(v.workstreams, i, by) })} onRemove={() => set({ workstreams: v.workstreams.filter((x) => x.id !== w.id) })} />
        </Fold>
      ))}
      <Button size="sm" variant="secondary" className="mb-5" onClick={() => set({ workstreams: [...v.workstreams, { id: newId(), ...EMPTY_WORKSTREAM }] })}>Add a workstream</Button>
      <Fold title="How the SOW fee relates to the MSA">
        {FEE_BASES.map((b) => (
          <Long key={b} label={FEE_BASIS_LABEL[b]} value={v.fee_basis_text[b]} onChange={(t) => set({ fee_basis_text: { ...v.fee_basis_text, [b]: t } })} />
        ))}
      </Fold>
      <Fold title="Line above the signatures"><Long label="Text" value={v.signature_line} onChange={(signature_line) => set({ signature_line })} /></Fold>
    </>
  );
}
