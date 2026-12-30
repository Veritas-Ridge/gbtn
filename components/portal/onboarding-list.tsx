"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { addOnboardingItem, clientMarkOnboarding, deleteOnboardingItem, setOnboardingItem, startOnboardingAction } from "@/lib/engagements/onboarding-actions";
import type { ActionResult } from "@/lib/crm/types";
import { Badge, Button, ErrorText, Field, Select, TextInput } from "./crm/ui";

export type OnboardingView = {
  id: string; category: string; item: string; owner: "client" | "gbtn"; status: "requested" | "received" | "waived";
  dueOn: string | null; dueLabel: string | null; late: boolean;
  /** Client view: whether this person may take back the tick. */
  canUndo: boolean;
};

function useRun() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  const run = (fn: () => Promise<ActionResult>, after?: () => void) => {
    setError("");
    start(async () => {
      const res = await fn();
      if (!res.ok) return setError(res.error);
      after?.();
      router.refresh();
    });
  };
  return { pending, error, run };
}

function groups(items: OnboardingView[]): [string, OnboardingView[]][] {
  const by = new Map<string, OnboardingView[]>();
  for (const i of items) by.set(i.category, [...(by.get(i.category) ?? []), i]);
  return [...by];
}

export function ClientOnboarding({ items, canMark }: { items: OnboardingView[]; canMark: boolean }) {
  return (
    <div className="mt-6 flex flex-col gap-5">
      {groups(items).map(([category, rows]) => (
        <section key={category} className="rounded-2xl border border-line bg-white ring-soft">
          <h2 className="border-b border-line px-5 py-3 text-sm font-bold text-ink">{category}</h2>
          <ul className="divide-y divide-line">{rows.map((i) => <ClientRow key={i.id} i={i} canMark={canMark} />)}</ul>
        </section>
      ))}
    </div>
  );
}

function ClientRow({ i, canMark }: { i: OnboardingView; canMark: boolean }) {
  const { pending, error, run } = useRun();
  const done = i.status !== "requested";
  const mine = canMark && i.owner === "client" && (i.status === "requested" || i.canUndo);
  return (
    <li className="px-5 py-3">
      <label className={`flex items-start gap-3 ${mine ? "cursor-pointer" : ""}`}>
        {i.owner === "client" ? (
          <input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0 accent-brand-700" checked={done} disabled={!mine || pending}
            onChange={(e) => { const next = e.target.checked; run(() => clientMarkOnboarding(i.id, next)); }} />
        ) : null}
        <span className={`min-w-0 flex-1 text-sm ${done ? "text-muted line-through" : "text-ink"}`}>{i.item}</span>
        <span className="flex shrink-0 flex-col items-end gap-1 text-xs">
          {i.owner === "gbtn" ? <Badge tone={done ? "green" : "blue"}>{done ? "Done" : "GBTN is on it"}</Badge> : i.status === "waived" ? <Badge>Not needed</Badge> : null}
          {!done && i.dueLabel ? <span className={i.late ? "font-semibold text-loss" : "text-muted"}>{i.late ? `Late, ${i.dueLabel.replace("Due", "due")}` : i.dueLabel}</span> : null}
        </span>
      </label>
      {error ? <div className="mt-2"><ErrorText>{error}</ErrorText></div> : null}
    </li>
  );
}

