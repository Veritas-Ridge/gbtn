"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Button, ErrorText, Field, TextArea, TextInput } from "./ui";
import { setCompanyArchived } from "@/lib/crm/lead-actions";
import { updateCompany } from "@/lib/crm/actions";

/** The facts an agreement prints, kept on the company so they're typed once. */
export function CompanyDetailsForm({ id, initial }: {
  id: string;
  initial: { name: string; legal_name: string; entity_type: string; address: string; phone: string; website: string; notes: string };
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const [editing, setEditing] = useState(false);
  const [f, setF] = useState(initial);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => {
    setSaved(false);
    setF((x) => ({ ...x, [k]: e.target.value }));
  };
  function save() {
    setError("");
    start(async () => {
      const blank = (v: string) => v.trim() || null;
      const res = await updateCompany(id, {
        name: f.name.trim(),
        legal_name: blank(f.legal_name),
        entity_type: blank(f.entity_type),
        // Untouched addresses keep whatever parts they were imported with.
        ...(f.address === initial.address ? {} : { address: f.address.trim() ? { line: f.address.trim() } : {} }),
        phone: blank(f.phone),
        website: blank(f.website),
        notes: blank(f.notes),
      });
      if (!res.ok) return setError(res.error);
      setSaved(true);
      router.refresh();
    });
  }
  if (!editing) {
    const rows = [["Legal name", initial.legal_name], ["Entity type", initial.entity_type], ["Address", initial.address], ["Phone", initial.phone], ["Website", initial.website]];
    return (
      <div className="flex flex-col items-start gap-3">
        <dl className="flex w-full flex-col gap-1.5 text-sm">
          {rows.map(([label, value]) => (
            <div key={label} className="flex justify-between gap-4">
              <dt className="shrink-0 text-caption">{label}</dt>
              <dd className={`text-right [overflow-wrap:anywhere] ${value ? "text-ink" : "text-caption"}`}>{value || "Not added"}</dd>
            </div>
          ))}
        </dl>
        {initial.notes ? <p className="whitespace-pre-wrap text-sm text-muted">{initial.notes}</p> : null}
        <Button size="sm" variant="secondary" onClick={() => setEditing(true)}>Edit details</Button>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-3">
      <Field label="Name"><TextInput value={f.name} onChange={set("name")} /></Field>
      <Field label="Legal name" hint="Exactly as registered with the state."><TextInput value={f.legal_name} onChange={set("legal_name")} /></Field>
      <Field label="Entity type, as written" hint="Example: an Arizona limited liability company"><TextInput value={f.entity_type} onChange={set("entity_type")} /></Field>
      <Field label="Address"><TextInput value={f.address} onChange={set("address")} /></Field>
      <Field label="Phone"><TextInput value={f.phone} onChange={set("phone")} /></Field>
      <Field label="Website"><TextInput value={f.website} onChange={set("website")} /></Field>
      <Field label="Notes"><TextArea value={f.notes} onChange={set("notes")} /></Field>
      <ErrorText>{error}</ErrorText>
      <div className="flex items-center gap-3">
        <Button disabled={pending || !f.name.trim()} onClick={save}>{pending ? "Saving…" : "Save"}</Button>
        <Button type="button" variant="ghost" disabled={pending} onClick={() => { setF(initial); setError(""); setEditing(false); }}>Cancel</Button>
        {saved ? <span className="text-xs text-muted" role="status">Saved</span> : null}
      </div>
    </div>
  );
}

export function ArchiveButton({ id, archived }: { id: string; archived: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  return (
    <div className="flex flex-col items-start gap-2">
      <Button size="sm" variant="secondary" disabled={pending} onClick={() => {
        setError("");
        start(async () => {
          const res = await setCompanyArchived(id, !archived);
          if (!res.ok) return setError(res.error);
          router.refresh();
        });
      }}>{archived ? "Bring back" : "Archive company"}</Button>
      <ErrorText>{error}</ErrorText>
    </div>
  );
}
