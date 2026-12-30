import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { PrintButton } from "@/components/print-button";
import { GutCheckReportView } from "@/components/portal/gut-check/report";
import { getActiveClient, requireCapability } from "@/lib/auth";
import { buildReport } from "@/lib/gut-check-report/model";
import { getDraft, getPublished } from "@/lib/gut-check-report/service";

export const metadata: Metadata = { title: "Gut Check", robots: { index: false, follow: false } };

/** The Gut Check on paper, without the portal menu. The portal layout doesn't run here, so this gate is the only one. */
export default async function GutCheckPrintPage({ searchParams }: { searchParams: Promise<{ client?: string; draft?: string }> }) {
  const sp = await searchParams;
  const client = await getActiveClient(sp.client);
  if (!client) redirect("/portal");
  const session = await requireCapability(client.id, "financials");
  const draft = session.isAdmin && sp.draft === "1";
  const inputs = draft ? (await getDraft(client.id)).inputs : (await getPublished(client.id))?.inputs;
  const back = `/portal/gut-check?client=${client.id}`;
  if (!inputs) redirect(back);

  return (
    <div className="portal-text min-h-screen bg-cream print:min-h-0 print:bg-white">
      <style>{`@page { size: letter landscape; margin: 0.4in; } @media print { html, body { background: #fff; } * { -webkit-print-color-adjust: exact; print-color-adjust: exact; } }`}</style>
      <div className="mx-auto max-w-5xl px-5 py-8 print:max-w-none print:p-0">
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3 print:hidden">
          <Link href={back} className="text-sm font-medium text-brand-700 underline-offset-4 hover:underline">← Back to the Gut Check</Link>
          <PrintButton />
        </div>
        <GutCheckReportView report={buildReport(inputs)} clientName={draft ? `Draft, not published · ${client.name}` : client.name} />
      </div>
    </div>
  );
}
