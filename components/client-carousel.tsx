"use client";

import { useState } from "react";
import { clients } from "@/lib/site";

/**
 * Continuously scrolling band of client logos (or names, where we have no logo). The list renders twice so the
 * loop is seamless; the second copy is hidden from assistive tech and the tab
 * order. Pauses on hover, on keyboard focus and via the button, and becomes a
 * plain wrapped list when the visitor prefers reduced motion (globals.css).
 */
export function ClientCarousel() {
  const [paused, setPaused] = useState(false);

  return (
    <section
      aria-label="Clients"
      className="overflow-hidden border-y border-line bg-white py-12"
    >
      <div className="flex items-center justify-center gap-4 px-6">
        <p className="text-center text-xs font-semibold uppercase tracking-[0.18em] text-muted">
          Clients, past and present
        </p>
        <button
          type="button"
          onClick={() => setPaused((p) => !p)}
          className="marquee-toggle rounded-md border border-line px-2.5 py-1 text-xs font-medium text-muted hover:text-ink"
        >
          {paused ? "Play" : "Pause"}
        </button>
      </div>
      <div className="marquee mt-8" data-paused={paused}>
        {[false, true].map((copy) => (
          <ul
            key={String(copy)}
            aria-hidden={copy || undefined}
            className={`marquee-track ${copy ? "marquee-copy" : ""}`}
          >
            {clients.map((c) => (
              <li key={c.name} className="shrink-0 px-8 text-center">
                <a
                  href={c.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  tabIndex={copy ? -1 : undefined}
                  className="flex flex-col items-center text-ink/80 hover:text-crimson"
                >
                  <span className="flex h-20 items-center gap-3">
                    {c.logo ? (
                      <img
                        src={c.logo.src}
                        width={c.logo.width}
                        height={c.logo.height}
                        style={{ height: c.logo.height }}
                        alt={c.logo.withName ? "" : c.name}
                        className={`max-w-none object-contain ${
                          c.logo.dark ? "box-content rounded-md bg-navy px-4 py-2" : ""
                        }`}
                      />
                    ) : null}
                    {!c.logo || c.logo.withName ? (
                      <span className="whitespace-nowrap text-xl font-bold tracking-tight">
                        {c.name}
                      </span>
                    ) : null}
                  </span>
                  {c.note ? (
                    <span className="mt-1 whitespace-nowrap text-[11px] font-medium uppercase tracking-wide text-muted">
                      {c.note}
                    </span>
                  ) : null}
                </a>
              </li>
            ))}
          </ul>
        ))}
      </div>
    </section>
  );
}
