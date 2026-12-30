"use server";

import { randomBytes } from "node:crypto";
import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/auth";
import { storePlatformJson, storePlatformSecret } from "@/lib/integrations/platform-secrets";
import { testAnthropicKey } from "@/lib/ai/anthropic";
import { installUrlProblem } from "@/lib/operating/crm-app";
import { fetchFunnel, FeedError } from "@/lib/ops/razzle-feed";

export type IntegrationState = { ok?: boolean; error?: string; message?: string };

// Platform-admin only: store GBTN's Anthropic key in Vault. One key serves the
// AI briefing for every client, so this lives in the admin area, not per-client.
export async function setAnthropicKeyAction(
  _prev: IntegrationState,
  formData: FormData
): Promise<IntegrationState> {
  try {
    await requireAdmin();
  } catch {
    return { error: "Admins only." };
  }

  const key = String(formData.get("key") ?? "").trim();
  if (!key) return { error: "Paste an Anthropic API key." };
  // Anthropic keys start with sk-ant-. Guard against pasting the wrong thing.
  if (!key.startsWith("sk-ant-")) {
    return { error: "That doesn't look like an Anthropic key (they start with sk-ant-)." };
  }

  try {
    await storePlatformSecret("anthropic", key);
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Could not store the key." };
  }

  revalidatePath("/portal/admin");
  revalidatePath("/portal/briefing");
  return { ok: true, message: "Anthropic key saved. Test it to confirm it works." };
}

export async function testAnthropicKeyAction(): Promise<IntegrationState> {
  try {
    await requireAdmin();
  } catch {
    return { error: "Admins only." };
  }
  const res = await testAnthropicKey();
  if (res.ok) return { ok: true, message: `Working — responded on ${res.model}.` };
  if (res.reason === "no_key") return { error: "No key stored yet." };
  return { error: res.message };
}

export type RazzleKeyState = IntegrationState & { key?: string };

/**
 * Make the key Razzle's read only feed checks. It is made here so nobody has to
 * invent one, and returned this one time so it can be pasted into Razzle.
 */
export async function makeRazzleKeyAction(): Promise<RazzleKeyState> {
  try {
    await requireAdmin();
  } catch {
    return { error: "Admins only." };
  }
  const key = randomBytes(32).toString("hex");
  try {
    await storePlatformSecret("razzle", key);
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Could not store the key." };
  }
  revalidatePath("/portal/admin");
  return { ok: true, key };
}

export async function testRazzleKeyAction(): Promise<IntegrationState> {
  try {
    await requireAdmin();
  } catch {
    return { error: "Admins only." };
  }
  try {
    const rows = await fetchFunnel();
    return { ok: true, message: `Working. Razzle sent ${rows.length} scorecard figures.` };
  } catch (e) {
    return { error: e instanceof FeedError ? e.message : "The test could not run." };
  }
}

/** GBTN's own Jobber app. Each client then signs in through it on the Vantage page. */
export async function setJobberAppAction(_prev: IntegrationState, formData: FormData): Promise<IntegrationState> {
  try {
    await requireAdmin();
  } catch {
    return { error: "Admins only." };
  }
  const clientId = String(formData.get("clientId") ?? "").trim();
  const clientSecret = String(formData.get("clientSecret") ?? "").trim();
  if (!clientId || !clientSecret) return { error: "Paste both the client ID and the client secret." };
  try {
    await storePlatformJson("jobber", { clientId, clientSecret });
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Could not store the app." };
  }
  revalidatePath("/portal/admin");
  return { ok: true, message: "Jobber app saved. Connect a client in its Vantage settings." };
}

/** GBTN's own app in the HighLevel Marketplace. Everyone who installs it signs in through this one. */
export async function setCrmAppAction(_prev: IntegrationState, formData: FormData): Promise<IntegrationState> {
  try {
    await requireAdmin();
  } catch {
    return { error: "Admins only." };
  }
  const read = (k: string) => String(formData.get(k) ?? "").trim();
  const [appId, clientId, clientSecret, installUrl] = ["appId", "clientId", "clientSecret", "installUrl"].map(read);
  if (!appId || !clientId || !clientSecret || !installUrl) return { error: "Fill in all four: app ID, client ID, client secret and install link." };
  const problem = installUrlProblem(installUrl, clientId);
  if (problem) return { error: problem };
  try {
    // The last four characters are shown as a hint, so the secret never goes last.
    await storePlatformJson("crm_app", { appId, clientId, clientSecret, installUrl });
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Could not store the app." };
  }
  // No revalidatePath: on this page it can leave the button saying "Saving" after the save is done.
  return { ok: true, message: "HighLevel app saved. Try it at /connect/crm." };
}
