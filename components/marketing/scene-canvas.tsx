"use client";

import { useEffect, useRef, useState } from "react";
import type { Formation, SceneHandle } from "./block-scene";

/**
 * Mounts the block scene and feeds it scroll position. With several formations
 * it looks for `[data-chapter]` elements inside the nearest `[data-stage]` and
 * moves from one formation to the next as each chapter crosses the middle of the
 * screen. The page scrolls normally throughout.
 *
 * Purely decorative: without WebGL or JavaScript the navy backdrop stays and
 * every word is still there.
 */
export function SceneCanvas({
  formations,
  labels = [],
  low = false,
}: {
  formations: Formation[];
  labels?: readonly string[];
  /** Below 1024px the copy sits above the scene, not over it. */
  low?: boolean;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const tags = useRef<HTMLDivElement>(null);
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
