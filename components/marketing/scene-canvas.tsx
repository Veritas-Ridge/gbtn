"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Formation, SceneHandle } from "./block-scene";
import { JOB_STATUS, type JobStatus } from "./example-jobs";

/**
 * Mounts the block scene and feeds it scroll position. With several formations
 * it looks for `[data-chapter]` elements inside the nearest `[data-stage]` and
 * moves from one formation to the next as each chapter crosses the middle of the
 * screen. The page scrolls normally throughout.
 *
 * Point at a block and it shows how that job did. Click or tap to send the same
 * colors through all of them. `legend` adds buttons that do it by result, which
 * is also the way in for a keyboard.
 *
 * Nothing on the page depends on it: without WebGL or JavaScript the navy backdrop stays and
 * every word is still there.
 */
export function SceneCanvas({
  formations,
  labels = [],
  low = false,
  legend = false,
}: {
  formations: Formation[];
  labels?: readonly string[];
  /** Below 1024px the copy sits above the scene, not over it. */
  low?: boolean;
  /** Buttons that light up the jobs by result. */
  legend?: boolean;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const tags = useRef<HTMLDivElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const [lit, setLit] = useState<JobStatus | null>(null);
  const handle = useRef<SceneHandle | null>(null);
  const [ready, setReady] = useState(false);
  const [still, setStill] = useState(false);
  const [paused, setPaused] = useState(false);
  const pausedRef = useRef(false);
  const plan = formations.join(",");

  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    let gone = false;
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    setStill(reducedMotion);

    const chapters = Array.from(
      el.closest("[data-stage]")?.querySelectorAll<HTMLElement>("[data-chapter]") ?? []
    );
    const progress = () => {
      if (chapters.length < 2) return 0;
      const middle = window.innerHeight / 2;
      let prev = -Infinity;
      for (let i = 0; i < chapters.length; i++) {
        const box = chapters[i].getBoundingClientRect();
        const centre = box.top + box.height / 2;
        if (centre > middle) {
          return i === 0 ? 0 : i - 1 + (middle - prev) / (centre - prev);
        }
        prev = centre;
      }
      return chapters.length - 1;
    };

    import("./block-scene")
      .then(({ createBlockScene }) => {
        if (gone) return;
        handle.current = createBlockScene(el, {
          formations: plan.split(",") as Formation[],
          progress,
          labels: Array.from(tags.current?.children ?? []) as HTMLElement[],
          reducedMotion,
          low,
          card: () => card.current,
          host: el.closest<HTMLElement>("[data-stage]") ?? el,
        });
        handle.current.setPaused(pausedRef.current);
        setReady(true);
      })
      .catch(() => {
        // No WebGL, or the chunk didn't load. The backdrop is the fallback.
      });

    return () => {
      gone = true;
      handle.current?.dispose();
      handle.current = null;
    };
  }, [plan, low]);

  return (
    <>
      <canvas
        ref={canvas}
        aria-hidden="true"
        className={`absolute inset-0 h-full w-full transition-opacity duration-700 ${
          ready ? "opacity-100" : "opacity-0"
        }`}
      />
      <div ref={tags} aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
        {labels.map((l) => (
          <span
            key={l}
            className="font-label absolute left-0 top-0 whitespace-nowrap text-sm font-medium text-cream opacity-0 sm:text-lg"
          >
            {l}
          </span>
        ))}
      </div>
      {/* On the body, so the hero copy and buttons never cover it. */}
      {ready
        ? createPortal(
            <div
              ref={card}
              aria-hidden="true"
              className="job-card pointer-events-none fixed left-0 top-0 z-40 w-52 rounded-md border bg-stage/95 px-4 py-3 text-cream opacity-0 transition-opacity duration-150"
            >
              <p data-slot className="text-lg font-semibold leading-tight" />
              <p data-slot className="mt-1 text-sm text-cream/80" />
              <p data-slot className="text-sm text-cream/80" />
              <p className="font-label mt-2 flex items-center gap-2 text-base font-medium">
                <span className="job-dot h-2.5 w-2.5 rounded-full" />
                <span data-slot />
              </p>
              <p className="mt-1 text-xs text-cream/70">Example job</p>
            </div>,
            document.body
          )
        : null}
      {/* On phones the hero buttons need the room, so these wait for the first chapter. */}
      {ready && legend ? (
        <div
          role="group"
          aria-label="Light up the example jobs by result"
          className="absolute left-4 top-[5.25rem] flex items-center gap-1.5 max-md:[[data-stage]:not([data-past-hero])_&]:invisible md:bottom-14 md:left-auto md:right-[4.5rem] md:top-auto z-20 md:gap-2 lg:bottom-4"
        >
          <span className="mr-1 hidden rounded-full bg-stage/70 px-4 py-2 text-base text-cream lg:block">Point at a block, or pick a result</span>
          {JOB_STATUS.map((s) => (
            <button
              key={s.key}
              type="button"
              aria-pressed={lit === s.key}
              onClick={() => {
                const next = lit === s.key ? null : s.key;
                setLit(next);
                handle.current?.setHighlight(next);
              }}
              className={`font-label inline-flex h-11 items-center gap-2 whitespace-nowrap rounded-full border px-3 text-sm font-medium transition-colors md:px-4 md:text-base ${
                lit === s.key ? "border-cream bg-cream text-navy" : "border-cream/30 bg-stage/70 text-cream hover:border-cream/70"
              }`}
            >
              <span className={`h-2.5 w-2.5 rounded-full ${s.dot}`} aria-hidden="true" />
              {s.label}
            </button>
          ))}
        </div>
      ) : null}
      {ready && !still ? (
        <button
          type="button"
          onClick={() => {
            pausedRef.current = !paused;
            setPaused(!paused);
            handle.current?.setPaused(!paused);
          }}
          className="absolute bottom-14 right-4 z-20 grid h-11 w-11 place-items-center rounded-full border border-cream/30 bg-stage/60 text-cream transition-colors hover:border-cream/70 lg:bottom-4"
          aria-label={paused ? "Play background motion" : "Pause background motion"}
        >
          <svg viewBox="0 0 16 16" className="h-4 w-4" fill="currentColor" aria-hidden="true">
            {paused ? <path d="M4 2.5v11l9-5.5z" /> : <path d="M4 3h3v10H4zM9 3h3v10H9z" />}
          </svg>
        </button>
      ) : null}
    </>
  );
}
