import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { arizonaToday, fmtDay } from "./portal-model";

// GBTN's standard onboarding list, and reading and starting it. Generic only,
// never client data: this repo is public. Clients see these words, so they're
// written to them.
//
// Takes the service-role db and does not check access; every caller gates first.

type DB = SupabaseClient;
export type Priority = "day_1" | "week_1" | "week_2";
type StandardItem = { category: string; item: string; priority: Priority; owner: "client" | "gbtn" };

export const PRIORITY_LABEL: Record<Priority, string> = { day_1: "Day 1", week_1: "Week 1", week_2: "Week 2" };
const DUE_AFTER: Record<Priority, number> = { day_1: 1, week_1: 7, week_2: 14 };

export const STANDARD_ONBOARDING: readonly StandardItem[] = [
  { category: "Access", item: "Connect QuickBooks in this portal, or invite GBTN as an accountant user", priority: "day_1", owner: "client" },
  { category: "Access", item: "Read only access to bank and credit card accounts, or statements for the last three months", priority: "day_1", owner: "client" },
  { category: "Access", item: "Name one person who can answer day to day questions", priority: "day_1", owner: "client" },
  { category: "Access", item: "Hold the kickoff call and agree the weekly meeting time", priority: "day_1", owner: "gbtn" },
  { category: "Financial records", item: "Year end financial statements and tax returns for the last two years", priority: "week_1", owner: "client" },
  { category: "Financial records", item: "Current lists of who owes you money and who you owe", priority: "week_1", owner: "client" },
  { category: "Financial records", item: "Loan, lease and credit line agreements with current balances", priority: "week_1", owner: "client" },
  { category: "Financial records", item: "Review the chart of accounts and flag anything that needs cleanup", priority: "week_1", owner: "gbtn" },
  { category: "People and payroll", item: "Payroll reports for the last three months", priority: "week_1", owner: "client" },
  { category: "People and payroll", item: "Team list with roles and start dates", priority: "week_1", owner: "client" },
  { category: "Operations", item: "List of the software you run the business on and who owns each one", priority: "week_2", owner: "client" },
  { category: "Operations", item: "Any budget, forecast or goals you're working from today", priority: "week_2", owner: "client" },
  { category: "Operations", item: "Share the first findings and confirm the plan for the next 90 days", priority: "week_2", owner: "gbtn" },
];

export type OnboardingItem = {
  id: string; category: string; item: string; priority: Priority | null; owner: "client" | "gbtn";
  status: "requested" | "received" | "waived"; due_on: string | null; received_on: string | null; received_by: string | null;
};

export async function listOnboarding(db: DB, clientId: string): Promise<OnboardingItem[]> {
  // Notes are for GBTN and never selected here.
  const { data, error } = await db.from("onboarding_items")
    .select("id, category, item, priority, owner, status, due_on, received_on, received_by")
    .eq("client_id", clientId).order("due_on", { nullsFirst: false }).order("category").order("item").limit(500);
  if (error) throw new Error("Couldn't load the onboarding list.");
  return (data ?? []) as OnboardingItem[];
}

function plus(day: string, n: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Add the standard list to a client with no list yet. Returns how many were added. */
export async function startOnboarding(db: DB, input: { clientId: string; engagementId: string | null; startsOn: string | null }): Promise<number> {
  const { count, error } = await db.from("onboarding_items").select("id", { count: "exact", head: true }).eq("client_id", input.clientId);
  if (error) throw new Error("Couldn't read the onboarding list.");
  if ((count ?? 0) > 0) return 0;
  const today = arizonaToday();
  // Work that starts next month isn't late today, and work that already started gets a fair run.
  const from = input.startsOn && input.startsOn > today ? input.startsOn : today;
  const { data, error: insErr } = await db.from("onboarding_items").upsert(
    STANDARD_ONBOARDING.map((s) => ({
      ...s, client_id: input.clientId, engagement_id: input.engagementId, status: "requested", requested_on: today, due_on: plus(from, DUE_AFTER[s.priority]),
    })),
    { onConflict: "client_id,category,item", ignoreDuplicates: true }
  ).select("id");
  if (insErr) throw new Error("Couldn't add the onboarding list.");
  return data?.length ?? 0;
}

/** What the lists render. `viewerId` decides which ticks this person may take back. */
export function onboardingView(rows: OnboardingItem[], viewerId: string) {
  const today = arizonaToday();
  return rows.map((r) => ({
    id: r.id, category: r.category, item: r.item, owner: r.owner, status: r.status, dueOn: r.due_on,
    dueLabel: r.due_on ? `Due ${fmtDay(r.due_on)}` : r.priority ? PRIORITY_LABEL[r.priority] : null,
    late: r.status === "requested" && r.due_on !== null && r.due_on < today,
    canUndo: r.status === "received" && r.received_by === viewerId,
  }));
}
