"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { cancelPortalInvite, invitePortalUser } from "@/lib/portal-invites/actions";
import type { InviteResult, PendingInvite, PortalLogin } from "@/lib/portal-invites/service";
import { CLIENT_ROLES, ROLE_LABEL, type ClientRole } from "@/lib/permissions";
import { Badge, Button, ErrorText, Field, Select, TextInput } from "./ui";

const ROLE_HELP: Record<ClientRole, string> = {
  admin: "Sees everything and can manage their company's logins.",
  finance: "Sees everything, including the numbers.",
  ops: "Sees operations and documents. No numbers.",
  marketing: "Sees marketing, operations and documents. No numbers.",
};
type Person = { id: string; name: string; email: string };

export function ClientAccess({ companyId, logins, invites, people }: { companyId: string; logins: PortalLogin[]; invites: PendingInvite[]; people: Person[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  const [result, setResult] = useState<InviteResult | null>(null);
  const [open, setOpen] = useState(false);
  const taken = new Set([...logins, ...invites].map((x) => x.email.toLowerCase()));
  const free = people.filter((p) => p.email && !taken.has(p.email.toLowerCase()));
  const blank = { contactId: free[0]?.id ?? "", fullName: free[0]?.name ?? "", email: free[0]?.email ?? "", role: "finance" as ClientRole };
  const [f, setF] = useState(blank);

  const send = (input: typeof f) => {
    setError(""); setResult(null);
    start(async () => {
      const res = await invitePortalUser({ companyId, contactId: input.contactId || null, fullName: input.fullName, email: input.email, role: input.role });
      if (!res.ok) return setError(res.error);
      setResult(res.data ?? null);
      setOpen(false);
      router.refresh();
    });
  };

  return (
    <div className="flex flex-col gap-3">
      {logins.length + invites.length === 0 ? <p className="text-sm text-muted">Nobody here can sign in yet.</p> : (
        <ul className="flex flex-col gap-3">
          {logins.map((l) => (
            <li key={l.userId} className="text-sm">
              <span className="font-semibold text-ink">{l.name}</span> <Badge>{ROLE_LABEL[l.role]}</Badge>
              <span className="block break-words text-xs text-muted">{l.email}. {l.lastSignIn ? "Has signed in." : "Hasn't signed in yet."}</span>
            </li>
          ))}
          {invites.map((i) => (
            <li key={i.id} className="text-sm">
              <span className="font-semibold text-ink">{i.name}</span> <Badge tone={i.expired ? "red" : "amber"}>{i.expired ? "Invite expired" : "Invited"}</Badge>
              <span className="block break-words text-xs text-muted">{i.email}</span>
              <span className="mt-1.5 flex gap-2">
                <Button size="sm" variant="secondary" disabled={pending}
                  onClick={() => send({ contactId: people.find((p) => p.email.toLowerCase() === i.email)?.id ?? "", fullName: i.name, email: i.email, role: i.role })}>Send again</Button>
                <Button size="sm" variant="ghost" disabled={pending} onClick={() => start(async () => {
                  setError("");
                  const res = await cancelPortalInvite(i.id, companyId);
                  if (!res.ok) return setError(res.error);
                  router.refresh();
                })}>Cancel invite</Button>
              </span>
            </li>
          ))}
        </ul>
      )}

      {result?.kind === "added" ? <p className="text-xs text-muted" role="status">They already had a login, so this company was added to it.</p> : null}
      {result?.kind === "invited" ? (
        <div className="rounded-xl bg-paper-soft p-3 text-xs text-muted" role="status">
          <p>{result.emailed ? "Invite emailed. You can also share this private link yourself:" : "The email didn't go out. Share this private link with them yourself:"}</p>
          <input readOnly value={result.url} onFocus={(e) => e.target.select()} aria-label="Invite link" className="mt-1.5 w-full rounded-lg border border-line bg-white px-2 py-1.5 text-ink" />
        </div>
      ) : null}

      {open ? (
        <form className="flex flex-col gap-3 border-t border-line pt-3" onSubmit={(e) => { e.preventDefault(); send(f); }}>
          {free.length ? (
            <Field label="Person">
              <Select value={f.contactId} onChange={(e) => {
                const p = free.find((x) => x.id === e.target.value);
                setF((s) => ({ ...s, contactId: p?.id ?? "", fullName: p?.name ?? "", email: p?.email ?? "" }));
              }}>
                {free.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                <option value="">Someone else</option>
              </Select>
            </Field>
          ) : null}
          <Field label="Name"><TextInput required value={f.fullName} onChange={(e) => setF((s) => ({ ...s, fullName: e.target.value }))} /></Field>
          <Field label="Email"><TextInput required type="email" value={f.email} onChange={(e) => setF((s) => ({ ...s, email: e.target.value }))} /></Field>
          <Field label="What they can see" hint={ROLE_HELP[f.role]}>
            <Select value={f.role} onChange={(e) => setF((s) => ({ ...s, role: e.target.value as ClientRole }))}>
              {CLIENT_ROLES.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
            </Select>
          </Field>
          <div className="flex gap-2">
            <Button size="sm" type="submit" disabled={pending}>{pending ? "Sending…" : "Send invite"}</Button>
            <Button size="sm" type="button" variant="ghost" onClick={() => setOpen(false)}>Close</Button>
          </div>
        </form>
      ) : (
        <div><Button size="sm" onClick={() => { setF(blank); setError(""); setOpen(true); }}>Invite someone</Button></div>
      )}
      <ErrorText>{error}</ErrorText>
    </div>
  );
}
