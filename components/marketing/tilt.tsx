"use client";

import { useRef, type ReactNode } from "react";

/** Leans its child toward the mouse. Touch and reduced motion leave it flat. */
export function Tilt({ children, className = "", max = 8 }: { children: ReactNode; className?: string; max?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const set = (x: number, y: number) => {
    ref.current?.style.setProperty("--ry", `${x * max}deg`);
    ref.current?.style.setProperty("--rx", `${-y * max}deg`);
  };
  return (
    <div
      onPointerMove={(e) => {
        if (e.pointerType !== "mouse") return;
        if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
        const box = e.currentTarget.getBoundingClientRect();
        set((e.clientX - box.left) / box.width - 0.5, (e.clientY - box.top) / box.height - 0.5);
      }}
      onPointerLeave={() => set(0, 0)}
      className={className}
    >
      <div ref={ref} className="tilt">
        {children}
      </div>
    </div>
  );
}
