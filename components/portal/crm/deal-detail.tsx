"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Badge, Button, ErrorText, Field, Modal, Select, TextArea, TextInput } from "./ui";
import { logActivity, moveDealStage, setTaskStatus, updateDeal } from "@/lib/crm/actions";
import { startAgreementAction } from "@/lib/crm/agreement-actions";
import { contactName, OFFER_RUNGS, RUNG_LABEL, type CrmActivity, type CrmDealJoined, type CrmStage, type CrmTask } from "@/lib/crm/types";

type Opt = { id: string; name: string };
type ContactOpt = { id: string; first_name: string | null; last_name: string | null; email: string | null };

export function StageSelect({ dealId, stageId, stages }: { dealId: string; stageId: string | null; stages: CrmStage[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [lost, setLost] = useState<CrmStage | null>(null);
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");

  function move(id: string, why?: string) {
    setError("");
    start(async () => {
      const res = await moveDealStage(dealId, id, why);
      if (!res.ok) return setError(res.error);
      setLost(null);
      router.refresh();
    });
  }

  return (
    <div className="flex flex-col gap-1">
      <Select
        aria-label="Stage"
        className="!w-auto font-semibold"
        value={stageId ?? ""}
        disabled={pending}
        onChange={(e) => {
          const next = stages.find((s) => s.id === e.target.value);
          if (!next) return;
          if (next.is_lost) setLost(next);
          else move(next.id);
        }}
      >
        {stageId ? null : <option value="">Pick a stage</option>}
        {stages.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
      </Select>
      {lost ? null : <ErrorText>{error}</ErrorText>}
      <Modal open={!!lost} onClose={() => setLost(null)} title="Why was this deal lost?">
        <div className="flex flex-col gap-3">
          <TextArea value={reason} onChange={(e) => setReason(e.target.value)} aria-label="Lost reason" />
          <ErrorText>{error}</ErrorText>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setLost(null)}>Cancel</Button>
            <Button disabled={pending || !reason.trim()} onClick={() => lost && move(lost.id, reason.trim())}>Mark as lost</Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}

export function StartAgreementButton({ dealId, hasCompany }: { dealId: string; hasCompany: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  return (
    <div className="flex flex-col gap-2">
      <div>
        <Button
          disabled={pending || !hasCompany}
          onClick={() => {
            setError("");
            start(async () => {
              const res = await startAgreementAction(dealId);
              if (!res.ok) return setError(res.error);
              router.push(`/portal/crm/deals/${dealId}/agreement`);
            });
          }}
        >
          {pending ? "Starting…" : "Write the agreement"}
        </Button>
      </div>
      {hasCompany ? null : <p className="text-xs text-muted">Link this deal to a company below first.</p>}
      <ErrorText>{error}</ErrorText>
    </div>
  );
}

export function DealTerms({ deal, contacts, companies, companyLocked }: {
  deal: CrmDealJoined; contacts: ContactOpt[]; companies: Opt[]; companyLocked: boolean;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const [f, setF] = useState({
    title: deal.title,
    value: String(deal.value ?? ""),
    value_type: deal.value_type as string,
    company_id: deal.company_id ?? "",
    contact_id: deal.contact_id ?? "",
    offer_rung: (deal.offer_rung ?? "") as string,
    start_date: deal.start_date ?? "",
    term_days: deal.term_days ? String(deal.term_days) : "",
    expected_close: deal.expected_close ?? "",
    notes: deal.notes ?? "",
  });
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => {
    setSaved(false);
    setF((x) => ({ ...x, [k]: e.target.value }));
  };

  function save() {
    const value = Number(f.value || 0);
    const term = f.term_days ? Number(f.term_days) : null;
    if (!Number.isFinite(value) || value < 0) return setError("Enter the value as a number.");
    if (term !== null && (!Number.isInteger(term) || term < 1 || term > 3650)) return setError("Enter the first term in days.");
    setError("");
    start(async () => {
      const res = await updateDeal(deal.id, {
        title: f.title.trim(),
        value,
        value_type: f.value_type,
        ...(companyLocked ? {} : { company_id: f.company_id || null }),
        contact_id: f.contact_id || null,
        offer_rung: f.offer_rung || null,
        start_date: f.start_date || null,
        term_days: term,
        expected_close: f.expected_close || null,
        notes: f.notes.trim() || null,
      });
      if (!res.ok) return setError(res.error);
      setSaved(true);
      router.refresh();
    });
  }

  return (
    <div className="flex flex-col gap-3">
      <Field label="Title"><TextInput value={f.title} onChange={set("title")} /></Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Company" hint={companyLocked ? "Fixed once an agreement is started." : undefined}>
          <Select value={f.company_id} onChange={set("company_id")} disabled={companyLocked}>
            <option value="">None</option>
            {companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </Select>
        </Field>
        <Field label="Contact">
          <Select value={f.contact_id} onChange={set("contact_id")}>
            <option value="">None</option>
            {contacts.map((c) => <option key={c.id} value={c.id}>{contactName(c)}</option>)}
          </Select>
        </Field>
        <Field label="Value ($)"><TextInput inputMode="decimal" value={f.value} onChange={set("value")} /></Field>
        <Field label="Billed">
          <Select value={f.value_type} onChange={set("value_type")}>
            <option value="one_time">One time</option>
            <option value="monthly">Monthly</option>
            <option value="annual">Annual</option>
          </Select>
        </Field>
        <Field label="Offer">
          <Select value={f.offer_rung} onChange={set("offer_rung")}>
            <option value="">Not set</option>
            {OFFER_RUNGS.map((r) => <option key={r} value={r}>{RUNG_LABEL[r]}</option>)}
          </Select>
        </Field>
        <Field label="Expected close"><TextInput type="date" value={f.expected_close} onChange={set("expected_close")} /></Field>
        <Field label="Start date"><TextInput type="date" value={f.start_date} onChange={set("start_date")} /></Field>
        <Field label="First term, in days"><TextInput inputMode="numeric" value={f.term_days} onChange={set("term_days")} /></Field>
      </div>
      <Field label="Notes"><TextArea value={f.notes} onChange={set("notes")} /></Field>
      <ErrorText>{error}</ErrorText>
      <div className="flex items-center gap-3">
        <Button disabled={pending || !f.title.trim()} onClick={save}>{pending ? "Saving…" : "Save"}</Button>
        {saved ? <span className="text-xs text-muted" role="status">Saved</span> : null}
      </div>
    </div>
  );
}

export function DealTasks({ tasks }: { tasks: CrmTask[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  if (!tasks.length) return <p className="text-sm text-muted">Nothing open.</p>;
  return (
    <>
      <ErrorText>{error}</ErrorText>
      <ul className="divide-y divide-line">
        {tasks.map((t) => (
          <li key={t.id} className="flex items-start gap-3 py-2.5 text-sm">
            <span className="min-w-0 flex-1 text-ink">{t.title}</span>
            {t.priority === "high" ? <Badge tone="amber">High</Badge> : null}
            <Button size="sm" variant="secondary" disabled={pending} onClick={() => {
              setError("");
              start(async () => {
                const res = await setTaskStatus(t.id, "done");
                if (!res.ok) return setError(res.error);
                router.refresh();
              });
            }}>Done</Button>
          </li>
        ))}
      </ul>
    </>
  );
}

/** Notes box plus history, for a deal or a company. */
export function ActivityPanel({ activities, link }: {
  activities: CrmActivity[];
  link: { deal_id?: string; company_id?: string | null; contact_id?: string | null };
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  return (
    <>
      <TextArea className="!min-h-[64px]" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Add a note" aria-label="Add a note" />
      <div className="mt-2 flex items-center gap-3">
        <Button size="sm" disabled={pending || !note.trim()} onClick={() => {
          setError("");
          start(async () => {
            const res = await logActivity({ ...link, type: "note", body: note.trim() });
            if (!res.ok) return setError(res.error);
            setNote("");
            router.refresh();
          });
        }}>{pending ? "Saving…" : "Save note"}</Button>
      </div>
      <ErrorText>{error}</ErrorText>
      <ul className="mt-4 divide-y divide-line">
        {activities.length === 0 ? <li className="py-3 text-sm text-muted">No history yet.</li> : null}
        {activities.map((a) => (
          <li key={a.id} className="py-3">
            <p className="flex flex-wrap items-baseline justify-between gap-x-3 text-sm">
              <span className="font-semibold text-ink">{a.subject || (a.type === "note" ? "Note" : a.type.replace(/_/g, " "))}</span>
              <span className="text-xs text-muted-soft">
                {new Date(a.occurred_at).toLocaleString("en-US", { timeZone: "America/Phoenix", month: "short", day: "numeric", year: "numeric" })}
              </span>
            </p>
            {a.body ? <p className="mt-1 line-clamp-6 whitespace-pre-wrap text-sm text-muted">{a.body}</p> : null}
          </li>
        ))}
      </ul>
    </>
  );
}