export function StaffOnboarding({ clientId, items }: { clientId: string; items: OnboardingView[] }) {
  const { pending, error, run } = useRun();
  const [adding, setAdding] = useState(false);
  const blank = { category: "", item: "", owner: "client" as "client" | "gbtn", due_on: "" };
  const [f, setF] = useState(blank);
  const cats = [...new Set(items.map((i) => i.category))];
  return (
    <div>
      {items.length === 0 ? (
        <div className="px-5 py-6 text-center">
          <p className="mb-3 text-sm text-muted">No onboarding list yet.</p>
          <Button size="sm" disabled={pending} onClick={() => run(() => startOnboardingAction(clientId))}>{pending ? "Adding…" : "Start with the standard list"}</Button>
        </div>
      ) : groups(items).map(([category, rows]) => (
        <div key={category}>
          <h3 className="bg-paper-soft px-5 py-2 text-xs font-semibold text-muted">{category}</h3>
          <ul className="divide-y divide-line">{rows.map((i) => <StaffRow key={i.id} i={i} />)}</ul>
        </div>
      ))}
      <div className="border-t border-line px-5 py-3">
        {adding ? (
          <form className="flex flex-col gap-3" onSubmit={(e) => {
            e.preventDefault();
            run(() => addOnboardingItem(clientId, { ...f, due_on: f.due_on || null }), () => { setF({ ...blank, category: f.category }); setAdding(false); });
          }}>
            <Field label="What's needed"><TextInput required value={f.item} onChange={(e) => setF((s) => ({ ...s, item: e.target.value }))} /></Field>
            <div className="grid gap-3 sm:grid-cols-3">
              <Field label="Group">
                <TextInput required list="onboarding-groups" value={f.category} onChange={(e) => setF((s) => ({ ...s, category: e.target.value }))} />
              </Field>
              <datalist id="onboarding-groups">{cats.map((c) => <option key={c} value={c} />)}</datalist>
              <Field label="Who does it">
                <Select value={f.owner} onChange={(e) => setF((s) => ({ ...s, owner: e.target.value as "client" | "gbtn" }))}>
                  <option value="client">Client</option><option value="gbtn">GBTN</option>
                </Select>
              </Field>
              <Field label="Due"><TextInput type="date" value={f.due_on} onChange={(e) => setF((s) => ({ ...s, due_on: e.target.value }))} /></Field>
            </div>
            <div className="flex gap-2">
              <Button size="sm" type="submit" disabled={pending}>Add item</Button>
              <Button size="sm" type="button" variant="ghost" onClick={() => setAdding(false)}>Close</Button>
            </div>
          </form>
        ) : <Button size="sm" variant="secondary" onClick={() => setAdding(true)}>Add an item</Button>}
        {error ? <div className="mt-2"><ErrorText>{error}</ErrorText></div> : null}
      </div>
    </div>
  );
}

function StaffRow({ i }: { i: OnboardingView }) {
  const { pending, error, run } = useRun();
  const [sure, setSure] = useState(false);
  return (
    <li className={`px-5 py-2 ${pending ? "opacity-50" : ""}`}>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
      <p className={`min-w-40 flex-1 text-sm ${i.status === "requested" ? "text-ink" : "text-muted line-through"}`}>{i.item}</p>
      <div className="flex flex-wrap items-center gap-2">
        <Select aria-label="Status" className="!w-auto !py-1 !text-xs" disabled={pending} value={i.status}
          onChange={(e) => { const status = e.target.value as OnboardingView["status"]; run(() => setOnboardingItem(i.id, { status })); }}>
          <option value="requested">Open</option><option value="received">Done</option><option value="waived">Not needed</option>
        </Select>
        <Select aria-label="Who does it" className="!w-auto !py-1 !text-xs" disabled={pending} value={i.owner}
          onChange={(e) => { const owner = e.target.value as "client" | "gbtn"; run(() => setOnboardingItem(i.id, { owner })); }}>
          <option value="client">Client</option><option value="gbtn">GBTN</option>
        </Select>
        <TextInput key={i.dueOn ?? ""} aria-label="Due" type="date" className="!w-auto !py-1 !text-xs" disabled={pending} defaultValue={i.dueOn ?? ""}
          onBlur={(e) => { const v = e.target.value || null; if (v !== i.dueOn) run(() => setOnboardingItem(i.id, { due_on: v })); }} />
        {i.late && i.status === "requested" ? <Badge tone="red">Late</Badge> : null}
        <Button size="sm" variant="ghost" disabled={pending} onClick={() => (sure ? run(() => deleteOnboardingItem(i.id)) : setSure(true))}>{sure ? "Yes, remove" : "Remove"}</Button>
      </div>
      </div>
      {error ? <div className="mt-2"><ErrorText>{error}</ErrorText></div> : null}
    </li>
  );
}
