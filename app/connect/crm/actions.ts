"use server";

import { cookies } from "next/headers";
import { redirect, unstable_rethrow } from "next/navigation";
import { z } from "zod";
import { getSession } from "@/lib/auth";
import { acceptSignup, CLAIM_COOKIE, CLAIM_PATH, finishInstall, openPending, requestSignup } from "@/lib/operating/crm-install";
import { createClient } from "@/lib/supabase/server";

export type ConnectState = { ok?: boolean; error?: string; email?: string };
const OOPS = "Something went wrong. Try again in a minute.";
const claimOf = async () => (await cookies()).get(CLAIM_COOKIE)?.value;

const signup = z.object({
  name: z.string().trim().min(1, "Add your name.").max(120),
  company: z.string().trim().min(1, "Add your company's name.").max(120),
  email: z.string().trim().toLowerCase().email("Enter a valid email.").max(200),
});

/** Public: the claim cookie is the permission. */
export async function signupAction(_prev: ConnectState, form: FormData): Promise<ConnectState> {
  const p = signup.safeParse({ name: form.get("name"), company: form.get("company"), email: form.get("email") });
  if (!p.success) return { error: p.error.issues[0]?.message ?? "Check the details." };
  try {
    const res = await requestSignup(await claimOf(), p.data);
    return res.ok ? { ok: true, email: p.data.email } : { error: res.error };
  } catch (e) {
    console.error("[connect/crm] signup:", e instanceof Error ? e.message : "failed");
    return { error: OOPS };
  }
}

/** Public: the token in the emailed link is the permission. It makes a login and attaches nothing. */
export async function passwordAction(token: string, _prev: ConnectState, form: FormData): Promise<ConnectState> {
  const password = String(form.get("password") ?? "");
  if (password.length < 8 || password.length > 72) return { error: "Use 8 to 72 characters." };
  if (password !== String(form.get("confirm") ?? "")) return { error: "Those passwords don't match." };
  let to = "/connect/crm?problem=other_browser";
  try {
    const res = await acceptSignup(String(token), password);
    if (!res.ok) return { error: res.error };
    const { error } = await (await createClient()).auth.signInWithPassword({ email: res.email, password });
    const here = await openPending(await claimOf());
    // Signed in or not, the next page asks for whatever is still missing.
    if (here?.id === res.pendingId) to = error ? "/login?redirect=%2Fconnect%2Fcrm" : "/connect/crm";
  } catch (e) {
    unstable_rethrow(e);
    console.error("[connect/crm] password:", e instanceof Error ? e.message : "failed");
    return { error: OOPS };
  }
  redirect(to);
}

/** Signed in, and an admin of the workspace: finishInstall checks both. */
export async function finishAction(_prev: ConnectState, form: FormData): Promise<ConnectState> {
  let clientId: string;
  try {
    const session = await getSession();
    if (!session) return { error: "Sign in first." };
    const choice = String(form.get("workspace") ?? "");
    const newName = String(form.get("company") ?? "").trim();
    if (choice === "new" && (!newName || newName.length > 120)) return { error: "Add your company's name." };
    if (choice !== "new" && !z.string().uuid().safeParse(choice).success) return { error: "Choose a workspace." };
    const res = await finishInstall(await claimOf(), session, choice === "new" ? { newName } : { clientId: choice });
    if (!res.ok) return { error: res.error };
    clientId = res.clientId;
    (await cookies()).delete({ name: CLAIM_COOKIE, path: CLAIM_PATH });
  } catch (e) {
    unstable_rethrow(e);
    console.error("[connect/crm] finish:", e instanceof Error ? e.message : "failed");
    return { error: OOPS };
  }
  redirect(`/portal/pipeline?client=${clientId}&crm=connected`);
}
