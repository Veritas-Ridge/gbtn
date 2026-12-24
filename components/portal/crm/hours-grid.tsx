"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { saveHoursAction } from "@/lib/crm/billing/actions";
import { Button, ErrorText, TextInput } from "./ui";

export function HoursGrid({ month, companies }: { month: string; companies: { id: string; name: string; hours: number }[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const [v, setV] = useState<Record<string, string>>(() => Object.fromEntries(companies.map((c) => [c.id, c.hours ? String(c.hours) : ""])));
  const total = Object.values(v).reduce((n, x) => n + (Number(x) || 0), 0);

  return (
    <form
      className="mt-4 max-w-xl rounded-2xl border border-line bg-white ring-soft"
      onSubmit={(e) => {
        e.preventDefault();
        setError(""); setSaved(false);
        const rows = companies.map((c) => ({ companyId: c.id, hours: v[c.id]?.trim() ? Number(v[c.id]) : 0 }));
        if (rows.some((r) => !Number.isFinite(r.hours) || r.hours < 0)) return setError("Hours need to be numbers.");
        start(async () => {
          const res = await saveHoursAction({ month, rows });
          if (!res.ok) return setError(res.error);
          setSaved(true);
          router.refresh();
        });
      }}
    >
      <ul className="divide-y divide-line">
        {companies.map((c) => (
          <li key={c.id}>
            <label className="flex items-center gap-4 px-5 py-2.5">
              <span className="min-w-0 flex-1 text-sm font-semibold text-ink">{c.name}</span>
              <TextInput
                inputMode="decimal" className="!w-24 text-right tabular-nums" placeholder="0" value={v[c.id] ?? ""}
                onChange={(e) => { setSaved(false); setV((s) => ({ ...s, [c.id]: e.target.value })); }}
              />
            </label>
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap items-center gap-3 border-t border-line px-5 py-3">
        <span className="flex-1 text-sm text-muted">Total <strong className="tabular-nums text-ink">{Math.round(total * 100) / 100}</strong> hours</span>
        {saved ? <span className="text-xs text-muted" role="status">Saved</span> : null}
        <Button type="submit" disabled={pending}>{pending ? "Saving…" : "Save hours"}</Button>
      </div>
      {error ? <div className="px-5 pb-4"><ErrorText>{error}</ErrorText></div> : null}
    </form>
  );
}
