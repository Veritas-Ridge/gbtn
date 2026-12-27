"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { assertAdmin, assertCapability } from "@/lib/auth";
import { getFeed, setFeedMode, syncFeed } from "@/lib/ops/feed";

export type FeedState = { ok?: boolean; error?: string; message?: string };

function refreshPages() {
  for (const p of ["install-pipeline", "orders-pipeline", "speed-to-install", "status-hygiene"]) {
    revalidatePath(`/portal/ops-reports/${p}`);
  }
  revalidatePath("/portal/operational-levers");
  revalidatePath("/portal/briefing");
}

/** Anyone who may upload an export may refresh. */
export async function refreshFeedAction(clientId: string): Promise<FeedState> {
  if (!z.string().uuid().safeParse(clientId).success) return { error: "Pick a client first." };
  try {
    await assertCapability(clientId, "ops");
  } catch {
    return { error: "Not authorized." };
  }
  const res = await syncFeed(clientId);
  refreshPages();
  return res.ok ? { ok: true, message: res.message } : { error: res.message };
}

/** Which data every report reads is GBTN's call, so this is admin only. */
export async function setFeedModeAction(clientId: string, mode: "preview" | "live"): Promise<FeedState> {
  if (!z.string().uuid().safeParse(clientId).success || (mode !== "preview" && mode !== "live")) {
    return { error: "Pick a client first." };
  }
  try {
    await assertAdmin();
  } catch {
    return { error: "Admins only." };
  }
  try {
    const feed = await getFeed(clientId);
    if (mode === "live" && !feed?.current_run) return { error: "Refresh from Razzle once before switching." };
    await setFeedMode(clientId, mode);
  } catch (e) {
    console.error("feed mode:", e);
    return { error: "The switch could not be saved." };
  }
  refreshPages();
  return {
    ok: true,
    message: mode === "live" ? "The reports now read Razzle." : "The reports now read the last uploaded export.",
  };
}
