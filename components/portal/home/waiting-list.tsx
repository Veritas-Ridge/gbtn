"use client";

import { unstable_rethrow, useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { clientMarkOnboarding } from "@/lib/engagements/onboarding-actions";

type Item = { id: string; item: string; category: string };

/** What the client owes, ticked off right on Home. The last tick can be taken back. */
export function WaitingList({ items }: { items: Item[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [done, setDone] = useState<Item | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");

  function mark(i: Item, to: boolean) {
    setError("");
    setBusy(i.id);
    start(async () => {
      try {
        const res = await clientMarkOnboarding(i.id, to);
        if (!res.ok) return setError(res.error);
        setDone(to ? i : null);
        router.refresh();
      } catch (e) {
        unstable_rethrow(e);
        setError("That didn't save. Check your connection and try again.");
      }
    });
  }

  return (
    <>
      <ul className="divide-y divide-line border-t border-line">
        {items.filter((i) => i.id !== done?.id).map((i) => (
          <li key={i.id}>
            <label className="flex min-h-12 cursor-pointer items-center gap-3 py-2">
              <input
                type="checkbox"
                checked={pending && busy === i.id}
                disabled={pending}
                onChange={() => mark(i, true)}
                className="h-5 w-5 shrink-0 accent-brand-700"
              />
              <span className="min-w-0 flex-1 text-[15px] font-medium text-ink">{i.item}</span>
              {i.category ? <span className="text-xs text-caption">{i.category}</span> : null}
            </label>
          </li>
        ))}
      </ul>
      <p role="status" className={done ? "flex items-center justify-between gap-3 border-t border-line py-2 text-sm text-muted" : "sr-only"}>
        {done ? (
          <>
            <span className="min-w-0 truncate">Done: {done.item}</span>
            <button type="button" disabled={pending} onClick={() => mark(done, false)} className="btn btn-sm btn-quiet">Undo</button>
          </>
        ) : null}
      </p>
      {error ? <p role="alert" className="mt-1 rounded-lg bg-loss-tint px-3 py-2 text-sm font-medium text-loss">{error}</p> : null}
    </>
  );
}
