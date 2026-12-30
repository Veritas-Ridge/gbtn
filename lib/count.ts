import { track } from "@vercel/analytics";

/**
 * The steps from the home page numbers to a Gut Check, counted in Vercel Web
 * Analytics under Events. A step carries its name and nothing else: the price
 * panel promises that what a visitor types is never saved or sent.
 */
export type Step =
  | "Price slider used"
  | "Own numbers entered"
  | "Gut Check clicked from numbers"
  | "Gut Check sent"
  | "Gut Check review calendar opened"
  | "Gut Check sent after own numbers";

/** Memory only, so it lasts until the page is reloaded or closed. */
const counted = new Set<Step>();

/** Counts a step once per visit to the site, however often it happens. */
export function countOnce(step: Step) {
  if (counted.has(step)) return;
  counted.add(step);
  track(step);
}

export const hasCounted = (step: Step) => counted.has(step);
