import { NextResponse } from "next/server";
import { authorizeCron } from "@/lib/cron-auth";
import { syncMailboxes } from "@/lib/crm/mail/sync";
import { createAdminClient } from "@/lib/supabase/admin";

// Every 10 minutes: email subjects and meetings with CRM contacts (read only).
// Drivers: vercel.json and the pg_cron job 'mail-sync' (migration 0044).
export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function GET(req: Request) {
  if (!(await authorizeCron(req))) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  try {
    return NextResponse.json({ ok: true, ...(await syncMailboxes(createAdminClient())) });
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : "sync failed" }, { status: 500 });
  }
}
