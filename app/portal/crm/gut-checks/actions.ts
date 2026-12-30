"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { assertAdmin } from "@/lib/auth";
import type { ActionResult } from "@/lib/crm/types";
import { buildOne, setReviewed, startByHand } from "@/lib/gut-check-intake/service";

const id = z.string().uuid();

/** Platform admins only: this is a prospect's own financial data. */
async function run<T>(value: string, fn: (id: string, userId: string) => Promise<ActionResult<T>>): Promise<ActionResult<T>> {
  let userId: string;
  try {
    userId = (await assertAdmin()).user.id;
  } catch {
    return { ok: false, error: "Not authorized." };
  }
  if (!id.safeParse(value).success) return { ok: false, error: "Gut Check not found." };
  try {
    const out = await fn(value, userId);
    revalidatePath("/portal/crm/gut-checks");
    revalidatePath("/portal/crm");
    return out;
  } catch (e) {
    console.error("[gut-checks]", e instanceof Error ? e.message : "failed");
    return { ok: false, error: "That didn't work. Refresh and try again." };
  }
}

export async function setUpGutCheck(submissionId: string): Promise<ActionResult<{ id: string }>> {
  return run(submissionId, async (s) => ({ ok: true, data: { id: await startByHand(s) } }));
}

export async function buildGutCheck(intakeId: string): Promise<ActionResult> {
  return run(intakeId, async (i) => {
    const why = await buildOne(i, true);
    revalidatePath(`/portal/crm/gut-checks/${i}`);
    return why ? { ok: false, error: why } : { ok: true };
  });
}

export async function markGutCheckReviewed(intakeId: string, reviewed: boolean): Promise<ActionResult> {
  return run(intakeId, async (i, userId) => {
    await setReviewed(i, userId, reviewed === true);
    revalidatePath(`/portal/crm/gut-checks/${i}`);
    return { ok: true };
  });
}
