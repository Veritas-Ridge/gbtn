"use server";

import { revalidatePath } from "next/cache";
import { assertAdmin } from "@/lib/auth";
import { readPlatformJson, storePlatformJson } from "@/lib/integrations/platform-secrets";
import { connectCalendly, disconnectCalendly } from "./calendly";
import type { MicrosoftConfig } from "./mail/microsoft";
import { keyProblem } from "@/lib/meetings/video";
import type { TwilioConfig } from "./twilio";
import type { ActionResult } from "./types";

function fail(e: unknown): { ok: false; error: string } {
  return { ok: false, error: e instanceof Error ? e.message : "Could not save." };
}

// Merge-save: blank fields keep their prior value, so you can update just the
// From number without re-entering the auth token.
export async function saveTwilioConfig(input: Partial<TwilioConfig>): Promise<ActionResult> {
  try {
    await assertAdmin();
    const prev = (await readPlatformJson<TwilioConfig>("twilio")) ?? ({} as TwilioConfig);
    const merged: Record<string, string> = { ...prev };
    for (const [k, v] of Object.entries(input)) {
      if (typeof v === "string" && v.trim()) merged[k] = v.trim();
    }
    if (!merged.accountSid || !merged.authToken) {
      return { ok: false, error: "Account SID and Auth Token are required." };
    }
    // The key pair runs GBTN Meetings. Half a pair would only fail in a call.
    if (Boolean(merged.apiKeySid) !== Boolean(merged.apiKeySecret)) {
      return { ok: false, error: "Enter the API key SID and its secret together." };
    }
    if (merged.apiKeySid && !/^SK[0-9a-f]{32}$/i.test(merged.apiKeySid)) {
      return { ok: false, error: "The API key SID starts with SK and is 34 characters." };
    }
    if (/^(SK|AC)[0-9a-f]{32}$/i.test(merged.apiKeySecret ?? "")) {
      return { ok: false, error: "That's a SID, not the API key secret. Twilio shows the secret once, when you make the key." };
    }
    if (merged.apiKeySid && (input.apiKeySid?.trim() || input.apiKeySecret?.trim())) {
      const problem = await keyProblem(merged.apiKeySid, merged.apiKeySecret);
      if (problem) return { ok: false, error: problem };
    }
    await storePlatformJson("twilio", merged);
    revalidatePath("/portal/crm/settings");
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

export async function saveCallRailConfig(input: { apiKey?: string; accountId?: string }): Promise<ActionResult> {
  try {
    await assertAdmin();
    const prev = (await readPlatformJson<{ apiKey: string; accountId: string }>("callrail")) ?? {
      apiKey: "",
      accountId: "",
    };
    const merged: Record<string, string> = { ...prev };
    if (input.apiKey?.trim()) merged.apiKey = input.apiKey.trim();
    if (input.accountId?.trim()) merged.accountId = input.accountId.trim();
    if (!merged.apiKey) return { ok: false, error: "CallRail API key is required." };
    await storePlatformJson("callrail", merged);
    revalidatePath("/portal/crm/settings");
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

export async function saveMicrosoftConfig(input: Partial<MicrosoftConfig>): Promise<ActionResult> {
  try {
    await assertAdmin();
    const prev = (await readPlatformJson<Partial<MicrosoftConfig>>("microsoft")) ?? {};
    const pick = (k: keyof MicrosoftConfig) => input[k]?.trim() || prev[k] || "";
    const next = { clientId: pick("clientId"), clientSecret: pick("clientSecret"), tenantId: pick("tenantId") };
    if (!next.clientId || !next.clientSecret || !next.tenantId) return { ok: false, error: "Fill in all three the first time." };
    // Both ids are GUIDs. The usual slip is pasting the secret's ID in place of its value.
    const guid = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
    if (!guid.test(next.clientId) || !guid.test(next.tenantId)) return { ok: false, error: "The application ID and directory ID each look like 00000000-0000-0000-0000-000000000000." };
    if (guid.test(next.clientSecret)) return { ok: false, error: "That's the secret's ID. Paste the secret's Value instead." };
    await storePlatformJson("microsoft", next);
    revalidatePath("/portal/crm", "layout");
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}

/** Connects Calendly, or reconnects with the saved token when the field is blank. */
export async function connectCalendlyAction(input: { token: string }): Promise<ActionResult<{ event: string }>> {
  try {
    const session = await assertAdmin();
    const { eventName } = await connectCalendly(input.token.trim(), session.user.id);
    revalidatePath("/portal/crm/settings");
    return { ok: true, data: { event: eventName } };
  } catch (e) {
    return fail(e);
  }
}

export async function disconnectCalendlyAction(): Promise<ActionResult> {
  try {
    await assertAdmin();
    await disconnectCalendly();
    revalidatePath("/portal/crm/settings");
    return { ok: true };
  } catch (e) {
    return fail(e);
  }
}
