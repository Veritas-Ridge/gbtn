"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { formatDate } from "@/lib/format";
import { deleteUploadAction } from "@/app/portal/financials/actions";
import { useAsk } from "@/components/portal/ask";

export type StatementRow = {
  id: string;
  statement_type: string;
  period_label: string;
  created_at: string;
};

export function StatementsList({ statements }: { statements: StatementRow[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  const ask = useAsk();

  if (statements.length === 0) return null;

  async function remove(s: StatementRow) {
    const go = await ask.confirm({
      title: `Delete ${s.period_label}?`,
      body: "The statement and its numbers are removed for everyone. This can't be undone.",
      action: "Delete statement",
      danger: true,
    });
    if (!go) return;
    setError("");
    start(async () => {
      const res = await deleteUploadAction(s.id).catch(() => ({ error: "The connection dropped. Refresh to see if it was deleted." }));
      if (res.error) return setError(res.error);
      router.refresh();
    });
  }

  return (
    <div className="overflow-hidden rounded-2xl border border-line bg-white ring-soft">
      <div className="border-b border-line px-5 py-3.5">
        <h3 className="text-sm font-bold text-ink">Uploaded statements</h3>
      </div>
      {error ? <p className="px-5 pt-3 text-sm text-loss" role="alert">{error}</p> : null}
      <ul className="divide-y divide-line">
        {statements.map((s) => (
          <li key={s.id} className="flex items-center justify-between px-5 py-3">
            <div className="flex items-center gap-3">
              <span className="rounded-full bg-paper-soft px-2.5 py-0.5 text-xs font-semibold uppercase text-muted">
                {s.statement_type === "pl" ? "P&L" : "Balance Sheet"}
              </span>
              <span className="text-sm font-medium text-ink">{s.period_label}</span>
              <span className="text-xs text-caption">{formatDate(s.created_at)}</span>
            </div>
            <button
              onClick={() => remove(s)}
              disabled={pending}
              className="btn btn-sm btn-quiet hover:bg-loss-tint hover:text-loss"
            >
              Delete
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
