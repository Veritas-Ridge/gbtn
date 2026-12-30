"use server";

import { revalidatePath } from "next/cache";
import { assertAdmin } from "@/lib/auth";
import { parseInputs } from "@/lib/gut-check-report/model";
import { saveReport, unpublishReport } from "@/lib/gut-check-report/service";

// Portal action contract: { ok?, error?, message? }, never throw to the client.
export type GutCheckActionState = { ok?: boolean; error?: string; message?: string };

const UUID = /^[0-9a-f-]{36}$/i;
const fail = (e: unknown): GutCheckActionState => ({ error: e instanceof Error ? e.message : "Something went wrong." });
const refresh = () => {
  revalidatePath("/portal/gut-check");
  revalidatePath("/portal/os");
};

/** Save GBTN's draft, and publish it to the client when asked. GBTN admins only. */
export async function saveGutCheckAction(clientId: string, raw: unknown, publish: boolean): Promise<GutCheckActionState> {
  if (!UUID.test(clientId)) return { error: "Unknown client." };
  try {
    const session = await assertAdmin();
    const parsed = parseInputs(raw);
    if (!parsed.ok) return { error: parsed.error };
    await saveReport(clientId, parsed.inputs, session.user.id, publish === true);
    refresh();
    return { ok: true, message: publish ? "Published. The client can see it now." : "Draft saved. The client can't see it." };
  } catch (e) {
    return fail(e);
  }
}

/** Take the report down. GBTN admins only. The draft stays. */
export async function unpublishGutCheckAction(clientId: string): Promise<GutCheckActionState> {
  if (!UUID.test(clientId)) return { error: "Unknown client." };
  try {
    await assertAdmin();
    await unpublishReport(clientId);
    refresh();
    return { ok: true, message: "Taken down. Your draft is still here." };
  } catch (e) {
    return fail(e);
  }
}
