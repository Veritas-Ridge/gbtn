"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import type { LocalVideoTrack, RemoteVideoTrack } from "twilio-video";
import type { Pass, RoomState, Transcription } from "@/lib/meetings/types";
import { meet, reason } from "./api";
import { Icon, type IconName } from "./icons";
import { Sound, Video } from "./media";
import type { Devices } from "./use-devices";
import { useRoom, type ChatLine } from "./use-room";

const NOTES: Record<Transcription, string> = {
  off: "",
  waiting: "Notes start once someone joins",
  starting: "Notes are starting",
  on: "Taking notes",
  stopping: "Notes are switching off",
  declined: "Notes are off",
  failed: "Notes aren't working",
};

type Tile = {
  id: string;
  name: string;
  track: LocalVideoTrack | RemoteVideoTrack | null;
  muted: boolean;
  me: boolean;
  talking: boolean;
};

export function MeetingRoom({ code, pass, state, devices, refresh, onLeave }: {
  code: string;
  pass: Pass;
  state: RoomState;
  devices: Devices;
  refresh: () => Promise<void>;
  onLeave: () => void;
}) {
  const room = useRoom({ pass, state, devices });
  const [panel, setPanel] = useState<"chat" | "people" | null>(null);
  const [read, setRead] = useState(0);
  const [leaving, setLeaving] = useState(false);
  const [working, setWorking] = useState("");
  const [canShare, setCanShare] = useState(false);
  const { notice, setNotice } = room;

  const host = state.me.role === "host";
  const nameOf = (id: string) => state.people.find((p) => p.id === id)?.name ?? "Someone";
  const unread = panel === "chat" ? 0 : room.chat.length - read;

  // Phones can't share a screen.
  useEffect(() => setCanShare(Boolean(navigator.mediaDevices?.getDisplayMedia)), []);
  useEffect(() => {
    if (panel === "chat") setRead(room.chat.length);
  }, [panel, room.chat.length]);
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(""), 6000);
    return () => clearTimeout(t);
  }, [notice, setNotice]);

  async function act(op: "admit" | "deny" | "remove", person: string) {
    setWorking(person);
    try {
      await meet({ op, pass, person });
    } catch (e) {
      setNotice(reason(e));
    }
    await refresh();
    setWorking("");
  }

  async function endForAll() {
    setWorking("end");
    await room.flush();
    try {
      await meet({ op: "end", pass });
      await refresh();
    } catch (e) {
      setNotice(reason(e));
    }
    setWorking("");
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(`${location.origin}/meet/${code}`);
      setNotice("Link copied.");
    } catch {
      setNotice("Copy the link from your address bar.");
    }
  }

  if (room.phase === "dropped") {
    return (
      <div className="grid min-h-dvh place-items-center p-6 text-center">
        <div role="alert">
          <h1 className="text-2xl font-bold">You lost the connection</h1>
          <p className="mt-2 text-cream/80">Check your internet, or whether the meeting is open in another tab.</p>
          <button type="button" className="btn btn-secondary mt-6" onClick={() => location.reload()}>
            Join again
          </button>
        </div>
      </div>
    );
  }

  const me: Tile = {
    id: pass.person,
    name: "You",
    track: devices.cameraOn ? devices.camera : null,
    muted: !devices.micOn,
    me: true,
    talking: false,
  };
  const others: Tile[] = room.peers.map((p) => ({
    id: p.id,
    name: nameOf(p.id),
    track: p.camera,
    muted: p.muted,
    me: false,
    talking: room.speaker === p.id,
  }));
  const tiles = [...others, me];
  const sharer = room.peers.find((p) => p.screen);
  const shared = sharer?.screen ?? room.myScreen;
  const n = tiles.length;
  const columns = n <= 1 ? "grid-cols-1" : n === 2 ? "grid-cols-1 sm:grid-cols-2" : n <= 4 ? "grid-cols-2" : n <= 9 ? "grid-cols-2 sm:grid-cols-3" : "grid-cols-3 sm:grid-cols-5";
  const notesLive = ["waiting", "starting", "on"].includes(state.meeting.transcription);

  return (
    <div className="flex h-dvh flex-col">
      {room.peers.map((p) => (p.audio ? <Sound key={p.id} track={p.audio} /> : null))}

      <header className="flex items-center justify-between gap-4 px-4 py-3">
        <div className="flex min-w-0 items-center gap-4">
          <img src="/brand/lockup/wordmark-cream.png" alt="" className="-mx-2.5 hidden h-9 w-auto sm:block" />
          <h1 className="truncate text-sm font-semibold">{state.meeting.title}</h1>
        </div>
        <p role="status" className="flex shrink-0 items-center gap-2 text-sm text-cream/80">
          {room.phase === "in" && state.meeting.transcription === "on" ? <span aria-hidden="true" className="h-2 w-2 rounded-full bg-steel-bright" /> : null}
          {room.phase === "in" ? NOTES[state.meeting.transcription] : room.phase === "connecting" ? "Connecting" : "Reconnecting"}
        </p>
      </header>

      <div role="status" className="px-4">
        {notice ? <p className="mb-3 rounded-xl bg-ink px-4 py-2.5 text-sm">{notice}</p> : null}
        {state.waiting.map((w) => (
          <div key={w.id} className="mb-3 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-white px-4 py-3 text-sm text-ink">
            <p>
              <strong className="font-semibold">{w.name}</strong> is waiting.
              {w.declined && notesLive ? " They said no to notes, so letting them in turns notes off for good." : ""}
            </p>
            <div className="flex gap-2">
              <button type="button" disabled={Boolean(working)} className="btn btn-sm btn-secondary" onClick={() => act("deny", w.id)}>Don&apos;t let in</button>
              <button type="button" disabled={Boolean(working)} className="btn btn-sm btn-primary" onClick={() => act("admit", w.id)}>Let in</button>
            </div>
          </div>
        ))}
      </div>

      <div className="flex min-h-0 flex-1 gap-3 px-4">
        <main className={`flex min-w-0 flex-1 gap-3 ${shared ? "flex-col lg:flex-row" : ""}`}>
          {shared ? (
            <div className="relative min-h-0 flex-1 overflow-hidden rounded-xl bg-ink">
              <Video track={shared} whole label={sharer ? `${nameOf(sharer.id)}'s screen` : "Your screen"} />
              <Name>{sharer ? `${nameOf(sharer.id)}'s screen` : "You're sharing your screen"}</Name>
            </div>
          ) : null}
          <div
            className={
              shared
                ? "flex h-24 shrink-0 gap-3 overflow-x-auto lg:h-auto lg:w-52 lg:flex-col lg:overflow-y-auto"
                : `grid flex-1 auto-rows-fr gap-3 ${columns}`
            }
          >
            {tiles.map((t) => (
              <Person key={t.id} tile={t} small={Boolean(shared)} />
            ))}
          </div>
        </main>

        {panel ? (
          <aside aria-label={panel === "chat" ? "Chat" : "People"} className="fixed inset-x-0 bottom-0 top-0 z-10 flex flex-col bg-white text-ink sm:static sm:w-80 sm:shrink-0 sm:rounded-xl">
            <div className="flex items-center justify-between border-b border-line px-4 py-3">
              <h2 className="font-bold">{panel === "chat" ? "Chat" : "People"}</h2>
              <button type="button" aria-label="Close" className="rounded-lg p-1.5 text-muted hover:text-ink" onClick={() => setPanel(null)}>
                <Icon name="close" />
              </button>
            </div>
            {panel === "chat" ? (
              <Chat lines={room.chat} me={pass.person} nameOf={nameOf} onSay={room.say} />
            ) : (
              <ul className="flex-1 divide-y divide-line overflow-y-auto px-4">
                {tiles.map((t) => {
                  const theyHost = state.people.find((p) => p.id === t.id)?.host;
                  return (
                    <li key={t.id} className="flex items-center justify-between gap-2 py-3 text-sm">
                      <span className="min-w-0 truncate">
                        {t.name}
                        {theyHost ? <span className="text-muted"> (host)</span> : null}
                      </span>
                      {host && !t.me ? (
                        <span className="flex shrink-0 gap-1">
                          {t.muted ? null : <button type="button" className="btn btn-sm btn-quiet" onClick={() => room.muteOther(t.id)}>Mute</button>}
                          {theyHost ? null : (
                            <button type="button" disabled={Boolean(working)} className="btn btn-sm btn-danger" onClick={() => act("remove", t.id)}>Remove</button>
                          )}
                        </span>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            )}
          </aside>
        ) : null}
      </div>

      <footer className="flex flex-wrap items-center justify-center gap-2 px-4 py-4">
        <Control icon={devices.micOn ? "mic" : "micOff"} label={devices.micOn ? "Mute" : "Unmute"} off={!devices.micOn} onClick={devices.toggleMic} />
        <Control icon={devices.cameraOn ? "camera" : "cameraOff"} label={devices.cameraOn ? "Stop video" : "Start video"} off={!devices.cameraOn} onClick={devices.toggleCamera} />
        {canShare ? <Control icon="screen" label={room.myScreen ? "Stop sharing" : "Share screen"} pressed={Boolean(room.myScreen)} onClick={room.toggleScreen} /> : null}
        <Control icon="chat" label={unread > 0 ? `Chat (${unread} new)` : "Chat"} pressed={panel === "chat"} onClick={() => setPanel(panel === "chat" ? null : "chat")} />
        <Control icon="people" label={`People (${n})`} pressed={panel === "people"} onClick={() => setPanel(panel === "people" ? null : "people")} />
        {host ? <Control icon="link" label="Copy link" onClick={copyLink} /> : null}
        {leaving && host ? (
          <div role="group" aria-label="Leave the meeting" className="flex gap-2">
            <button type="button" className="btn btn-secondary" onClick={onLeave}>Just me</button>
            <button type="button" className="btn btn-delete" disabled={working === "end"} onClick={endForAll}>
              {working === "end" ? "Ending" : "End for everyone"}
            </button>
            <button type="button" className="btn text-cream" onClick={() => setLeaving(false)}>Stay</button>
          </div>
        ) : (
          <button type="button" className="btn btn-delete" onClick={() => (host ? setLeaving(true) : onLeave())}>
            <Icon name="leave" className="h-4 w-4" />
            Leave
          </button>
        )}
      </footer>
      {devices.problem.mic || devices.problem.camera ? (
        <p role="alert" className="px-4 pb-3 text-center text-sm text-watch-bright">{devices.problem.mic ?? devices.problem.camera}</p>
      ) : null}
    </div>
  );
}

function Control({ icon, label, onClick, off = false, pressed }: { icon: IconName; label: string; onClick: () => void; off?: boolean; pressed?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={pressed}
      className={`btn ${off || pressed ? "bg-cream text-ink" : "bg-ink-line text-cream"}`}
    >
      <Icon name={icon} />
      <span className="sr-only lg:not-sr-only">{label}</span>
    </button>
  );
}

const Name = ({ children }: { children: ReactNode }) => (
  <p className="absolute bottom-2 left-2 flex max-w-[calc(100%-1rem)] items-center gap-1.5 rounded-lg bg-stage/80 px-2.5 py-1 text-xs text-cream">{children}</p>
);

function Person({ tile: t, small }: { tile: Tile; small: boolean }) {
  return (
    <div
      className={`relative overflow-hidden rounded-xl bg-ink ${small ? "aspect-video h-full shrink-0 lg:h-auto lg:w-full" : "min-h-0"} ${
        t.talking ? "ring-2 ring-steel-bright" : ""
      }`}
    >
      {t.track ? (
        <Video track={t.track} mirror={t.me} label={t.me ? "Your camera" : `${t.name}'s camera`} />
      ) : (
        <span aria-hidden="true" className="absolute inset-0 grid place-items-center">
          <span className={`grid place-items-center rounded-full bg-ink-line font-label uppercase text-cream ${small ? "h-10 w-10 text-sm" : "h-20 w-20 text-2xl"}`}>
            {t.me ? "You" : t.name.split(" ").map((w) => w[0]).join("").slice(0, 2)}
          </span>
        </span>
      )}
      <Name>
        {t.muted ? <Icon name="micOff" className="h-3.5 w-3.5 shrink-0" /> : null}
        <span className="truncate">{t.name}</span>
        {t.muted ? <span className="sr-only">, muted</span> : null}
      </Name>
    </div>
  );
}

function Chat({ lines, me, nameOf, onSay }: { lines: ChatLine[]; me: string; nameOf: (id: string) => string; onSay: (text: string) => void }) {
  const [text, setText] = useState("");
  const end = useRef<HTMLLIElement>(null);
  useEffect(() => {
    // Braces matter: newer browsers return a promise here, and React would
    // take it for a cleanup function and crash.
    end.current?.scrollIntoView({ block: "end" });
  }, [lines.length]);
  return (
    <>
      <ul aria-live="polite" className="flex-1 overflow-y-auto px-4 py-3 text-sm">
        {lines.length ? null : <li className="text-muted">Messages go to everyone here now, and aren&apos;t saved.</li>}
        {lines.map((l) => (
          <li key={l.key} className="mb-3">
            <p className="text-xs font-semibold text-muted">{l.from === me ? "You" : nameOf(l.from)}</p>
            <p className="whitespace-pre-wrap break-words">{l.text}</p>
          </li>
        ))}
        <li ref={end} aria-hidden="true" />
      </ul>
      <form
        className="flex gap-2 border-t border-line p-3"
        onSubmit={(e) => {
          e.preventDefault();
          onSay(text);
          setText("");
        }}
      >
        <input aria-label="Message" value={text} onChange={(e) => setText(e.target.value)} maxLength={2000} autoComplete="off" className="field min-w-0 flex-1" />
        <button type="submit" disabled={!text.trim()} className="btn btn-primary">Send</button>
      </form>
    </>
  );
}
