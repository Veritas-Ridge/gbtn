"use client";

import { useEffect, useState } from "react";
import {
  VISIT_DAYS,
  VISIT_KEY,
  parseAttribution,
  tagCalendlyLink,
  touchFrom,
  type Visit,
} from "@/lib/attribution";

const SESSION_KEY = "gbtn_visit_open";

// Stands in for storage in browsers that block it, until the tab closes.
let thisTab: Visit | null = null;

/**
 * Returns this visitor's record, adding the current page load the first time
 * it runs in a tab. Safe to call from anywhere, in any order.
 */
function currentVisit(): Visit {
  thisTab ??= loadVisit();
  return thisTab;
}

function loadVisit(): Visit {
  const now = new Date();
  const touch = touchFrom(new URL(window.location.href), document.referrer, now);
  try {
    const saved = parseAttribution(localStorage.getItem(VISIT_KEY));
    const fresh =
      saved && now.getTime() - new Date(saved.first.at).getTime() < VISIT_DAYS * 864e5 ? saved : null;
    if (fresh && sessionStorage.getItem(SESSION_KEY)) return fresh;
    const visit: Visit = { first: fresh?.first ?? touch, last: touch };
    localStorage.setItem(VISIT_KEY, JSON.stringify(visit));
    sessionStorage.setItem(SESSION_KEY, "1");
    return visit;
  } catch {
    return { first: touch, last: touch };
  }
}

/** Records the visit and tags Calendly links as they are clicked. */
export function AttributionTracker() {
  useEffect(() => {
    currentVisit();
    const onClick = (e: MouseEvent) => {
      const link = e.target instanceof Element ? e.target.closest("a") : null;
      if (link?.hostname !== "calendly.com") return;
      try {
        link.href = tagCalendlyLink(link.href, currentVisit(), window.location.pathname);
      } catch {
        /* the plain link still works */
      }
    };
    // Capture phase, so the address is ready before the browser follows it.
    document.addEventListener("click", onClick, true);
    document.addEventListener("auxclick", onClick, true);
    return () => {
      document.removeEventListener("click", onClick, true);
      document.removeEventListener("auxclick", onClick, true);
    };
  }, []);
  return null;
}

/** Hidden input that carries the visit along with a form. */
export function AttributionField() {
  const [value, setValue] = useState("");
  useEffect(() => setValue(JSON.stringify(currentVisit())), []);
  return <input type="hidden" name="attribution" value={value} readOnly />;
}
