import { NextResponse } from "next/server";
import { authorizeCron } from "@/lib/cron-auth";
import { runDue } from "@/lib/gut-check-intake/service";

// Every five minutes: set up any booked Gut Check that isn't, then build the
// assessments that are due. Read only against every connected system.
//
// Two drivers, per the repo's cron convention: the vercel.json entry, and the
// pg_cron job 'gut-check' (migration 0051) calling run_cron_endpoint.
export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function GET(req: Request) {
  if (!(await authorizeCron(req))) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  try {
    return NextResponse.json({ ok: true, ...(await runDue()) });
  } catch (e) {
    console.error("[gut-check cron]", e instanceof Error ? e.message : "failed");
    return NextResponse.json({ ok: false, error: "run failed" }, { status: 500 });
  }
}
