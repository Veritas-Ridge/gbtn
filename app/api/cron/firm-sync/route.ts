import { NextResponse } from "next/server";
import { authorizeCron } from "@/lib/cron-auth";
import { syncFirmBilling } from "@/lib/crm/billing/service";
import { createAdminClient } from "@/lib/supabase/admin";

// Nightly: refresh the copy of GBTN's own QuickBooks invoices (read only).
// Drivers: vercel.json and the pg_cron job 'firm-sync' (migration 0044).
export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function GET(req: Request) {
  if (!(await authorizeCron(req))) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  try {
    return NextResponse.json({ ok: true, ...(await syncFirmBilling(createAdminClient())) });
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : "sync failed" }, { status: 500 });
  }
}
