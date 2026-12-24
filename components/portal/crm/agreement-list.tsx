import Link from "next/link";
import { KIND_LABEL, STATUS_LABEL } from "@/lib/crm/agreements/model";
import type { AgreementListRow } from "@/lib/crm/agreements/service";
import { envelopeStatusLabel } from "@/lib/esign/types";
import { Badge } from "./ui";

const day = (s: string) => new Date(s).toLocaleDateString("en-US", { timeZone: "America/Phoenix", month: "short", day: "numeric", year: "numeric" });

export function AgreementList({ rows, empty, hideCompany = false }: { rows: AgreementListRow[]; empty: string; hideCompany?: boolean }) {
  if (!rows.length) return <p className="text-sm text-muted">{empty}</p>;
  return (
    <ul className="divide-y divide-line rounded-2xl border border-line bg-white ring-soft">
      {rows.map((r) => {
        const closed = r.status === "sent" && r.envelope && ["declined", "voided", "expired"].includes(r.envelope.status);
        const what = r.kind === "msa" ? KIND_LABEL.msa : `${r.kind === "sow" ? "SOW" : KIND_LABEL.msa_sow} ${r.sow_number ?? ""}`.trim();
        return (
          <li key={r.id}>
            <Link href={`/portal/crm/deals/${r.deal_id}/agreement`} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-3.5 hover:bg-paper-soft">
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold text-ink">{hideCompany ? what : r.company?.name ?? "Company"}</span>
                <span className="block text-xs text-muted">{hideCompany ? r.deal?.title : `${what}, ${r.deal?.title ?? ""}`}</span>
              </span>
              <Badge tone={closed ? "red" : r.status === "signed" ? "green" : r.status === "sent" ? "blue" : r.status === "review" ? "amber" : "neutral"}>
                {r.status === "sent" && r.envelope ? envelopeStatusLabel(r.envelope.status) : STATUS_LABEL[r.status]}
              </Badge>
              <span className="text-xs text-muted">{day(r.signed_at ?? r.sent_at ?? r.updated_at)}</span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
