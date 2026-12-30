"use client";

import { startTransition, useActionState, useState, type FormEvent } from "react";
import { finishAction, passwordAction, signupAction, type ConnectState } from "@/app/connect/crm/actions";
import { Button, ErrorText, Field, Select, TextInput } from "./crm/ui";

/**
 * Send a form without React's reset afterwards. The reset would put a menu back
 * to its first choice, so an error could leave the wrong workspace picked.
 */
export const keep = (action: (f: FormData) => void) => (e: FormEvent<HTMLFormElement>) => {
  e.preventDefault();
  const data = new FormData(e.currentTarget);
  startTransition(() => action(data));
};

export function SignupForm() {
  const [state, action, pending] = useActionState<ConnectState, FormData>(signupAction, {});
  return (
    <form onSubmit={keep(action)} className="flex flex-col gap-4">
      <Field label="Your name"><TextInput name="name" required autoComplete="name" maxLength={120} /></Field>
      <Field label="Company"><TextInput name="company" required autoComplete="organization" maxLength={120} /></Field>
      <Field label="Work email"><TextInput name="email" required type="email" autoComplete="email" maxLength={200} /></Field>
      <ErrorText>{state.error}</ErrorText>
      {state.ok ? (
        <p role="status" className="rounded-xl border border-profit/30 bg-profit-tint px-4 py-3 text-sm text-profit">
          Check {state.email}. Open the link to choose a password, then come back to this page.
        </p>
      ) : null}
      <Button type="submit" variant={state.ok ? "secondary" : "primary"} disabled={pending}>{pending ? "Sending…" : state.ok ? "Send it again" : "Create my login"}</Button>
    </form>
  );
}

export function PasswordForm({ token, email }: { token: string; email: string }) {
  const [state, action, pending] = useActionState<ConnectState, FormData>(passwordAction.bind(null, token), {});
  return (
    <form onSubmit={keep(action)} className="flex flex-col gap-4">
      {/* Lets password managers save the login against the right address. */}
      <input type="email" name="username" autoComplete="username" value={email} readOnly hidden />
      <Field label="Password" hint="At least 8 characters."><TextInput name="password" type="password" autoComplete="new-password" minLength={8} maxLength={72} required /></Field>
      <Field label="Password again"><TextInput name="confirm" type="password" autoComplete="new-password" minLength={8} maxLength={72} required /></Field>
      <ErrorText>{state.error}</ErrorText>
      <Button type="submit" disabled={pending}>{pending ? "Setting up…" : "Confirm and continue"}</Button>
    </form>
  );
}

/** Nothing is chosen for them when there's more than one place it could go. */
export function FinishForm({ workspaces, company }: { workspaces: { id: string; name: string }[]; company: string }) {
  const [state, action, pending] = useActionState<ConnectState, FormData>(finishAction, {});
  const [choice, setChoice] = useState(workspaces.length === 0 ? "new" : workspaces.length === 1 ? workspaces[0].id : "");
  return (
    <form onSubmit={keep(action)} className="flex flex-col gap-4">
      {workspaces.length ? (
        <Field label="Add it to">
          <Select name="workspace" value={choice} onChange={(e) => setChoice(e.target.value)} required>
            {workspaces.length > 1 ? <option value="" disabled>Choose a workspace</option> : null}
            {workspaces.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
            <option value="new">A new workspace</option>
          </Select>
        </Field>
      ) : (
        <input type="hidden" name="workspace" value="new" />
      )}
      {choice === "new" ? (
        <Field label="Company"><TextInput name="company" defaultValue={company} maxLength={120} required /></Field>
      ) : null}
      <ErrorText>{state.error}</ErrorText>
      <Button type="submit" disabled={pending || !choice}>{pending ? "Connecting and reading…" : "Yes, connect it"}</Button>
      {pending ? <p role="status" className="text-sm text-muted">The first read can take a minute or two. Keep this page open.</p> : null}
    </form>
  );
}
