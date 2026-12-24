"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { disconnectFirmAction, linkCustomerAction, refreshBillingAction, saveStaffCostAction } from "@/lib/crm/billing/actions";
import type { ActionResult } from "@/lib/crm/types";
import { Button, ErrorText, Select, TextInput } from "./ui";

function useRun() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  const run = (fn: () => Promise<ActionResult<unknown>>, after?: () => void) => {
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

export function QuickBooksButtons() {
  const { pending, error, run } = useRun();
  const [sure, setSure] = useState(false);
  return (
    <div>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="secondary" disabled={pending} onClick={() => run(refreshBillingAction)}>{pending ? "Working…" : "Update now"}</Button>
        <Button size="sm" variant="ghost" disabled={pending} onClick={() => (sure ? run(disconnectFirmAction, () => setSure(false)) : setSure(true))}>
          {sure ? "Yes, disconnect" : "Disconnect"}
        </Button>
      </div>
      {error ? <div className="mt-2"><ErrorText>{error}</ErrorText></div> : null}
    </div>
  );
}

const IGNORE = "ignore";
export function CustomerLink({ customer, companies }: {
  customer: { customer_id: string; name: string; company_id: string | null; ignored: boolean }; companies: { id: string; name: string }[];
}) {
  const { pending, error, run } = useRun();
  return (
    <li className="px-5 py-3">
      <div className="flex flex-wrap items-center gap-3">
        <span className="min-w-0 flex-1 text-sm font-semibold text-ink">{customer.name}</span>
        <Select
          aria-label={`Company for ${customer.name}`} className="!w-56" disabled={pending} value={customer.ignored ? IGNORE : customer.company_id ?? ""}
          onChange={(e) => {
            const v = e.target.value;
            run(() => linkCustomerAction(customer.customer_id, v && v !== IGNORE ? v : null, v === IGNORE));
          }}
        >
          <option value="">Pick a company</option>
          {companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          <option value={IGNORE}>Not a client, leave out</option>
        </Select>
      </div>
      {error ? <div className="mt-2"><ErrorText>{error}</ErrorText></div> : null}
    </li>
  );
}

export function StaffCost({ person }: { person: { id: string; name: string; hourlyCost: number | null } }) {
  const { pending, error, run } = useRun();
  const saved = person.hourlyCost === null ? "" : String(person.hourlyCost);
  const [v, setV] = useState(saved);
  return (
    <li className="px-5 py-3">
      <form className="flex items-center gap-2" onSubmit={(e) => {
        e.preventDefault();
        run(() => saveStaffCostAction(person.id, v.trim() ? Number(v) : null));
      }}>
        <span className="min-w-0 flex-1 text-sm font-semibold text-ink">{person.name}</span>
        <span className="text-sm text-muted">$</span>
        <TextInput aria-label={`Cost per hour for ${person.name}`} inputMode="decimal" className="!w-24 text-right tabular-nums" value={v} onChange={(e) => setV(e.target.value)} />
        <Button size="sm" variant="secondary" type="submit" disabled={pending || v.trim() === saved}>Save</Button>
      </form>
      {error ? <div className="mt-2"><ErrorText>{error}</ErrorText></div> : null}
    </li>
  );
}
