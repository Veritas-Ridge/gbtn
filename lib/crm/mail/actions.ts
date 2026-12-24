"use server";

import { revalidatePath } from "next/cache";
import { unstable_rethrow } from "next/navigation";
import { assertStaff } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import type { ActionResult } from "../types";
import { disconnectMailbox, syncMailboxes } from "./sync";

// Each person controls only their own mailbox: the user id always comes from
// the session, never from the browser.

export async function readMyMailNow(): Promise<ActionResult<{ emails: number; meetings: number }>> {
  try {
    const session = await assertStaff();
    const r = await syncMailboxes(createAdminClient(), { userId: session.user.id, rereadAll: true });
    revalidatePath("/portal/crm");
    if (r.error) return { ok: false, error: r.error };
    return { ok: true, data: { emails: r.emails, meetings: r.meetings } };
  } catch (e) {
    unstable_rethrow(e);
    return { ok: false, error: e instanceof Error ? e.message : "Couldn't read your email." };
  }
}

export async function disconnectMyMail(): Promise<ActionResult> {
  try {
    const session = await assertStaff();
    await disconnectMailbox(createAdminClient(), session.user.id);
    revalidatePath("/portal/crm");
    return { ok: true };
  } catch (e) {
    unstable_rethrow(e);
    return { ok: false, error: e instanceof Error ? e.message : "Couldn't disconnect." };
  }
}
