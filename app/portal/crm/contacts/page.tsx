import Link from "next/link";
import { requireStaff } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { PortalHeader, PortalShell, EmptyState } from "@/components/portal/ui";
import { ContactsToolbar } from "@/components/portal/crm/contacts-client";
import { listContacts } from "@/lib/crm/service";
import { contactName, contactInitials, LIFECYCLE_LABEL, type LifecycleStage } from "@/lib/crm/types";
import { relativeTime } from "@/lib/format";

export default async function ContactsPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; stage?: string; page?: string }>;
}) {
  // Every page checks for itself. Layouts don't run on every request.
  await requireStaff();
  const sp = await searchParams;
  const db = await createClient();
  const pageNum = Math.max(1, Number(sp.page ?? "1") || 1);
  const limit = 50;

  const { rows, count } = await listContacts(db, {
    search: sp.q,
    stage: (sp.stage as LifecycleStage) || undefined,
    limit,
    offset: (pageNum - 1) * limit,
  });

  const totalPages = Math.max(1, Math.ceil(count / limit));

  return (
    <PortalShell wide>
      <PortalHeader
        title="Contacts"
        subtitle={`${count} contact${count === 1 ? "" : "s"}`}
      />
      <ContactsToolbar />

      {rows.length === 0 ? (
        <div className="mt-6">
          <EmptyState
            title="No contacts found"
            body={sp.q || sp.stage ? "Try clearing your filters." : "Add one with New at the top, or import a CSV."}
          />
        </div>
      ) : (
        <div className="mt-4 overflow-x-auto rounded-2xl border border-line bg-white ring-soft">
          <table className="w-full min-w-[760px] text-sm">
            <thead>
              <tr className="border-b border-line text-left text-xs text-caption">
                <th className="px-5 py-2.5 font-medium">Name</th>
                <th className="px-5 py-2.5 font-medium">Company</th>
                <th className="px-5 py-2.5 font-medium">Stage</th>
                <th className="px-5 py-2.5 font-medium">Last contacted</th>
                <th className="px-5 py-2.5 font-medium">Next follow-up</th>
                <th className="px-5 py-2.5 font-medium">Score</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {rows.map((c) => (
                <tr key={c.id} className="group hover:bg-paper-soft">
                  <td className="px-5 py-2.5">
                    <Link href={`/portal/crm/contacts/${c.id}`} className="flex items-center gap-3">
                      <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-gradient-brand text-2xs font-bold text-white">
                        {contactInitials(c)}
                      </span>
                      <span>
                        <span className="block font-semibold text-ink group-hover:text-brand-700">
                          {contactName(c)}
                        </span>
                        {c.email ? <span className="block text-xs text-caption">{c.email}</span> : null}
                      </span>
                    </Link>
                  </td>
                  <td className="px-5 py-2.5 text-muted">{c.company ? <Link href={`/portal/crm/companies/${c.company.id}`} className="hover:text-ink hover:underline">{c.company.name}</Link> : ""}</td>
                  <td className="px-5 py-2.5">
                    <span className="rounded-full bg-paper-soft px-2.5 py-0.5 text-xs font-medium text-muted">
                      {LIFECYCLE_LABEL[c.lifecycle_stage] ?? c.lifecycle_stage}
                    </span>
                  </td>
                  <td className="px-5 py-2.5 text-muted">{c.last_contacted_at ? relativeTime(c.last_contacted_at) : "Never"}</td>
                  <td className="px-5 py-2.5">
                    {c.next_follow_up_at ? (
                      <span className={new Date(c.next_follow_up_at) < new Date() ? "font-semibold text-watch" : "text-muted"}>
                        {new Date(c.next_follow_up_at) < new Date() ? "Late, " : ""}{relativeTime(c.next_follow_up_at)}
                      </span>
                    ) : (
                      <span className="text-caption">None</span>
                    )}
                  </td>
                  <td className="px-5 py-2.5 font-semibold text-ink">{c.lead_score || ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {totalPages > 1 ? (
        <div className="mt-4 flex items-center justify-center gap-2 text-sm">
          {pageNum > 1 ? (
            <Link
              href={`/portal/crm/contacts?${new URLSearchParams({ ...(sp.q ? { q: sp.q } : {}), ...(sp.stage ? { stage: sp.stage } : {}), page: String(pageNum - 1) }).toString()}`}
              className="btn btn-sm btn-secondary"
            >
              ← Prev
            </Link>
          ) : null}
          <span className="text-caption">
            Page {pageNum} of {totalPages}
          </span>
          {pageNum < totalPages ? (
            <Link
              href={`/portal/crm/contacts?${new URLSearchParams({ ...(sp.q ? { q: sp.q } : {}), ...(sp.stage ? { stage: sp.stage } : {}), page: String(pageNum + 1) }).toString()}`}
              className="btn btn-sm btn-secondary"
            >
              Next →
            </Link>
          ) : null}
        </div>
      ) : null}
    </PortalShell>
  );
}
