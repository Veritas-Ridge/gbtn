import type { Intake } from "./model";

/** Where one Gut Check is up to, in words. Pure. */
export function statusOf(i: Omit<Intake, "assessment"> | null): { label: string; tone: "neutral" | "green" | "amber" | "red" | "blue" } {
  if (!i) return { label: "Hasn't booked", tone: "neutral" };
  if (i.setup_status === "needs_person") return { label: "Needs you", tone: "red" };
  if (i.setup_status === "pending") return { label: i.call_status === "cancelled" ? "Call cancelled" : "Setting up", tone: i.call_status === "cancelled" ? "amber" : "neutral" };
  if (i.build_status === "building") return { label: "Building", tone: "blue" };
  if (i.build_status === "failed") return { label: "Build failed", tone: "red" };
  if (i.build_status === "ready") return i.reviewed_at ? { label: "Reviewed", tone: "green" } : { label: "Ready to review", tone: "amber" };
  if (i.call_status === "cancelled") return { label: "Call cancelled", tone: "amber" };
  return i.build_after ? { label: "Build is due", tone: "blue" } : { label: "Waiting on their numbers", tone: "neutral" };
}
