"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { useAsk } from "@/components/portal/ask";
import { Button, ErrorText, Field, Modal, Select, TextInput } from "@/components/portal/crm/ui";
import {
  cancelMeetingAction,
  deleteRecordAction,
  newMeetingAction,
  setAllowanceAction,
  writeNotesAction,
} from "@/lib/meetings/actions";

/** A time in the reader's own time zone. The server doesn't know which that is. */
export function When({ iso }: { iso: string }) {
  const [text, setText] = useState("");
  useEffect(() => {
    setText(new Date(iso).toLocaleString("en-US", { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short" }));
  }, [iso]);
  return <time dateTime={iso}>{text || "\u00a0"}</time>;
}

export function CopyLink({ url, label = "Copy link" }: { url: string; label?: string }) {
  const [done, setDone] = useState(false);
  const ask = useAsk();
  return (
    <Button
      variant="secondary"
      size="sm"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(url);
          setDone(true);
          setTimeout(() => setDone(false), 2000);
        } catch {
          await ask.confirm({ title: "Copy this link", body: url, action: "Done" });
        }
      }}
    >
      <span aria-live="polite">{done ? "Copied" : label}</span>
    </Button>
  );
}

/** Start one now, or set one up for later. clientId is null for GBTN's own. */
export function NewMeeting({ clientId }: { clientId: string | null }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  const blank = { title: "", when: "", minutes: "45", guestEmail: "", notes: true };
  const [f, setF] = useState(blank);

  function startNow() {
    setError("");
    start(async () => {
      const res = await newMeetingAction({ clientId, title: "Open meeting", startsAt: new Date().toISOString(), minutes: 60, notes: true });
      if (!res.ok) return setError(res.error);
      router.push(`/meet/${res.data!.code}`);
    });
  }

  function schedule() {
    setError("");
    const at = new Date(f.when);
    if (Number.isNaN(at.getTime())) return setError("Pick a date and time.");
    start(async () => {
      const res = await newMeetingAction({
        clientId,
        title: f.title,
        startsAt: at.toISOString(),
        minutes: Number(f.minutes),
        notes: f.notes,
        guestEmail: f.guestEmail,
      });
      if (!res.ok) return setError(res.error);
      setOpen(false);
      setF(blank);
      router.refresh();
    });
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" onClick={() => { setError(""); setOpen(true); }}>Schedule</Button>
        <Button onClick={startNow} disabled={pending}>Start a meeting</Button>
      </div>
      {open ? null : <ErrorText>{error}</ErrorText>}
      <Modal open={open} onClose={() => setOpen(false)} title="Schedule a meeting">
        <form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); schedule(); }}>
          <Field label="Name">
            <TextInput value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} maxLength={160} required />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Starts">
              <TextInput type="datetime-local" value={f.when} onChange={(e) => setF({ ...f, when: e.target.value })} required />
            </Field>
            <Field label="Length">
              <Select value={f.minutes} onChange={(e) => setF({ ...f, minutes: e.target.value })}>
                {[15, 30, 45, 60, 90, 120].map((m) => <option key={m} value={m}>{m} minutes</option>)}
              </Select>
            </Field>
          </div>
          {clientId ? null : (
            <Field label="Contact's email (optional)" hint="Puts the notes on their timeline. No email is sent.">
              <TextInput type="email" value={f.guestEmail} onChange={(e) => setF({ ...f, guestEmail: e.target.value })} />
            </Field>
          )}
          <label className="flex items-center gap-2.5 text-sm text-ink">
            <input type="checkbox" checked={f.notes} onChange={(e) => setF({ ...f, notes: e.target.checked })} className="h-4 w-4 accent-ink" />
            Take notes, if everyone agrees
          </label>
          <ErrorText>{error}</ErrorText>
          <Button type="submit" disabled={pending}>{pending ? "Saving" : "Schedule meeting"}</Button>
        </form>
      </Modal>
    </div>
  );
}

export function MeetingActions({ id, canCancel, canWrite, canDelete }: { id: string; canCancel: boolean; canWrite: boolean; canDelete: boolean }) {
  const router = useRouter();
  const ask = useAsk();
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  const go = (fn: () => Promise<{ ok: true } | { ok: false; error: string }>) => {
    setError("");
    start(async () => {
      const res = await fn();
      if (!res.ok) setError(res.error);
      router.refresh();
    });
  };
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-2">
        {canWrite ? <Button variant="secondary" size="sm" disabled={pending} onClick={() => go(() => writeNotesAction(id))}>{pending ? "Working" : "Write the notes"}</Button> : null}
        {canCancel ? (
          <Button
            variant="danger"
            size="sm"
            disabled={pending}
            onClick={async () => {
              if (await ask.confirm({ title: "Cancel this meeting?", body: "The link stops working. Nobody is told, so let your guests know.", action: "Cancel meeting", danger: true })) go(() => cancelMeetingAction(id));
            }}
          >
            Cancel meeting
          </Button>
        ) : null}
        {canDelete ? (
          <Button
            variant="danger"
            size="sm"
            disabled={pending}
            onClick={async () => {
              if (await ask.confirm({ title: "Delete the notes and transcript?", body: "They can't be brought back. The meeting stays on your list.", action: "Delete them", danger: true })) go(() => deleteRecordAction(id));
            }}
          >
            Delete notes and transcript
          </Button>
        ) : null}
      </div>
      <ErrorText>{error}</ErrorText>
    </div>
  );
}

/** GBTN admins only. */
export function AllowanceForm({ clientId, minutes }: { clientId: string; minutes: number }) {
  const router = useRouter();
  const ask = useAsk();
  const [error, setError] = useState("");
  return (
    <div className="flex items-center gap-2">
      <Button
        variant="ghost"
        size="sm"
        onClick={async () => {
          setError("");
          const v = await ask.text({ title: "Minutes a month", body: `Now ${minutes.toLocaleString("en-US")}. An hour with three people uses 180. Enter 0 to switch meetings off.`, label: "Minutes", action: "Save" });
          if (v === null) return;
          const res = await setAllowanceAction(clientId, Number(v));
          if (!res.ok) setError(res.error);
          router.refresh();
        }}
      >
        Change
      </Button>
      <ErrorText>{error}</ErrorText>
    </div>
  );
}
