"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { setTaskStatus } from "@/lib/crm/actions";
import { junkLead, keepLead } from "@/lib/crm/lead-actions";
import { disconnectMyMail, readMyMailNow } from "@/lib/crm/mail/actions";
import type { ActionResult } from "@/lib/crm/types";
import { Button, ErrorText } from "./ui";

export type RowData = {
  title: string; detail: string; href: string | null; when: string | null; tone: "late" | "soon" | "calm";
  action?: { kind: "task"; taskId: string } | { kind: "lead"; contactId: string };
};
const TONE = { late: "bg-red-50 text-red-700", soon: "bg-amber-50 text-amber-800", calm: "text-muted" };

export function TodayRow({ item }: { item: RowData }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  const run = (fn: () => Promise<ActionResult>) => {
    setError("");
    start(async () => {
      const res = await fn();
      if (!res.ok) return setError(res.error);
      router.refresh();
    });
  };
  const a = item.action;
  return (
    <li className={`px-5 py-3 ${pending ? "opacity-50" : ""}`} aria-busy={pending}>
      <div className="flex items-start gap-3">
        {a?.kind === "task" ? (
          <input
            type="checkbox" checked={pending} disabled={pending} aria-label={`Mark done: ${item.title}`}
            onChange={() => run(() => setTaskStatus(a.taskId, "done"))} className="mt-1 h-4 w-4 shrink-0 accent-brand-700"
          />
        ) : null}
        <div className="min-w-0 flex-1">
          {item.href ? (
            <Link href={item.href} className="text-sm font-semibold text-ink hover:text-brand-700">{item.title}</Link>
          ) : (
            <span className="text-sm font-semibold text-ink">{item.title}</span>
          )}
          {item.detail ? <p className="mt-0.5 break-words text-sm text-muted">{item.detail}</p> : null}
          {a?.kind === "lead" ? (
            <div className="mt-2 flex gap-2">
              <Button size="sm" variant="secondary" disabled={pending} onClick={() => run(() => keepLead(a.contactId))}>Real lead</Button>
              <Button size="sm" variant="ghost" disabled={pending} onClick={() => run(() => junkLead(a.contactId))}>Junk</Button>
            </div>
          ) : null}
        </div>
        {item.when ? <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-semibold ${TONE[item.tone]}`}>{item.when}</span> : null}
      </div>
      {error ? <div className="mt-2"><ErrorText>{error}</ErrorText></div> : null}
    </li>
  );
}

export function MailboxCard({ configured, isAdmin, connection, lastRead }: {
  configured: boolean; isAdmin: boolean; lastRead: string | null;
  connection: { email: string; lastError: string | null; needsReconnect: boolean } | null;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  const [msg, setMsg] = useState("");
  const [sure, setSure] = useState(false);
  const connect = "inline-flex rounded-xl bg-ink px-3 py-1.5 text-xs font-semibold text-white hover:bg-ink/90";

  return (
    <section className="rounded-2xl border border-line bg-white p-5 ring-soft">
      <h2 className="text-sm font-bold text-ink">Your email and calendar</h2>
      {!connection ? (
        configured ? (
          <>
            <p className="mb-3 mt-1 text-sm text-muted">
              Connect Outlook so email and meetings with your contacts show up in their history. Subjects and times only, never the message.
            </p>
            <a href="/api/crm/mail/connect" className={connect}>Connect Outlook</a>
          </>
        ) : (
          <p className="mt-1 text-sm text-muted">
            Not set up yet.{" "}
            {isAdmin ? <Link href="/portal/crm/settings" className="font-semibold text-brand-700 hover:underline">Set it up in Settings</Link> : "Ask an admin to set it up in Settings."}
          </p>
        )
      ) : (
        <>
          <p className="mt-1 break-words text-sm text-muted">{connection.email}</p>
          <p className="mt-0.5 text-xs text-muted">{lastRead ? `Last read ${lastRead}` : "Not read yet"}</p>
          {connection.lastError ? <div className="mt-2"><ErrorText>{connection.lastError}</ErrorText></div> : null}
          <div className="mt-3 flex flex-wrap gap-2">
            {connection.needsReconnect ? <a href="/api/crm/mail/connect" className={connect}>Connect again</a> : (
              <Button size="sm" variant="secondary" disabled={pending} onClick={() => {
                setError(""); setMsg("");
                start(async () => {
                  const res = await readMyMailNow();
                  if (!res.ok) return setError(res.error);
                  setMsg(`Added ${res.data?.emails ?? 0} emails and ${res.data?.meetings ?? 0} meetings.`);
                  router.refresh();
                });
              }}>{pending ? "Working…" : "Read the last 90 days"}</Button>
            )}
            <Button size="sm" variant="ghost" disabled={pending} onClick={() => {
              if (!sure) return setSure(true);
              start(async () => {
                const res = await disconnectMyMail();
                if (!res.ok) return setError(res.error);
                setSure(false);
                router.refresh();
              });
            }}>{sure ? "Yes, disconnect" : "Disconnect"}</Button>
          </div>
          {msg ? <p className="mt-2 text-xs text-muted" role="status">{msg}</p> : null}
        </>
      )}
      {error ? <div className="mt-2"><ErrorText>{error}</ErrorText></div> : null}
    </section>
  );
}
