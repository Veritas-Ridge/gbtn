"use server";

import { revalidatePath } from "next/cache";
import { assertCapability } from "@/lib/auth";
import { OperatingError } from "@/lib/operating/clockify";
import { connectClockify, disconnectOperating, syncOperating, type OperatingProvider } from "@/lib/operating/service";
import type { VantageActionState } from "./actions";

// A GBTN admin, or the client's own admin, the same people who may connect QuickBooks.

const UUID = /^[0-9a-f-]{36}$/i;
const isProvider = (p: unknown): p is OperatingProvider => p === "clockify" || p === "jobber";

async function run(clientId: string, fn: (userId: string) => Promise<VantageActionState>): Promise<VantageActionState> {
  if (!UUID.test(clientId)) return { error: "Unknown client." };
  let userId: string;
  try {
    userId = (await assertCapability(clientId, "manage_users")).user.id;
  } catch {
    return { error: "Not authorized." };
  }
  try {
    const out = await fn(userId);
    revalidatePath("/portal/vantage");
    revalidatePath("/portal/briefing");
    return out;
  } catch (e) {
    if (e instanceof OperatingError) return { error: e.message };
    console.error("[operating]", e);
    return { error: "That didn't work. Try again." };
  }
}

export async function connectClockifyAction(clientId: string, key: string, workspaceId: string): Promise<VantageActionState> {
  return run(clientId, async (userId) => {
    const k = String(key ?? "").trim();
    if (!/^[\x21-\x7e]{20,200}$/.test(k)) return { error: "Paste a Clockify API key." };
    await connectClockify(clientId, k, String(workspaceId ?? "").trim(), userId);
    const first = await syncOperating(clientId, "clockify");
    return first.ok ? { ok: true, message: `Clockify connected. ${first.message}` } : { error: `Connected, but the first read failed. ${first.message}` };
  });
}

export async function syncOperatingAction(clientId: string, provider: OperatingProvider): Promise<VantageActionState> {
  if (!isProvider(provider)) return { error: "Unknown system." };
  return run(clientId, async () => {
    const r = await syncOperating(clientId, provider);
    return r.ok ? { ok: true, message: r.message } : { error: r.message };
  });
}

export async function disconnectOperatingAction(clientId: string, provider: OperatingProvider): Promise<VantageActionState> {
  if (!isProvider(provider)) return { error: "Unknown system." };
  return run(clientId, async () => {
    await disconnectOperating(clientId, provider);
    return { ok: true, message: "Disconnected. The saved sign-in and totals are deleted." };
  });
}
