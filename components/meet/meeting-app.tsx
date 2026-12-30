"use client";

import { useCallback, useEffect, useState } from "react";
import type { Pass, RoomState } from "@/lib/meetings/types";
import { meet, reason, Refused } from "./api";
import { Lobby, Message } from "./lobby";
import { MeetingRoom } from "./meeting-room";
import { useDevices } from "./use-devices";

export type OpenEntry = {
  state: "open";
  host: boolean;
  title: string | null;
  hostName: string | null;
  myName: string;
  asksAboutNotes: boolean;
  clientMeeting: boolean;
};
export type Entry = { state: "unknown" } | { state: "ended" } | { state: "cancelled" } | OpenEntry;

// Kept for this tab only, so a reload doesn't send a guest back to the waiting
// room. Browsers that block storage just knock again.
const keyFor = (code: string) => `gbtn-meet:${code}`;
function saved(code: string): Pass | null {
  try {
    return JSON.parse(sessionStorage.getItem(keyFor(code)) ?? "null");
  } catch {
    return null;
  }
}
function save(code: string, v: Pass) {
  try {
    sessionStorage.setItem(keyFor(code), JSON.stringify(v));
  } catch {}
}

export function MeetingApp({ code, entry }: { code: string; entry: Entry }) {
  const [pass, setPass] = useState<Pass | null>(null);
  const [state, setState] = useState<RoomState | null>(null);
  const [left, setLeft] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const status = state?.me.status;
  const over = state?.meeting.status === "ended" || state?.meeting.status === "cancelled";
  const out = left || over || status === "denied" || status === "removed";
  const inside = Boolean(pass) && !out && status === "admitted" && state?.meeting.status === "live";
  const devices = useDevices(entry.state === "open" && !out);

  async function joinAs(name: string, consent: boolean) {
    setBusy(true);
    setError("");
    try {
      // The server decides whether an earlier pass still fits this meeting.
      const mine = await meet({ op: "knock", code, name, consent, pass: saved(code) ?? undefined });
      save(code, mine);
      setState(await meet({ op: "state", pass: mine, join: true }));
      setPass(mine);
    } catch (e) {
      setError(reason(e));
    } finally {
      setBusy(false);
    }
  }

  const refresh = useCallback(async () => {
    if (!pass) return;
    try {
      const next = await meet({ op: "state", pass, join: true });
      setState(next);
    } catch (e) {
      // A dropped connection comes back. A refused pass won't.
      if (e instanceof Refused) {
        setError(e.message);
        setPass(null);
        setState(null);
      }
    }
  }, [pass]);

  useEffect(() => {
    if (!pass || out) return;
    const timer = setInterval(() => void refresh(), inside ? 4000 : 2500);
    return () => clearInterval(timer);
  }, [pass, out, inside, refresh]);

  if (entry.state === "unknown") return <Message title="We can't find that meeting" body="Check the link with whoever sent it." />;
  if (entry.state === "ended") return <Message title="This meeting has ended" body="Ask your host for a new link if you need to talk again." />;
  if (entry.state === "cancelled") return <Message title="This meeting was cancelled" body="Ask your host for a new time." />;

  const again = (
    <button type="button" className="btn btn-primary" onClick={() => location.reload()}>
      Join again
    </button>
  );
  if (status === "denied") return <Message title="The host didn't let you in" body="Check with them, then try again.">{again}</Message>;
  if (status === "removed") return <Message title="You were removed from the meeting" body="Only the host can let you back in." />;
  if (over) return <Message title="The meeting has ended" body="Thanks for joining." />;
  if (left) return <Message title="You left the meeting" body="It may still be going.">{again}</Message>;

  if (inside && pass && state) {
    return <MeetingRoom code={code} pass={pass} state={state} devices={devices} refresh={refresh} onLeave={() => setLeft(true)} />;
  }
  if (pass) {
    return (
      <Message title="Waiting for the host" body="They'll let you in soon. Keep this page open.">
        <button type="button" className="btn btn-secondary" onClick={() => setLeft(true)}>
          Leave
        </button>
      </Message>
    );
  }
  return <Lobby entry={entry} devices={devices} busy={busy || !devices.ready} error={error} onJoin={joinAs} />;
}
