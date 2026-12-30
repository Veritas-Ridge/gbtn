"use client";

import { useId, useState, type ReactNode } from "react";
import { MAX_NAME } from "@/lib/meetings/types";
import { site } from "@/lib/site";
import { Icon } from "./icons";
import { Level, Video } from "./media";
import type { OpenEntry } from "./meeting-app";
import type { Devices } from "./use-devices";

/** The logo and a white card: everything a person sees before and after a call. */
export function Shell({ children, wide = false }: { children: ReactNode; wide?: boolean }) {
  return (
    <div className="flex min-h-dvh flex-col items-center px-4 py-8 sm:py-12">
      <img src="/brand/lockup/wordmark-cream.png" alt={site.name} className="h-11 w-auto max-w-full object-contain" />
      <main className={`my-auto w-full py-8 ${wide ? "max-w-4xl" : "max-w-md"}`}>
        <div className="rounded-2xl bg-white p-6 text-ink sm:p-8">{children}</div>
      </main>
    </div>
  );
}

export function Message({ title, body, children }: { title: string; body: string; children?: ReactNode }) {
  return (
    <Shell>
      <div role="status" className="text-center">
        <h1 className="text-2xl font-bold tracking-tight">{title}</h1>
        <p className="mt-2 text-muted">{body}</p>
      </div>
      {children ? <div className="mt-6 flex flex-wrap justify-center gap-2">{children}</div> : null}
    </Shell>
  );
}

export function Lobby({ entry, devices: d, busy, error, onJoin }: {
  entry: OpenEntry;
  devices: Devices;
  busy: boolean;
  error: string;
  onJoin: (name: string, consent: boolean) => void;
}) {
  const [name, setName] = useState(entry.myName);
  const [consent, setConsent] = useState<boolean | null>(null);
  const answered = !entry.asksAboutNotes || consent !== null;

  return (
    <Shell wide>
      <h1 className="text-2xl font-bold tracking-tight">{entry.title ?? (entry.hostName ? `Meeting with ${entry.hostName}` : "Join the meeting")}</h1>
      <div className="mt-6 grid gap-8 md:grid-cols-2">
        <div>
          <div className="relative aspect-video overflow-hidden rounded-xl bg-stage text-cream">
            {d.camera && d.cameraOn ? (
              <Video track={d.camera} mirror label="Your camera" />
            ) : (
              <p className="absolute inset-0 grid place-items-center p-6 text-center text-sm">
                {d.ready ? (d.problem.camera ?? "Your camera is off.") : "Starting your camera"}
              </p>
            )}
          </div>
          <div className="mt-3 grid grid-cols-2 gap-2">
            <Toggle on={d.micOn} name="mic" what="Mic" onClick={d.toggleMic} />
            <Toggle on={d.cameraOn} name="camera" what="Camera" onClick={d.toggleCamera} />
          </div>
          <div className="mt-4 flex flex-col gap-3">
            {d.mic && d.micOn ? <Level key={d.chosen.mic} stream={d.mic.mediaStreamTrack} /> : null}
            {d.problem.mic ? <p className="text-sm text-loss">{d.problem.mic}</p> : null}
            <Picker devices={d} kind="mic" input="audioinput" label="Microphone" />
            <Picker devices={d} kind="camera" input="videoinput" label="Camera" />
          </div>
        </div>

        <form
          className="flex flex-col gap-5"
          onSubmit={(e) => {
            e.preventDefault();
            if (name.trim() && answered) onJoin(name.trim(), consent ?? false);
          }}
        >
          <label>
            <span className="field-label">Your name</span>
            <input value={name} onChange={(e) => setName(e.target.value)} maxLength={MAX_NAME} autoComplete="name" required className="field w-full" />
          </label>

          {entry.asksAboutNotes ? (
            <fieldset>
              <legend className="text-sm font-medium">Is it OK to take notes?</legend>
              <p className="mt-1 text-sm text-muted">
                What everyone says is turned into text, and AI writes a summary from it.{" "}
                {entry.clientMeeting
                  ? "The host, their company's admins and GBTN's admins can read both."
                  : "GBTN's team can read the summary. The host and GBTN's admins can read the full text."}{" "}
                No video or sound is kept.
              </p>
              <div className="mt-3 flex flex-col gap-2">
                <Choice checked={consent === true} onPick={() => setConsent(true)}>Yes, that&apos;s fine</Choice>
                <Choice checked={consent === false} onPick={() => setConsent(false)}>No, keep notes off for everyone</Choice>
              </div>
            </fieldset>
          ) : (
            <p className="text-sm text-muted">Nothing is recorded, and no notes are taken.</p>
          )}

          {error ? <p role="alert" className="rounded-lg bg-loss-tint px-3 py-2 text-sm text-loss">{error}</p> : null}
          <button type="submit" disabled={busy || !name.trim() || !answered} className="btn btn-primary">
            {busy ? "Joining" : entry.host ? "Start or join" : "Ask to join"}
          </button>
          {entry.host ? null : <p className="text-sm text-muted">The host will let you in.</p>}
        </form>
      </div>
    </Shell>
  );
}

function Toggle({ on, name, what, onClick }: { on: boolean; name: "mic" | "camera"; what: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="btn btn-secondary">
      <Icon name={on ? name : `${name}Off`} className="h-4 w-4" />
      {what} {on ? "on" : "off"}
    </button>
  );
}

function Choice({ checked, onPick, children }: { checked: boolean; onPick: () => void; children: ReactNode }) {
  return (
    <label className={`flex cursor-pointer items-center gap-3 rounded-xl border px-4 py-2.5 text-sm ${checked ? "border-ink bg-brand-50" : "border-stone"}`}>
      <input type="radio" name="consent" checked={checked} onChange={onPick} className="h-4 w-4 accent-ink" />
      {children}
    </label>
  );
}

function Picker({ devices, kind, input, label }: { devices: Devices; kind: "mic" | "camera"; input: MediaDeviceKind; label: string }) {
  const id = useId();
  const options = devices.list.filter((d) => d.kind === input && d.deviceId);
  if (options.length < 2) return null;
  return (
    <div>
      <label htmlFor={id} className="field-label">{label}</label>
      <select id={id} value={devices.chosen[kind]} onChange={(e) => void devices.choose(kind, e.target.value)} className="field w-full">
        {options.map((o, i) => (
          <option key={o.deviceId} value={o.deviceId}>{o.label || `${label} ${i + 1}`}</option>
        ))}
      </select>
    </div>
  );
}
