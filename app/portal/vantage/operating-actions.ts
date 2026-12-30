"use server";

import { revalidatePath } from "next/cache";
import { assertCapability } from "@/lib/auth";
import { OperatingError } from "@/lib/operating/clockify";
import { touchIntake } from "@/lib/gut-check-intake/service";
import { connectClockify, connectGhl, connectHousecall, disconnectOperating, listOperating, PROVIDER_NAME, syncOperating, type OperatingProvider } from "@/lib/operating/service";
import { turnOffLists, turnOnLists, type ListsProvider } from "@/lib/operating/lists";
import type { VantageActionState } from "./actions";

// A GBTN admin, or the client's own admin, the same people who may connect QuickBooks.

const UUID = /^[0-9a-f-]{36}$/i;
const isProvider = (p: unknown): p is OperatingProvider => typeof p === "string" && Object.hasOwn(PROVIDER_NAME, p);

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
    revalidatePath("/portal/pipeline");
    revalidatePath("/portal/jobs");
    revalidatePath("/portal/leads");
    revalidatePath("/portal/get-started");
    // A prospect preparing for a review: their assessment is built again.
    await touchIntake(clientId);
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

export async function connectHousecallAction(clientId: string, key: string): Promise<VantageActionState> {
  return run(clientId, async (userId) => {
    const k = String(key ?? "").trim();
    if (!/^[\x21-\x7e]{16,300}$/.test(k)) return { error: "Paste a Housecall Pro API key." };
    await connectHousecall(clientId, k, userId);
    const first = await syncOperating(clientId, "housecallpro");
    return first.ok ? { ok: true, message: `Housecall Pro connected. ${first.message}` } : { error: `Connected, but the first read failed. ${first.message}` };
  });
}

export async function connectGhlAction(clientId: string, token: string, locationId: string): Promise<VantageActionState> {
  return run(clientId, async (userId) => {
    const t = String(token ?? "").trim();
    const loc = String(locationId ?? "").trim();
    if (!/^[\x21-\x7e]{20,300}$/.test(t)) return { error: "Paste a GoHighLevel private integration token." };
    if (!/^[A-Za-z0-9]{10,40}$/.test(loc)) return { error: "Paste the location ID. It's in GoHighLevel under Settings, Business Profile." };
    // Replacing the app with a pasted token would leave the app installed and unused.
    if ((await listOperating(clientId))?.some((c) => c.provider === "gohighlevel" && c.via === "app")) return { error: "A CRM is already connected. Disconnect it first." };
    await connectGhl(clientId, t, loc, userId);
    const first = await syncOperating(clientId, "gohighlevel");
    return first.ok ? { ok: true, message: `CRM connected. ${first.message}` } : { error: `Connected, but the first read failed. ${first.message}` };
  });
}

export async function syncOperatingAction(clientId: string, provider: OperatingProvider): Promise<VantageActionState> {
  if (!isProvider(provider)) return { error: "Unknown system." };
  return run(clientId, async () => {
    const r = await syncOperating(clientId, provider);
    return r.ok ? { ok: true, message: r.message } : { error: r.message };
  });
}

/** The lists that hold names: Jobber's quotes and jobs, or a CRM's leads. Off until an admin turns them on. */
export async function setListsAction(clientId: string, provider: ListsProvider, on: boolean): Promise<VantageActionState> {
  if (provider !== "jobber" && provider !== "gohighlevel") return { error: "Unknown system." };
  return run(clientId, async (userId) => {
    if (on !== true) {
      await turnOffLists(clientId, provider);
      return { ok: true, message: `${provider === "jobber" ? "Quote and job lists" : "Lead lists"} are off, and the saved ones are deleted.` };
    }
    await turnOnLists(clientId, provider, userId);
    const r = await syncOperating(clientId, provider);
    return r.ok ? { ok: true, message: `Lists are on. ${r.message}` } : { error: `Lists are on, but the first read failed. ${r.message}` };
  });
}

export async function disconnectOperatingAction(clientId: string, provider: OperatingProvider): Promise<VantageActionState> {
  if (!isProvider(provider)) return { error: "Unknown system." };
  return run(clientId, async () => {
    const removed = await disconnectOperating(clientId, provider);
    return {
      ok: true,
      message: `Disconnected. The saved sign-in, totals and any lists are deleted.${removed ? "" : " Your CRM may still list the app, so remove it there too, in its app marketplace."}`,
    };
  });
}
