import { NextResponse } from "next/server";
import { authorizeCron } from "@/lib/cron-auth";
import { syncAllFeeds } from "@/lib/ops/feed";

// The morning Razzle pull behind Ops Reports and the Operational Levers. Read
// only on Razzle's side. A pull that fails keeps the last good one on screen.
//
// Two drivers, per the repo's cron convention: the vercel.json entry, and the
// pg_cron job 'ops-feed' (migration 0048) calling run_cron_endpoint with the
// DB-held secret. authorizeCron accepts either secret and fails closed.
export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function GET(req: Request) {
  if (!(await authorizeCron(req))) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  try {
    const result = await syncAllFeeds();
    return NextResponse.json({ ok: result.failed === 0, ...result }, { status: result.failed ? 500 : 200 });
  } catch (e) {
    console.error("cron/ops-feed:", e);
    return NextResponse.json({ ok: false, error: "refresh failed" }, { status: 500 });
  }
}
