"use client";

import { useEffect, useRef } from "react";

// Renders the Cloudflare Turnstile widget inside a <form>. The widget adds a
// hidden `cf-turnstile-response` input to that form, which the server action
// checks with verifyTurnstile() (lib/turnstile.ts).
//
// Renders nothing when NEXT_PUBLIC_TURNSTILE_SITE_KEY is unset, so the form
// works exactly as before until the keys are configured.

export const TURNSTILE_SITE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ?? "";

const SCRIPT_SRC = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";

type TurnstileApi = {
  render: (el: HTMLElement, opts: Record<string, unknown>) => string;
  reset: (id: string) => void;
  remove: (id: string) => void;
};

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

let scriptPromise: Promise<TurnstileApi> | null = null;

function loadTurnstile(): Promise<TurnstileApi> {
  if (window.turnstile) return Promise.resolve(window.turnstile);
  if (!scriptPromise) {
    scriptPromise = new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = SCRIPT_SRC;
      s.async = true;
      s.defer = true;
      s.onload = () =>
        window.turnstile ? resolve(window.turnstile) : reject(new Error("turnstile missing"));
      s.onerror = () => {
        scriptPromise = null; // allow a retry on the next mount
        reject(new Error("turnstile script failed to load"));
      };
      document.head.appendChild(s);
    });
  }
  return scriptPromise;
}

export function Turnstile({
  resetSignal,
  onVerify,
  onExpire,
  onError,
}: {
  /** Change this value to get a fresh token (tokens are single use). */
  resetSignal?: unknown;
  onVerify: () => void;
  onExpire: () => void;
  onError: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const widgetId = useRef<string | null>(null);
  // Keep the latest callbacks without re-rendering the widget on every render.
  const cb = useRef({ onVerify, onExpire, onError });
  cb.current = { onVerify, onExpire, onError };

  useEffect(() => {
    if (!TURNSTILE_SITE_KEY) return;
    let cancelled = false;
    loadTurnstile()
      .then((ts) => {
        if (cancelled || !ref.current || widgetId.current) return;
        widgetId.current = ts.render(ref.current, {
          sitekey: TURNSTILE_SITE_KEY,
          action: "contact",
          theme: "light",
          callback: () => cb.current.onVerify(),
          "expired-callback": () => cb.current.onExpire(),
          "error-callback": () => cb.current.onError(),
        });
      })
      .catch(() => cb.current.onError());
    return () => {
      cancelled = true;
      if (widgetId.current && window.turnstile) window.turnstile.remove(widgetId.current);
      widgetId.current = null;
    };
  }, []);

  // A submission consumes the token, so get a new one after each attempt.
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    if (widgetId.current && window.turnstile) {
      cb.current.onExpire();
      window.turnstile.reset(widgetId.current);
    }
  }, [resetSignal]);

  if (!TURNSTILE_SITE_KEY) return null;
  return <div ref={ref} className="min-h-[65px]" />;
}
