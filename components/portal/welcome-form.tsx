"use client";

import { useActionState } from "react";
import { acceptInviteAction } from "@/lib/portal-invites/actions";
import { Button, ErrorText, Field, TextInput } from "./crm/ui";

export function WelcomeForm({ token, email }: { token: string; email: string }) {
  const [state, action, pending] = useActionState(acceptInviteAction.bind(null, token), {});
  return (
    <form action={action} className="flex flex-col gap-4">
      {/* Lets password managers save the login against the right address. */}
      <input type="email" name="username" autoComplete="username" value={email} readOnly hidden />
      <Field label="Password" hint="At least 8 characters."><TextInput name="password" type="password" autoComplete="new-password" minLength={8} maxLength={72} required /></Field>
      <Field label="Password again"><TextInput name="confirm" type="password" autoComplete="new-password" minLength={8} maxLength={72} required /></Field>
      <ErrorText>{state.error}</ErrorText>
      <Button type="submit" disabled={pending}>{pending ? "Setting up…" : "Open my portal"}</Button>
    </form>
  );
}
