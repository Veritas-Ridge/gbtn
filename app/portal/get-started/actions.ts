"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { assertCapability } from "@/lib/auth";
import { FILE_KINDS, MAX_FILE_BYTES, type FileKind } from "@/lib/gut-check-intake/model";
import { markOwnerDone, openIntake, touchIntake } from "@/lib/gut-check-intake/service";
import { createClient } from "@/lib/supabase/server";

export type StartState = { ok?: boolean; error?: string; message?: string };

const fileSchema = z.object({
  clientId: z.string().uuid(),
  storagePath: z.string().min(3).max(400),
  fileName: z.string().min(1).max(255),
  byteSize: z.number().int().nonnegative().max(MAX_FILE_BYTES),
  contentType: z.string().max(255).optional(),
  kind: z.enum(FILE_KINDS.map((k) => k.key) as [FileKind, ...FileKind[]]),
});

/** Records a file the browser already put in Storage. RLS checks the client again on insert. */
export async function recordStartFileAction(input: z.infer<typeof fileSchema>): Promise<StartState> {
  const p = fileSchema.safeParse(input);
  if (!p.success) return { error: "That file couldn't be saved. Files can be up to 25 MB." };
  const d = p.data;
  // The prefix is authorization: it's what keeps a file inside its own client.
  if (!d.storagePath.startsWith(`${d.clientId}/`) || d.storagePath.includes("..")) return { error: "That file couldn't be saved." };
  let userId: string;
  try {
    userId = (await assertCapability(d.clientId, "manage_users")).user.id;
  } catch {
    return { error: "Not authorized." };
  }
  const kind = FILE_KINDS.find((k) => k.key === d.kind)!;
  const { error } = await (await createClient()).from("documents").insert({
    client_id: d.clientId,
    uploaded_by: userId,
    storage_path: d.storagePath,
    file_name: d.fileName,
    byte_size: d.byteSize,
    content_type: d.contentType ?? null,
    category: kind.category,
    title: kind.label,
  });
  if (error) {
    console.error("[get-started] file:", error.message);
    return { error: "That file couldn't be saved. Try again." };
  }
  await touchIntake(d.clientId);
  revalidatePath("/portal/get-started");
  revalidatePath("/portal/documents");
  return { ok: true, message: `${d.fileName} uploaded.` };
}

export async function finishStartAction(clientId: string): Promise<StartState> {
  if (!z.string().uuid().safeParse(clientId).success) return { error: "Unknown company." };
  try {
    await assertCapability(clientId, "manage_users");
  } catch {
    return { error: "Not authorized." };
  }
  try {
    if (!(await openIntake(clientId)) || !(await markOwnerDone(clientId))) return { error: "Your review has already happened." };
  } catch (e) {
    console.error("[get-started] done:", e instanceof Error ? e.message : "failed");
    return { error: "That didn't save. Try again." };
  }
  revalidatePath("/portal/get-started");
  revalidatePath("/portal");
  return { ok: true, message: "Thank you. We'll take it from here." };
}
