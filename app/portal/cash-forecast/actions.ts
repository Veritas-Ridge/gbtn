"use server";

import { revalidatePath } from "next/cache";
import { assertAdmin } from "@/lib/auth";
import { plural } from "@/lib/cash-forecast/model";
import { publishForecast, refreshCash, savePlan, startPlan, unpublishForecast } from "@/lib/cash-forecast/service";

// Portal action contract: { ok?, error?, message? }, never throw to the client.
// GBTN admins only: clients read what's published and change nothing.
export type ForecastActionState = { ok?: boolean; error?: string; message?: string };

const UUID = /^[0-9a-f-]{36}$/i;

async function run(clientId: string, work: (userId: string) => Promise<string>): Promise<ForecastActionState> {
  if (!UUID.test(clientId)) return { error: "Unknown client." };
  try {
    const session = await assertAdmin();
    const message = await work(session.user.id);
    revalidatePath("/portal/cash-forecast");
    return { ok: true, message };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Something went wrong." };
  }
}

/** Read bank balances and open invoices and bills from QuickBooks (read only). */
export async function refreshCashAction(clientId: string): Promise<ForecastActionState> {
  return run(clientId, async () => {
    const p = await refreshCash(clientId);
    return `Read ${plural(p.invoices.length, "open invoice")} and ${plural(p.bills.length, "open bill")}.`;
  });
}

export async function startPlanAction(clientId: string): Promise<ForecastActionState> {
  return run(clientId, async () => {
    const r = await startPlan(clientId);
    return `Added ${r.items} lines from the last ${r.months} month${r.months === 1 ? "" : "s"}. The dates are guesses, so check each one.`;
  });
}

export async function savePlanAction(input: { clientId: string; items: unknown; settings: unknown }): Promise<ForecastActionState> {
  return run(input.clientId, async () => {
    await savePlan(input.clientId, input.items, input.settings);
    return "Saved.";
  });
}

export async function publishForecastAction(input: { clientId: string; note: string }): Promise<ForecastActionState> {
  return run(input.clientId, async (userId) => {
    await publishForecast(input.clientId, String(input.note ?? ""), userId);
    return "Published. The client sees this version until you publish again.";
  });
}

export async function unpublishForecastAction(clientId: string): Promise<ForecastActionState> {
  return run(clientId, async () => {
    await unpublishForecast(clientId);
    return "Taken down. The client no longer sees a forecast.";
  });
}
