"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useState, useTransition } from "react";
import { Button, ErrorText, Modal, Select, TextArea, TextInput } from "./ui";
import { importContacts } from "@/lib/crm/import-actions";
import { LIFECYCLE_STAGES, LIFECYCLE_LABEL } from "@/lib/crm/types";

export function ContactsToolbar() {
  const router = useRouter();
  const params = useSearchParams();
  const [search, setSearch] = useState(params.get("q") ?? "");
  const [showImport, setShowImport] = useState(false);

  function applyFilters(next: Record<string, string>) {
    const p = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(next)) {
      if (v) p.set(k, v);
      else p.delete(k);
    }
    router.push(`/portal/crm/contacts?${p.toString()}`);
  }

  return (
    <div className="mt-5 flex flex-wrap items-center gap-2">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          applyFilters({ q: search });
        }}
        className="flex-1 min-w-[200px]"
      >
        <TextInput aria-label="Search contacts"
          placeholder="Search name, email, phone…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </form>
      <Select aria-label="Stage"
        value={params.get("stage") ?? ""}
        onChange={(e) => applyFilters({ stage: e.target.value })}
        className="!w-auto"
      >
        <option value="">All stages</option>
        {LIFECYCLE_STAGES.map((s) => (
          <option key={s} value={s}>
            {LIFECYCLE_LABEL[s]}
          </option>
        ))}
      </Select>
      <Button variant="secondary" onClick={() => setShowImport(true)}>
        Import CSV
      </Button>

      <ImportModal open={showImport} onClose={() => setShowImport(false)} />
    </div>
  );
}

function ImportModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  const [result, setResult] = useState("");
  const [csv, setCsv] = useState("");

  function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    file.text().then(setCsv);
  }

  function submit() {
    setError("");
    setResult("");
    start(async () => {
      const res = await importContacts(csv);
      if (!res.ok) return setError(res.error);
      setResult(
        `Imported ${res.data?.imported ?? 0} contacts (${res.data?.skipped ?? 0} skipped, ${res.data?.companies ?? 0} companies created).`
      );
      router.refresh();
    });
  }

  return (
    <Modal open={open} onClose={onClose} title="Import contacts from CSV" wide>
      <div className="flex flex-col gap-3">
        <p className="text-xs text-muted">
          Header row required. Recognized columns: first name, last name, email, phone, company,
          title, source, notes. Existing emails are skipped.
        </p>
        <input aria-label="CSV file" type="file" accept=".csv,text/csv" onChange={onFile} className="text-sm text-muted" />
        <TextArea aria-label="CSV text"
          placeholder="…or paste CSV here"
          value={csv}
          onChange={(e) => setCsv(e.target.value)}
          className="min-h-[160px] font-mono text-xs"
        />
        <ErrorText>{error}</ErrorText>
        {result ? (
          <p className="rounded-lg bg-profit-tint px-3 py-2 text-xs font-medium text-profit">{result}</p>
        ) : null}
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            Close
          </Button>
          <Button onClick={submit} disabled={pending || !csv.trim()}>
            {pending ? "Importing…" : "Import"}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
