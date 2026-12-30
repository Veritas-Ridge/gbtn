"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type {
  LocalDataTrack,
  LocalVideoTrack,
  RemoteAudioTrack,
  RemoteParticipant,
  RemoteVideoTrack,
  Room,
  TranscriptionEvent,
} from "twilio-video";
import type { Line, Pass, RoomState } from "@/lib/meetings/types";
import { meet } from "./api";
import type { Devices } from "./use-devices";

// The browser half of our Twilio code (the server half is lib/meetings/video.ts).
// Nothing outside this file and use-devices.ts talks to the SDK.

export type Peer = {
  id: string;
  camera: RemoteVideoTrack | null;
  screen: RemoteVideoTrack | null;
  audio: RemoteAudioTrack | null;
  muted: boolean;
};
export type ChatLine = { key: number; from: string; text: string };
export type Phase = "connecting" | "in" | "reconnecting" | "dropped";

type Wire = { t: "chat"; text: string } | { t: "mute"; id: string };
const MAX_CHAT = 2000;

function peerOf(p: RemoteParticipant): Peer {
  const peer: Peer = { id: p.identity, camera: null, screen: null, audio: null, muted: true };
  p.videoTracks.forEach((pub) => {
    if (!pub.track || !pub.isTrackEnabled) return;
    if (pub.trackName === "screen") peer.screen = pub.track;
    else peer.camera = pub.track;
  });
  p.audioTracks.forEach((pub) => {
    peer.audio = pub.track ?? peer.audio;
    if (pub.isTrackEnabled) peer.muted = false;
  });
  return peer;
}

