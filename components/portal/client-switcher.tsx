"use client";

import { usePathname, useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import type { Client } from "@/lib/types";

// Anyone with access to more than one client (admins, or client users who belong
// to multiple clients) gets a dropdown that re-targets the current page via
// ?client=. A single-client user just sees the client name.
export function ClientSwitcher({
  clients,
  activeClientId,
}: {
  clients: Client[];
  activeClientId: string | null;
  isAdmin?: boolean;
}) {
  const router = useRouter();
  const pathname = usePathname();
  // The page keeps showing the old client until the new one is ready, so name
  // the one on its way.
  const [loading, startTransition] = useTransition();
  const [pickedId, setPickedId] = useState<string | null>(null);

  if (clients.length <= 1) {
    const active =
      clients.find((c) => c.id === activeClientId) ?? clients[0];
    return (
      <div className="rounded-xl border border-line bg-paper-soft px-3 py-2.5">
        <p className="text-[11px] font-medium uppercase tracking-wide text-caption">
          Client
        </p>
        <p className="truncate text-sm font-semibold text-ink">
          {active?.name ?? "None"}
        </p>
      </div>
    );
  }

  return (
    <div>
      <label htmlFor="client-switcher" className="mb-1.5 block text-[11px] font-medium uppercase tracking-wide text-caption">
        Viewing client
      </label>
      <select
        id="client-switcher"
        value={(loading ? pickedId : activeClientId) ?? ""}
        onChange={(e) => {
          const id = e.target.value;
          setPickedId(id);
          startTransition(() => router.push(`${pathname}?client=${id}`));
        }}
        className="w-full rounded-xl border border-line bg-white px-3 py-2.5 text-sm font-medium text-ink focus:border-brand-400 focus:outline-none focus:ring-2 focus:ring-brand-100"
      >
        {clients.map((c) => (
          <option key={c.id} value={c.id}>
            {c.name}
          </option>
        ))}
      </select>
      <p role="status" className={loading ? "mt-1.5 truncate text-sm text-muted" : "sr-only"}>
        {loading ? `Loading ${clients.find((c) => c.id === pickedId)?.name ?? "client"}` : ""}
      </p>
    </div>
  );
}
