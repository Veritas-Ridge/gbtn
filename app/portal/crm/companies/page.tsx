import Link from "next/link";
import { requireStaff } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { PortalHeader, PortalShell, EmptyState } from "@/components/portal/ui";
import { listCompanies } from "@/lib/crm/service";

export default async function CompaniesPage({ searchParams }: { searchParams: Promise<{ archived?: string }> }) {
  // Every page checks for itself. Layouts don't run on every request.
  await requireStaff();
  const archived = (await searchParams).archived === "1";
  const db = await createClient();
  const companies = await listCompanies(db, undefined, { archived });

  return (
    <PortalShell wide>
      <PortalHeader
        title={archived ? "Archived companies" : "Companies"}
        subtitle={`${companies.length} compan${companies.length === 1 ? "y" : "ies"}`}
        actions={
          <Link href={archived ? "/portal/crm/companies" : "/portal/crm/companies?archived=1"} className="btn btn-sm btn-secondary">
            {archived ? "Back to live companies" : "Show archived"}
          </Link>
        }
      />
      {companies.length === 0 ? (
        <div className="mt-5">
          <EmptyState title={archived ? "Nothing archived" : "No companies yet"} body={archived ? "Junk leads and companies you put away show here." : "Add one with New at the top. Importing contacts creates their companies for you."} />
        </div>
      ) : (
        <div className="mt-5 overflow-x-auto rounded-2xl border border-line bg-white ring-soft">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-line text-left text-xs text-caption">
                <th className="px-5 py-2.5 font-medium">Name</th>
                <th className="hidden px-5 py-2.5 font-medium sm:table-cell">Industry</th>
                <th className="hidden px-5 py-2.5 font-medium md:table-cell">Website</th>
                <th className="px-5 py-2.5 font-medium">Phone</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {companies.map((c) => (
                <tr key={c.id} className="group hover:bg-paper-soft">
                  <td className="px-5 py-2.5">
                    <Link href={`/portal/crm/companies/${c.id}`} className="font-semibold text-ink group-hover:text-brand-700">{c.name}</Link>
                    {c.client_id ? <span className="ml-2 rounded-full bg-steel-tint px-2 py-0.5 text-2xs font-semibold text-steel">Client</span> : null}
                  </td>
                  <td className="hidden px-5 py-2.5 text-muted sm:table-cell">{c.industry}</td>
                  <td className="hidden px-5 py-2.5 text-muted md:table-cell">{c.domain ?? c.website?.replace(/^https?:\/\/(www\.)?/, "")}</td>
                  <td className="whitespace-nowrap px-5 py-2.5">{c.phone ? <a href={`tel:${c.phone}`} className="text-muted hover:text-ink hover:underline">{c.phone}</a> : null}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </PortalShell>
  );
}
