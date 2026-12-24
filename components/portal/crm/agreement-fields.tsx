"use client";

import { useId, useState } from "react";
import { Button, ErrorText, Field, Select, TextArea, TextInput } from "./ui";
import { addAgreementContactAction } from "@/lib/crm/agreement-actions";
import type { AgreementPerson } from "@/lib/crm/agreements/model";

// Pickers for the agreement builder. Each one writes plain text into the
// packet, so a later change in the CRM never alters a document on its own.

const TYPE = "__type";
const ADD = "__add";

export type Option = { value: string; label?: string };

/** A dropdown of likely answers that always lets staff type their own. */
export function Choice({ label, hint, value, options, onChange, empty = "Choose one", numeric, area }: {
  label: string; hint?: string; value: string; options: Option[]; onChange: (v: string) => void;
  empty?: string; numeric?: boolean; area?: boolean;
}) {
  const [typing, setTyping] = useState(false);
  const id = useId();
  const seen = new Set<string>();
  const list = options.filter((o) => o.value.trim() && !seen.has(o.value) && seen.add(o.value));
  const own = typing || (value !== "" && !seen.has(value));
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-xs font-semibold text-muted">{label}</label>
      <Select
        id={id} value={own ? TYPE : value}
        onChange={(e) => {
          const v = e.target.value;
          setTyping(v === TYPE);
          // Typing starts from the current answer, so a small change is a small edit.
          if (v !== TYPE) onChange(v);
        }}
      >
        <option value="">{empty}</option>
        {list.map((o) => <option key={o.value} value={o.value}>{o.label ?? o.value}</option>)}
        <option value={TYPE}>Type my own</option>
      </Select>
      {own ? (
        area
          ? <TextArea className="!min-h-[44px]" rows={2} value={value} onChange={(e) => { setTyping(true); onChange(e.target.value); }} aria-label={`${label}, your own`} />
          : <TextInput inputMode={numeric ? "decimal" : undefined} value={value} onChange={(e) => { setTyping(true); onChange(e.target.value); }} aria-label={`${label}, your own`} />
      ) : null}
      {hint ? <span className="text-xs text-muted-soft">{hint}</span> : null}
    </div>
  );
}

const norm = (s: string) => s.trim().replace(/\s+/g, " ").toLowerCase();

/** Pick one of the company's contacts, type a name, or add someone new to the CRM. */
export function PersonPicker({ label, hint, agreementId, people, name, email, onName, onPick, onAdded }: {
  label: string; hint?: string; agreementId: string; people: AgreementPerson[]; name: string; email?: string;
  onName: (v: string) => void; onPick: (p: AgreementPerson) => void; onAdded: (p: AgreementPerson) => void;
}) {
  const id = useId();
  const [mode, setMode] = useState<"pick" | "type" | "add">("pick");
  const [f, setF] = useState({ name: "", title: "", email: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const same = people.filter((p) => norm(p.name) === norm(name));
  const current = same.find((p) => email && norm(p.email) === norm(email)) ?? same[0];
  const shown = mode === "add" ? ADD : mode === "type" || (name.trim() && !current) ? TYPE : current?.id ?? "";

  async function add() {
    setBusy(true);
    setError("");
    try {
      const res = await addAgreementContactAction(agreementId, f);
      if (res.ok && res.data) {
        onAdded(res.data);
        onPick(res.data);
        setF({ name: "", title: "", email: "" });
        setMode("pick");
      } else if (!res.ok) setError(res.error);
    } catch {
      setError("Couldn't reach the server. Try again.");
    }
    setBusy(false);
  }

  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-xs font-semibold text-muted">{label}</label>
      <Select
        id={id} value={shown} disabled={busy}
        onChange={(e) => {
          const v = e.target.value;
          setError("");
          if (v === ADD) return setMode("add");
          if (v === TYPE) return setMode("type");
          setMode("pick");
          const p = people.find((x) => x.id === v);
          if (p) onPick(p);
          else onName("");
        }}
      >
        <option value="">Choose a person</option>
        {people.map((p) => <option key={p.id} value={p.id}>{[p.name, p.title].filter(Boolean).join(", ")}</option>)}
        <option value={ADD}>Add someone new</option>
        <option value={TYPE}>Type a name</option>
      </Select>
      {shown === TYPE ? (
        <TextInput value={name} onChange={(e) => { setMode("type"); onName(e.target.value); }} aria-label={`${label}, name`} />
      ) : null}
      {shown === ADD ? (
        <div className="flex flex-col gap-2 rounded-xl border border-line bg-paper-soft p-3">
          <Field label="Full name"><TextInput value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
          <Field label="Job title"><TextInput value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></Field>
          <Field label="Email address"><TextInput type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
          <div className="flex gap-2">
            <Button type="button" size="sm" disabled={busy || !f.name.trim()} onClick={() => void add()}>{busy ? "Adding…" : "Add to contacts"}</Button>
            <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => { setError(""); setMode("pick"); }}>Cancel</Button>
          </div>
        </div>
      ) : null}
      <ErrorText>{error}</ErrorText>
      {hint ? <span className="text-xs text-muted-soft">{hint}</span> : null}
    </div>
  );
}
