import Link from "next/link";
import { notFound } from "next/navigation";
import { requireStaff } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { PortalShell } from "@/components/portal/ui";
import { ContactWorkspace } from "@/components/portal/crm/contact-workspace";
import {
  getContact,
  getContactTimeline,
  getContactTasks,
  getContactDeals,
  getContactCases,
  getLastEnrollment,
  listCompanies,
} from "@/lib/crm/service";
import { getFoundThrough } from "@/lib/crm/lead-report";
import { contactName, contactInitials } from "@/lib/crm/types";

export default async function ContactDetail({ params }: { params: Promise<{ id: string }> }) {
  // Every page checks for itself. Layouts don't run on every request.
  await requireStaff();
  const { id } = await params;
  const db = await createClient();
  const contact = await getContact(db, id);
  if (!contact) notFound();

  const [timeline, tasks, deals, cases, lastEnrollment, companies, found] = await Promise.all([
    getContactTimeline(db, id),
    getContactTasks(db, id),
    getContactDeals(db, id),
    getContactCases(db, id),
    getLastEnrollment(db, id),
    listCompanies(db),
    getFoundThrough(db, contact),
  ]);

  return (
    <PortalShell wide>
      <Link href="/portal/crm/contacts" className="text-sm text-muted hover:text-ink">
        ← All contacts
      </Link>
      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-3">
        <span aria-hidden="true" className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-steel text-base font-bold text-white">
          {contactInitials(contact)}
        </span>
        <div className="min-w-0">
          <h1 className="text-[26px] font-bold leading-tight tracking-tight text-ink">{contactName(contact)}</h1>
          <p className="mt-0.5 text-sm text-muted">
            {contact.title}
            {contact.title && contact.company ? ", " : null}
            {contact.company ? (
              <Link href={`/portal/crm/companies/${contact.company.id}`} className="font-medium text-brand-700 hover:underline">{contact.company.name}</Link>
            ) : null}
            {!contact.title && !contact.company ? "No company yet" : null}
          </p>
        </div>
        <div className="flex flex-wrap gap-2 sm:ml-auto">
          {contact.phone ? <a href={`tel:${contact.phone}`} className="btn btn-sm btn-secondary">{contact.phone}</a> : null}
          {contact.email ? <a href={`mailto:${contact.email}`} className="btn btn-sm btn-secondary">{contact.email}</a> : null}
        </div>
      </div>

      <ContactWorkspace
        contact={contact}
        timeline={timeline}
        tasks={tasks}
        deals={deals}
        cases={cases}
        lastEnrollment={lastEnrollment}
        found={found}
        companies={companies.map((c) => ({ id: c.id, name: c.name }))}
      />
    </PortalShell>
  );
}
