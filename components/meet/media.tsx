"use client";

import { useEffect, useRef } from "react";
import type { LocalVideoTrack, RemoteAudioTrack, RemoteVideoTrack } from "twilio-video";

/** Always the whole picture, with space around it. Filling the box cropped the
 *  sides off, which looked like the camera had zoomed in. */
export function Video({ track, mirror = false, label }: {
  track: LocalVideoTrack | RemoteVideoTrack;
  mirror?: boolean;
  label: string;
}) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    track.attach(el);
    return () => void track.detach(el);
  }, [track]);
  return (
    <video
      ref={ref}
      aria-label={label}
      autoPlay
      playsInline
      muted
      className={`absolute inset-0 h-full w-full object-contain ${mirror ? "-scale-x-100" : ""}`}
    />
  );
}

/** Kept apart from the tiles, so moving a tile never cuts someone off. */
export function Sound({ track }: { track: RemoteAudioTrack }) {
  const ref = useRef<HTMLAudioElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    track.attach(el);
    return () => void track.detach(el);
  }, [track]);
  return <audio ref={ref} autoPlay />;
}

/** How loud the microphone is, so people can see it works before they join. */
export function Level({ stream }: { stream: MediaStreamTrack }) {
  const bar = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const ctx = new AudioContext();
    const meter = ctx.createAnalyser();
    meter.fftSize = 512;
    const source = ctx.createMediaStreamSource(new MediaStream([stream]));
    source.connect(meter);
    const wave = new Uint8Array(meter.fftSize);
    const timer = setInterval(() => {
      // Browsers hold sound back until the page is touched.
      if (ctx.state === "suspended") void ctx.resume();
      meter.getByteTimeDomainData(wave);
      const peak = wave.reduce((m, v) => Math.max(m, Math.abs(v - 128)), 0) / 128;
      if (bar.current) bar.current.style.transform = `scaleX(${Math.min(1, peak * 2.5)})`;
    }, 80);
    return () => {
      clearInterval(timer);
      source.disconnect();
      void ctx.close();
    };
  }, [stream]);
  return (
    <span aria-hidden="true" className="block h-1.5 w-full overflow-hidden rounded-full bg-line">
      <span ref={bar} className="block h-full origin-left scale-x-0 bg-steel transition-transform duration-75" />
    </span>
  );
}
