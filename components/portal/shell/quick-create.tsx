"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { createCompany, createContact, createDeal, createTask } from "@/lib/crm/actions";
import { searchRecords, type FoundRecord } from "@/lib/crm/search-actions";
import { Button, ErrorText, Field, Modal, Select, TextInput } from "@/components/portal/crm/ui";

// Add a task, contact, company or deal from any staff page. Opened on a record,
// the new thing is linked to that record.

export type NewKind = "task" | "contact" | "company" | "deal";
export type OnRecord = { kind: "contact" | "company" | "deal"; id: string } | null;
type Linked = { id: string; name: string } | null;

const TITLE: Record<NewKind, string> = { task: "New task", contact: "New contact", company: "New company", deal: "New deal" };
const DUE = [
  { label: "Today", days: 0 },
  { label: "Tomorrow", days: 1 },
  { label: "Next week", days: 7 },
];

/** A date for a date field, in this person's own calendar. */
function dayFromNow(days: number) {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function QuickCreate({ kind, on, onClose, onSaved }: { kind: NewKind; on: OnRecord; onClose: () => void; onSaved: (text: string) => void }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  const [f, setF] = useState<Record<string, string>>({ priority: "normal", value_type: "monthly", due: kind === "task" ? dayFromNow(1) : "" });
  const here = (k: string): Linked => (on?.kind === k ? { id: on.id, name: `This ${k}` } : null);
  const [contact, setContact] = useState<Linked>(here("contact"));
  const [company, setCompany] = useState<Linked>(here("company"));
  const [deal, setDeal] = useState<Linked>(here("deal"));
  const set = (k: string) => (e: { target: { value: string } }) => setF((v) => ({ ...v, [k]: e.target.value }));

  function save(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    start(async () => {
      if (kind === "task") {
        const res = await createTask({
          title: f.title ?? "",
          // Nine in the morning, so a task due today is not late already at midnight.
          due_at: f.due ? new Date(`${f.due}T09:00:00`).toISOString() : null,
          priority: f.priority as "low" | "normal" | "high",
          contact_id: contact?.id,
          company_id: company?.id,
          deal_id: deal?.id,
        });
        if (!res.ok) return setError(res.error);
        onSaved("Task added.");
        router.refresh();
        return onClose();
      }
      if (kind === "contact" && !["first_name", "last_name", "email", "phone"].some((k) => f[k]?.trim())) {
        return setError("Add a name, an email or a phone number.");
      }
      const res =
        kind === "contact"
          ? await createContact({ first_name: f.first_name, last_name: f.last_name, email: f.email, phone: f.phone, company_id: company?.id })
          : kind === "company"
            ? await createCompany({ name: f.name ?? "", website: f.website, phone: f.phone, industry: f.industry })
            : await createDeal({ title: f.title ?? "", value: Number(f.value) || 0, value_type: f.value_type, contact_id: contact?.id, company_id: company?.id, expected_close: f.expected_close || null });
      if (!res.ok) return setError(res.error);
      onClose();
      router.push(`/portal/crm/${kind === "contact" ? "contacts" : kind === "company" ? "companies" : "deals"}/${res.data!.id}`);
    });
  }

  return (
    <Modal open onClose={onClose} title={TITLE[kind]}>
      <form onSubmit={save} className="flex flex-col gap-4">
        {kind === "task" ? (
          <>
            <Field label="What needs doing"><TextInput required value={f.title ?? ""} onChange={set("title")} /></Field>
            <div>
              <Field label="Due"><TextInput type="date" value={f.due ?? ""} onChange={set("due")} /></Field>
              <div className="mt-2 flex flex-wrap gap-2">
                {DUE.map((d) => (
                  <button key={d.label} type="button" aria-pressed={f.due === dayFromNow(d.days)} onClick={() => setF((v) => ({ ...v, due: dayFromNow(d.days) }))} className="btn btn-sm btn-secondary aria-pressed:border-ink aria-pressed:bg-brand-50">
                    {d.label}
                  </button>
                ))}
              </div>
            </div>
            <Field label="Priority">
              <Select value={f.priority} onChange={set("priority")}>
                <option value="low">Low</option>
                <option value="normal">Normal</option>
                <option value="high">High</option>
              </Select>
            </Field>
            {deal ? <Chosen label="Deal" value={deal} clear={() => setDeal(null)} /> : null}
            {company ? <Chosen label="Company" value={company} clear={() => setCompany(null)} /> : null}
            {deal || company ? null : <Find label="Contact" kind="contact" value={contact} onPick={setContact} />}
          </>
        ) : null}
        {kind === "contact" ? (
          <>
            <div className="grid grid-cols-2 gap-3">
              <Field label="First name"><TextInput value={f.first_name ?? ""} onChange={set("first_name")} /></Field>
              <Field label="Last name"><TextInput value={f.last_name ?? ""} onChange={set("last_name")} /></Field>
            </div>
            <Field label="Email"><TextInput type="email" value={f.email ?? ""} onChange={set("email")} /></Field>
            <Field label="Phone"><TextInput type="tel" value={f.phone ?? ""} onChange={set("phone")} /></Field>
            <Find label="Company" kind="company" value={company} onPick={setCompany} />
          </>
        ) : null}
        {kind === "company" ? (
          <>
            <Field label="Company name"><TextInput required value={f.name ?? ""} onChange={set("name")} /></Field>
            <Field label="Website"><TextInput value={f.website ?? ""} onChange={set("website")} /></Field>
            <Field label="Phone"><TextInput type="tel" value={f.phone ?? ""} onChange={set("phone")} /></Field>
            <Field label="Industry"><TextInput value={f.industry ?? ""} onChange={set("industry")} /></Field>
          </>
        ) : null}
        {kind === "deal" ? (
          <>
            <Field label="Deal name"><TextInput required value={f.title ?? ""} onChange={set("title")} /></Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Value"><TextInput type="number" min="0" step="any" inputMode="decimal" value={f.value ?? ""} onChange={set("value")} /></Field>
              <Field label="Billed">
                <Select value={f.value_type} onChange={set("value_type")}>
                  <option value="monthly">Monthly</option>
                  <option value="annual">Yearly</option>
                  <option value="one_time">One time</option>
                </Select>
              </Field>
            </div>
            <Find label="Company" kind="company" value={company} onPick={setCompany} />
            <Find label="Contact" kind="contact" value={contact} onPick={setContact} />
            <Field label="Expected close (optional)"><TextInput type="date" value={f.expected_close ?? ""} onChange={set("expected_close")} /></Field>
          </>
        ) : null}
        {error ? <ErrorText>{error}</ErrorText> : null}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
          <Button type="submit" disabled={pending}>{pending ? "Saving…" : kind === "task" ? "Add task" : "Save and open"}</Button>
        </div>
      </form>
    </Modal>
  );
}

function Chosen({ label, value, clear }: { label: string; value: NonNullable<Linked>; clear: () => void }) {
  return (
    <div>
      <p className="field-label">{label}</p>
      <p className="flex items-center justify-between gap-3 rounded-xl border border-line bg-paper-soft py-1 pl-3 pr-1 text-sm text-ink">
        <span className="min-w-0 truncate">{value.name}</span>
        <button type="button" onClick={clear} aria-label={`Remove ${label.toLowerCase()}`} className="btn btn-sm btn-quiet">Remove</button>
      </p>
    </div>
  );
}

function Find({ label, kind, value, onPick }: { label: string; kind: FoundRecord["kind"]; value: Linked; onPick: (v: Linked) => void }) {
  const [text, setText] = useState("");
  const [rows, setRows] = useState<FoundRecord[] | null>(null);
  useEffect(() => {
    if (text.trim().length < 2) return setRows(null);
    let live = true;
    const t = setTimeout(async () => {
      const res = await searchRecords(text, [kind]).catch(() => null);
      if (live) setRows(res?.ok ? res.data ?? [] : []);
    }, 180);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [text, kind]);

  if (value) return <Chosen label={label} value={value} clear={() => onPick(null)} />;
  return (
    <div>
      <Field label={`${label} (optional)`}>
        <TextInput value={text} onChange={(e) => setText(e.target.value)} placeholder="Type a name" autoComplete="off" />
      </Field>
      {rows ? (
        <ul className="mt-1 overflow-hidden rounded-xl border border-line bg-white">
          {rows.length === 0 ? <li className="px-3 py-2 text-sm text-muted">No match.</li> : rows.map((r) => (
            <li key={r.id}>
              <button type="button" onClick={() => { onPick({ id: r.id, name: r.name }); setText(""); }} className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm hover:bg-brand-50">
                <span className="font-medium text-ink">{r.name}</span>
                {r.detail ? <span className="truncate text-xs text-caption">{r.detail}</span> : null}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
