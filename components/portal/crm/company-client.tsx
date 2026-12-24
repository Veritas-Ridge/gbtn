"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Button, ErrorText, Field, Modal, TextArea, TextInput } from "./ui";
import { setCompanyArchived } from "@/lib/crm/lead-actions";
import { createCompany, updateCompany } from "@/lib/crm/actions";

export function NewCompanyButton() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  const [form, setForm] = useState({ name: "", domain: "", website: "", phone: "", industry: "", notes: "" });
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));

  function submit() {
    setError("");
    start(async () => {
      const res = await createCompany(form);
      if (!res.ok) return setError(res.error);
      setOpen(false);
      setForm({ name: "", domain: "", website: "", phone: "", industry: "", notes: "" });
      if (res.data?.id) router.push(`/portal/crm/companies/${res.data.id}`);
      else router.refresh();
    });
  }

  return (
    <>
      <Button onClick={() => setOpen(true)}>+ New company</Button>
      <Modal open={open} onClose={() => setOpen(false)} title="New company">
        <div className="flex flex-col gap-3">
          <Field label="Name">
            <TextInput value={form.name} onChange={set("name")} />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Domain">
              <TextInput value={form.domain} onChange={set("domain")} placeholder="acme.com" />
            </Field>
            <Field label="Phone">
              <TextInput value={form.phone} onChange={set("phone")} />
            </Field>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Website">
              <TextInput value={form.website} onChange={set("website")} />
            </Field>
            <Field label="Industry">
              <TextInput value={form.industry} onChange={set("industry")} />
            </Field>
          </div>
          <Field label="Notes">
            <TextArea value={form.notes} onChange={set("notes")} />
          </Field>
          <ErrorText>{error}</ErrorText>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button onClick={submit} disabled={pending || !form.name.trim()}>
              {pending ? "Saving…" : "Create company"}
            </Button>
          </div>
        </div>
      </Modal>
    </>
  );
}

/** The facts an agreement prints, kept on the company so they're typed once. */
export function CompanyDetailsForm({ id, initial }: {
  id: string;
  initial: { name: string; legal_name: string; entity_type: string; address: string; phone: string; website: string; notes: string };
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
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
