import type { Line, Pass, RoomState } from "@/lib/meetings/types";

// The browser's side of app/api/meet/route.ts.

type Ask =
  | { op: "knock"; code: string; name: string; consent: boolean; pass?: Pass }
  | { op: "state"; pass: Pass; join: boolean }
  | { op: "admit" | "deny" | "remove"; pass: Pass; person: string }
  | { op: "end"; pass: Pass }
  | { op: "lines"; pass: Pass; lines: Line[] };

type Answer<A extends Ask> = A extends { op: "knock" } ? Pass : A extends { op: "state" } ? RoomState : { ok: true };

/** A refusal with a reason to show, as opposed to a dropped connection. */
export class Refused extends Error {}

export async function meet<A extends Ask>(ask: A, keepalive = false): Promise<Answer<A>> {
  const res = await fetch("/api/meet", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(ask),
    keepalive,
  });
  const body = await res.json().catch(() => null);
  if (!res.ok) {
    const why = body?.error ?? "That didn't work. Try again.";
    throw res.status === 409 ? new Refused(why) : new Error(why);
  }
  return body;
}

export const reason = (e: unknown) =>
  e instanceof TypeError || !(e instanceof Error) ? "Check your internet connection and try again." : e.message;