export function useRoom({ pass, state, devices }: { pass: Pass; state: RoomState | null; devices: Devices }) {
  const [phase, setPhase] = useState<Phase>("connecting");
  const [peers, setPeers] = useState<Peer[]>([]);
  const [speaker, setSpeaker] = useState<string | null>(null);
  const [chat, setChat] = useState<ChatLine[]>([]);
  const [myScreen, setMyScreen] = useState<LocalVideoTrack | null>(null);
  const [notice, setNotice] = useState("");
  const room = useRef<Room | null>(null);
  const data = useRef<LocalDataTrack | null>(null);
  const screen = useRef<LocalVideoTrack | null>(null);
  const said = useRef<Line[]>([]);
  const latest = useRef({ state, devices });
  latest.current = { state, devices };

  const host = state?.me.role === "host";
  const join = state?.join;
  // The first token is the one we use. Later polls don't ask for another.
  const ticket = useRef<typeof join>(undefined);
  if (!ticket.current && join) ticket.current = join;
  const canJoin = Boolean(ticket.current);

  /** Sends what's been said so far. Anything that doesn't arrive is kept. */
  const flush = useCallback(
    async (leaving = false) => {
      while (said.current.length) {
        const batch = said.current.slice(0, 40);
        said.current = said.current.slice(40);
        try {
          await meet({ op: "lines", pass, lines: batch }, leaving);
        } catch {
          said.current = [...batch, ...said.current];
          return;
        }
      }
    },
    [pass]
  );

  useEffect(() => {
    if (!canJoin || !ticket.current) return;
    const { token, room: name } = ticket.current;
    let over = false;
    let r: Room | null = null;
    // Kept after someone leaves: their last words can arrive after they've gone.
    const who = new Map<string, string>();

    (async () => {
      const { connect, LocalDataTrack } = await import("twilio-video");
      const d = new LocalDataTrack({ name: "data" });
      const { mic, camera } = latest.current.devices;
      try {
        r = await connect(token, {
          name,
          tracks: [d, ...(mic ? [mic] : []), ...(camera ? [camera] : [])],
          dominantSpeaker: true,
          // Only a host's browser sends the words on, so only it asks for them.
          receiveTranscriptions: host,
          bandwidthProfile: { video: { mode: "collaboration", dominantSpeakerPriority: "standard" } },
          preferredVideoCodecs: "auto",
          maxAudioBitrate: 24000,
        });
      } catch (e) {
        console.error("Couldn't join:", e);
        if (!over) setPhase("dropped");
        return;
      }
      if (over) return void r.disconnect();
      const live = r;
      room.current = live;
      data.current = d;

      const draw = () => setPeers([...live.participants.values()].map(peerOf));
      const meetPerson = (p: RemoteParticipant) => who.set(p.sid, p.identity);
      who.set(live.localParticipant.sid, live.localParticipant.identity);
      live.participants.forEach(meetPerson);

      live.on("participantConnected", (p: RemoteParticipant) => {
        meetPerson(p);
        draw();
      });
      for (const e of ["participantDisconnected", "trackSubscribed", "trackUnsubscribed", "trackEnabled", "trackDisabled", "trackPublished", "trackUnpublished"]) {
        (live as { on(e: string, f: () => void): unknown }).on(e, draw);
      }
      live.on("dominantSpeakerChanged", (p: RemoteParticipant | null) => setSpeaker(p?.identity ?? null));
      live.on("reconnecting", () => setPhase("reconnecting"));
      live.on("reconnected", () => setPhase("in"));
      live.on("disconnected", () => {
        room.current = null;
        setPeers([]);
        if (!over) setPhase("dropped");
      });
      live.on("trackMessage", (msg: string | ArrayBuffer, _t: unknown, from: RemoteParticipant) => {
        let m: Wire;
        try {
          m = JSON.parse(String(msg));
        } catch {
          return;
        }
        if (m?.t === "chat" && typeof m.text === "string") {
          const text = m.text.slice(0, MAX_CHAT);
          setChat((c) => [...c, { key: c.length, from: from.identity, text }]);
        } else if (m?.t === "mute" && m.id === live.localParticipant.identity) {
          const sender = latest.current.state?.people.find((p) => p.id === from.identity);
          if (!sender?.host || !latest.current.devices.micOn) return;
          latest.current.devices.mute();
          setNotice("The host muted you. Unmute when you want to speak.");
        }
      });
      live.on("transcription", (e: TranscriptionEvent) => {
        const person = who.get(e.participant);
        const text = e.transcription?.trim();
        const at = Date.parse(e.timestamp);
        if (e.partial_results || !text || !person) return;
        said.current.push({
          key: `${e.track}:${e.sequence_number}`,
          person,
          at: new Date(Number.isNaN(at) ? Date.now() : at).toISOString(),
          text: text.slice(0, 4000),
        });
      });
      draw();
      setPhase("in");
    })();

    const timer = setInterval(() => void flush(), 5000);
    const leaving = () => {
      void flush(true);
      r?.disconnect();
    };
    window.addEventListener("pagehide", leaving);
    return () => {
      over = true;
      clearInterval(timer);
      window.removeEventListener("pagehide", leaving);
      void flush(true);
      screen.current?.stop();
      r?.disconnect();
      room.current = null;
    };
    // host can't change while someone is in the room.
  }, [canJoin, host, flush]);

  // A mic or camera first allowed after joining.
  const { mic, camera } = devices;
  useEffect(() => {
    const me = room.current?.localParticipant;
    if (phase !== "in" || !me) return;
    for (const t of [mic, camera]) {
      if (t && ![...me.tracks.values()].some((p) => p.track === t)) {
        me.publishTrack(t).catch(() => setNotice("Others can't see or hear you yet. Leave and join again."));
      }
    }
  }, [phase, mic, camera]);

  const stopScreen = useCallback(() => {
    const t = screen.current;
    if (!t) return;
    screen.current = null;
    setMyScreen(null);
    t.stop();
    room.current?.localParticipant.unpublishTrack(t);
  }, []);

  const toggleScreen = useCallback(async () => {
    if (screen.current) return stopScreen();
    let media: MediaStreamTrack;
    try {
      media = (await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 15 } })).getVideoTracks()[0];
    } catch {
      return; // They closed the picker.
    }
    const { LocalVideoTrack } = await import("twilio-video");
    const me = room.current?.localParticipant;
    if (!me) return media.stop();
    const t = new LocalVideoTrack(media, { name: "screen" });
    screen.current = t;
    setMyScreen(t);
    media.addEventListener("ended", stopScreen);
    try {
      await me.publishTrack(t, { priority: "high" });
    } catch {
      stopScreen();
      setNotice("Your screen didn't share. Try again.");
    }
  }, [stopScreen]);

  const send = useCallback((m: Wire) => data.current?.send(JSON.stringify(m)), []);
  const say = useCallback(
    (raw: string) => {
      const text = raw.trim().slice(0, MAX_CHAT);
      if (!text) return;
      send({ t: "chat", text });
      setChat((c) => [...c, { key: c.length, from: pass.person, text }]);
    },
    [send, pass.person]
  );
  const muteOther = useCallback((id: string) => send({ t: "mute", id }), [send]);

  return { phase, peers, speaker, chat, myScreen, notice, setNotice, toggleScreen, say, muteOther, flush };
}
