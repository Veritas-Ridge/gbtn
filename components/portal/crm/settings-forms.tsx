"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Badge, Button, ErrorText, Field, TextInput } from "./ui";
import { saveTwilioConfig, saveCallRailConfig, saveMicrosoftConfig } from "@/lib/crm/settings-actions";

export function TwilioForm({ configured }: { configured: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  const [msg, setMsg] = useState("");
  const [f, setF] = useState({ accountSid: "", authToken: "", fromNumber: "", messagingServiceSid: "" });
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((s) => ({ ...s, [k]: e.target.value }));

  function submit() {
    setError("");
    setMsg("");
    start(async () => {
      const res = await saveTwilioConfig(f);
      if (!res.ok) return setError(res.error);
      setMsg("Twilio credentials saved.");
      setF({ accountSid: "", authToken: "", fromNumber: "", messagingServiceSid: "" });
      router.refresh();
    });
  }

  return (
    <div className="rounded-2xl border border-line bg-white p-6 ring-soft">
      <div className="flex items-center justify-between">
        <h2 className="text-base font-bold text-ink">Twilio (SMS & Voice)</h2>
        <Badge tone={configured ? "green" : "neutral"}>{configured ? "Connected" : "Not configured"}</Badge>
      </div>
      <p className="mt-1 mb-4 text-sm text-muted">
        Stored encrypted in Vault. Leave a field blank to keep its current value.
      </p>
      <div className="flex flex-col gap-3">
        <Field label="Account SID">
          <TextInput value={f.accountSid} onChange={set("accountSid")} placeholder="AC…" />
        </Field>
        <Field label="Auth Token">
          <TextInput type="password" value={f.authToken} onChange={set("authToken")} placeholder="••••••••" />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="From number (E.164)">
            <TextInput value={f.fromNumber} onChange={set("fromNumber")} placeholder="+18885551234" />
          </Field>
          <Field label="Messaging Service SID" hint="optional; preferred over From">
            <TextInput value={f.messagingServiceSid} onChange={set("messagingServiceSid")} placeholder="MG…" />
          </Field>
        </div>
        <ErrorText>{error}</ErrorText>
        {msg ? <p className="rounded-lg bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-700">{msg}</p> : null}
        <div className="flex justify-end">
          <Button onClick={submit} disabled={pending}>
            {pending ? "Saving…" : "Save Twilio"}
          </Button>
        </div>
      </div>
    </div>
  );
}

export function CallRailForm({ configured }: { configured: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  const [msg, setMsg] = useState("");
  const [f, setF] = useState({ apiKey: "", accountId: "" });
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((s) => ({ ...s, [k]: e.target.value }));

  function submit() {
    setError("");
    setMsg("");
    start(async () => {
      const res = await saveCallRailConfig(f);
      if (!res.ok) return setError(res.error);
      setMsg("CallRail credentials saved.");
      setF({ apiKey: "", accountId: "" });
      router.refresh();
    });
  }

  return (
    <div className="rounded-2xl border border-line bg-white p-6 ring-soft">
      <div className="flex items-center justify-between">
        <h2 className="text-base font-bold text-ink">CallRail (call logging)</h2>
        <Badge tone={configured ? "green" : "neutral"}>{configured ? "Connected" : "Not configured"}</Badge>
      </div>
      <p className="mt-1 mb-4 text-sm text-muted">Used to pull calls into contact timelines.</p>
      <div className="flex flex-col gap-3">
        <Field label="API key">
          <TextInput type="password" value={f.apiKey} onChange={set("apiKey")} placeholder="••••••••" />
        </Field>
        <Field label="Account ID">
          <TextInput value={f.accountId} onChange={set("accountId")} placeholder="ACC…" />
        </Field>
        <ErrorText>{error}</ErrorText>
        {msg ? <p className="rounded-lg bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-700">{msg}</p> : null}
        <div className="flex justify-end">
          <Button onClick={submit} disabled={pending}>
            {pending ? "Saving…" : "Save CallRail"}
          </Button>
        </div>
      </div>
    </div>
  );
}

export function MicrosoftForm({ configured, redirectUri }: { configured: boolean; redirectUri: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  const [msg, setMsg] = useState("");
  const empty = { clientId: "", tenantId: "", clientSecret: "" };
  const [f, setF] = useState(empty);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((s) => ({ ...s, [k]: e.target.value }));

  function submit() {
    setError("");
    setMsg("");
    start(async () => {
      const res = await saveMicrosoftConfig(f);
      if (!res.ok) return setError(res.error);
      setMsg("Saved. Each person can now connect their own email from the Today page.");
      setF(empty);
      router.refresh();
    });
  }

  return (
    <div className="rounded-2xl border border-line bg-white p-6 ring-soft">
      <div className="flex items-center justify-between">
        <h2 className="text-base font-bold text-ink">Microsoft 365 (email and calendar)</h2>
        <Badge tone={configured ? "green" : "neutral"}>{configured ? "Set up" : "Not set up"}</Badge>
      </div>
      <p className="mt-1 text-sm text-muted">
        Read only. Acquire keeps the subject, time and direction of email with people in your contacts, never the message itself.
      </p>
      <details className="mt-3 text-sm text-muted">
        <summary className="cursor-pointer font-semibold text-ink">How to set it up</summary>
        <ol className="mt-2 flex list-decimal flex-col gap-1.5 pl-5">
          <li>Open entra.microsoft.com, then App registrations, then New registration. Name it GBTN Acquire and choose this organization only.</li>
          <li>
            Set the redirect address type to Web and paste this:
            <code className="mt-1 block overflow-x-auto rounded-lg bg-paper-soft px-3 py-2 text-xs text-ink">{redirectUri}</code>
          </li>
          <li>Under API permissions, add these Microsoft Graph delegated permissions: User.Read, Mail.ReadBasic, Calendars.ReadBasic, offline_access, openid.</li>
          <li>Under Certificates and secrets, add a client secret and copy its Value.</li>
          <li>From the Overview page, copy the application ID and the directory ID.</li>
        </ol>
      </details>
      <div className="mt-4 flex flex-col gap-3">
        <Field label="Application (client) ID"><TextInput value={f.clientId} onChange={set("clientId")} autoComplete="off" /></Field>
        <Field label="Directory (tenant) ID"><TextInput value={f.tenantId} onChange={set("tenantId")} autoComplete="off" /></Field>
        <Field label="Client secret value" hint={configured ? "Leave a field blank to keep what's saved." : undefined}>
          <TextInput type="password" value={f.clientSecret} onChange={set("clientSecret")} autoComplete="off" />
        </Field>
        <ErrorText>{error}</ErrorText>
        {msg ? <p className="rounded-lg bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-700" role="status">{msg}</p> : null}
        <div className="flex justify-end">
          <Button onClick={submit} disabled={pending}>{pending ? "Saving…" : "Save Microsoft"}</Button>
        </div>
      </div>
    </div>
  );
}
