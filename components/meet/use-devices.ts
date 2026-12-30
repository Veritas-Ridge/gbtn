"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { LocalAudioTrack, LocalVideoTrack } from "twilio-video";

// The person's own camera and microphone, from the lobby through to the call.
// Turning the camera off really stops it, so its light goes out.

export type Devices = ReturnType<typeof useDevices>;
type Kind = "mic" | "camera";

const blockedText = (what: string, e: unknown) => {
  const name = e instanceof Error ? e.name : "";
  if (name === "NotAllowedError") return `Your browser is blocking the ${what}. Allow it from the address bar, then try again.`;
  if (name === "NotFoundError") return `No ${what} found.`;
  if (name === "NotReadableError") return `Another app is using your ${what}. Close it, then try again.`;
  return `Your ${what} didn't start.`;
};

export function useDevices(live: boolean) {
  const [mic, setMic] = useState<LocalAudioTrack | null>(null);
  const [camera, setCamera] = useState<LocalVideoTrack | null>(null);
  const [micOn, setMicOn] = useState(false);
  const [cameraOn, setCameraOn] = useState(false);
  const [problem, setProblem] = useState<Partial<Record<Kind, string>>>({});
  const [list, setList] = useState<MediaDeviceInfo[]>([]);
  const [chosen, setChosen] = useState<Record<Kind, string>>({ mic: "", camera: "" });
  const [ready, setReady] = useState(false);
  const now = useRef({ mic, camera });
  now.current = { mic, camera };

  const refresh = useCallback(async () => {
    setList(await navigator.mediaDevices.enumerateDevices().catch(() => []));
  }, []);

  const open = useCallback(async (kind: Kind, deviceId = "") => {
    const { createLocalAudioTrack, createLocalVideoTrack } = await import("twilio-video");
    const device = deviceId ? { deviceId: { exact: deviceId } } : {};
    return kind === "mic"
      ? createLocalAudioTrack({ name: "mic", echoCancellation: true, noiseSuppression: true, autoGainControl: true, ...device })
      : createLocalVideoTrack({ name: "camera", width: 1280, height: 720, frameRate: 24, ...device });
  }, []);

  // One request at a time for each, and none kept after the page has moved on.
  const opening = useRef<Record<Kind, boolean>>({ mic: false, camera: false });
  const round = useRef(0);

  const start = useCallback(
    async (kind: Kind, deviceId = "") => {
      if (opening.current[kind]) return;
      opening.current[kind] = true;
      const mine = round.current;
      try {
        const track = await open(kind, deviceId);
        if (mine !== round.current) return void track.stop();
        if (track.kind === "audio") {
          setMic(track);
          setMicOn(true);
        } else {
          setCamera(track);
          setCameraOn(true);
        }
        setProblem((p) => ({ ...p, [kind]: undefined }));
        const id = track.mediaStreamTrack.getSettings().deviceId ?? "";
        setChosen((c) => ({ ...c, [kind]: id }));
      } catch (e) {
        if (mine === round.current) setProblem((p) => ({ ...p, [kind]: blockedText(kind === "mic" ? "microphone" : "camera", e) }));
      } finally {
        if (mine === round.current) opening.current[kind] = false;
      }
    },
    [open]
  );

  // Asked for one at a time, so having no camera doesn't cost them the mic.
  useEffect(() => {
    if (!live) return;
    let over = false;
    (async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        const why = "This browser can't use a camera or microphone here.";
        setProblem({ mic: why, camera: why });
      } else {
        for (const kind of ["mic", "camera"] as const) {
          if (over) return;
          await start(kind);
        }
        await refresh();
      }
      if (!over) setReady(true);
    })();
    navigator.mediaDevices?.addEventListener?.("devicechange", refresh);
    return () => {
      over = true;
      round.current++;
      opening.current = { mic: false, camera: false };
      navigator.mediaDevices?.removeEventListener?.("devicechange", refresh);
      now.current.mic?.stop();
      now.current.camera?.stop();
      setMic(null);
      setCamera(null);
      setMicOn(false);
      setCameraOn(false);
      setReady(false);
    };
  }, [live, start, refresh]);

  const mute = useCallback(() => {
    now.current.mic?.disable();
    setMicOn(false);
  }, []);

  const toggleMic = useCallback(async () => {
    const t = now.current.mic;
    if (!t) {
      await start("mic");
      await refresh();
    } else if (t.isEnabled && !t.isStopped) mute();
    else {
      try {
        // Stopped means it was unplugged, or a switch to another one failed.
        if (t.isStopped) await t.restart();
        t.enable();
        setMicOn(true);
        setProblem((p) => ({ ...p, mic: undefined }));
      } catch (e) {
        setProblem((p) => ({ ...p, mic: blockedText("microphone", e) }));
      }
    }
  }, [mute, refresh, start]);

  const toggleCamera = useCallback(async () => {
    const t = now.current.camera;
    if (!t) {
      await start("camera");
      await refresh();
    } else if (t.isEnabled) {
      t.disable();
      t.stop();
      setCameraOn(false);
    } else {
      try {
        await t.restart();
        t.enable();
        setCameraOn(true);
        setProblem((p) => ({ ...p, camera: undefined }));
      } catch (e) {
        setProblem((p) => ({ ...p, camera: blockedText("camera", e) }));
      }
    }
  }, [refresh, start]);

  const choose = useCallback(async (kind: Kind, deviceId: string) => {
    const t = now.current[kind];
    setChosen((c) => ({ ...c, [kind]: deviceId }));
    if (!t) return void (await start(kind, deviceId));
    try {
      // restart() keeps the same track, so a call already going carries on.
      await t.restart({ deviceId: { exact: deviceId } });
      t.enable();
      if (kind === "mic") setMicOn(true);
      else setCameraOn(true);
      setProblem((p) => ({ ...p, [kind]: undefined }));
    } catch (e) {
      // The old one is already stopped, so don't say it's on.
      t.disable();
      if (kind === "mic") setMicOn(false);
      else setCameraOn(false);
      setProblem((p) => ({ ...p, [kind]: blockedText(kind === "mic" ? "microphone" : "camera", e) }));
    }
  }, [start]);

  return { mic, camera, micOn, cameraOn, problem, list, chosen, ready, mute, toggleMic, toggleCamera, choose };
}
