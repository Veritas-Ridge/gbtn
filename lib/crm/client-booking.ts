import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { findContactByEmail } from "@/lib/crm/service";
import { findUserByEmail } from "@/lib/portal-invites/service";
import { loaded } from "@/lib/supabase/read";

/**
 * Marks someone with a login at an active client as a customer before their
 * booking is saved. crm_ingest_booking() opens a sales deal for anyone it can't
 * tell is a customer, and most client logins were never tied to one in the CRM.
 *
 * Only a real login counts, never anything in the link they booked from. Never
 * throws: a booking matters more than which list the person lands on.
 */
export async function recogniseClient(
  db: SupabaseClient,
  b: { email: string; first_name: string; last_name: string; phone: string }
): Promise<void> {
  try {
    const user = await findUserByEmail(db, b.email);
    if (!user) return;

    const { data: seats } = loaded(
      "their logins",
      await db.from("memberships").select("client_id, clients!inner(status)").eq("user_id", user.id).eq("clients.status", "active")
    );
    const clientIds = (seats ?? []).map((s) => s.client_id as string);
    if (!clientIds.length) return;

    const { data: companies } = loaded(
      "their company",
      await db.from("crm_companies").select("id").in("client_id", clientIds).is("archived_at", null).order("created_at").limit(1)
    );
    const companyId = (companies?.[0]?.id as string | undefined) ?? null;

    const contact = await findContactByEmail(db, b.email);
    if (contact) {
      loaded(
        "the contact",
        await db
          .from("crm_contacts")
          .update({ lifecycle_stage: "customer", company_id: contact.company_id ?? companyId })
          .eq("id", contact.id)
      );
      return;
    }
    loaded(
      "the contact",
      await db.from("crm_contacts").insert({
        first_name: b.first_name || null,
        last_name: b.last_name || null,
        email: b.email,
        phone: b.phone || null,
        company_id: companyId,
        lifecycle_stage: "customer",
        source: "portal",
      })
    );
  } catch (e) {
    console.error("calendly webhook: could not check for a client login:", e instanceof Error ? e.message : "failed");
  }
}
