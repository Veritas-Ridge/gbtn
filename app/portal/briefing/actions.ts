"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAdmin } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { loadFinancialItems, periodsFrom } from "@/lib/financials/source";
import { buildBooksRead } from "@/lib/briefing/books";
import { loadOperating } from "@/lib/briefing/sources";
import { BRIEFING_SYSTEM, buildBriefingPrompt } from "@/lib/ai/briefing-prompt";
import { generateBriefing } from "@/lib/ai/anthropic";

export type GenerateState = { ok?: boolean; error?: string; message?: string };

// Platform-admin only: generating hits GBTN's paid Anthropic key, so a client
// viewing the tab never triggers a charge — they read the last stored summary.
export async function generateBriefingAction(
  _prev: GenerateState,
  formData: FormData
): Promise<GenerateState> {
  let session;
  try {
    session = await requireAdmin();
  } catch {
    return { error: "Admins only." };
  }

  const clientId = String(formData.get("clientId") ?? "");
  if (!z.string().uuid().safeParse(clientId).success) return { error: "Bad client." };

  const admin = createAdminClient();
  // The same loader as the page, so the AI writes from the numbers on screen.
  const src = await loadFinancialItems(admin, clientId);
  const books = buildBooksRead(src.items, periodsFrom(src));
  if (!books) return { error: "No financials loaded for this client yet." };
  const operating = await loadOperating(clientId, src.items);

  const result = await generateBriefing(BRIEFING_SYSTEM, buildBriefingPrompt(books, operating));
  if (!result.ok) {
    if (result.reason === "no_key") {
      return { error: "No Anthropic key is configured. Add it under Admin → Integrations." };
    }
    return { error: result.message };
  }

  const { error } = await admin.from("ai_summaries").insert({
    client_id: clientId,
    kind: "cfo_briefing",
    content: result.text,
    model: result.model,
    generated_by: session.user.id,
  });
  if (error) return { error: error.message };

  revalidatePath("/portal/briefing");
  return { ok: true, message: "Briefing generated." };
}
