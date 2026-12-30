"use server";

import { assertStaff } from "@/lib/auth";
import { loaded } from "@/lib/supabase/read";
import { createClient } from "@/lib/supabase/server";
import { contactName, type ActionResult } from "./types";

export type FoundRecord = { kind: "contact" | "company" | "deal"; id: string; name: string; detail: string | null };

const EACH = 5;

/** Contacts, companies and deals by name, for the search box and the New forms. */
export async function searchRecords(text: string, kinds: FoundRecord["kind"][] = ["contact", "company", "deal"]): Promise<ActionResult<FoundRecord[]>> {
  try {
    await assertStaff();
    // Letters that mean something to the filter language are dropped, so typed text can only ever be text.
    const words = String(text).slice(0, 80).replace(/[%_,()"\\*:]/g, " ").trim().split(/\s+/).filter(Boolean).slice(0, 4);
    if (words.join("").length < 2) return { ok: true, data: [] };
    const db = await createClient();

    const contacts = async (): Promise<FoundRecord[]> => {
      if (!kinds.includes("contact")) return [];
      let q = db.from("crm_contacts").select("id, first_name, last_name, email, company:crm_companies(name)").order("updated_at", { ascending: false }).limit(EACH);
      // Each word has to match something, so "dana reyes" finds first and last name together.
      for (const w of words) q = q.or(`first_name.ilike.%${w}%,last_name.ilike.%${w}%,email.ilike.%${w}%,phone.ilike.%${w}%`);
      const { data } = loaded("contacts", await q);
      return (data ?? []).map((c) => {
        const company = c.company as unknown as { name: string } | null;
        return { kind: "contact", id: c.id as string, name: contactName(c), detail: company?.name ?? (c.email as string | null) };
      });
    };
    const companies = async (): Promise<FoundRecord[]> => {
      if (!kinds.includes("company")) return [];
      let q = db.from("crm_companies").select("id, name, industry").is("archived_at", null).order("name").limit(EACH);
      for (const w of words) q = q.ilike("name", `%${w}%`);
      const { data } = loaded("companies", await q);
      return (data ?? []).map((c) => ({ kind: "company", id: c.id as string, name: c.name as string, detail: c.industry as string | null }));
    };
    const deals = async (): Promise<FoundRecord[]> => {
      if (!kinds.includes("deal")) return [];
      let q = db.from("crm_deals").select("id, title, status, company:crm_companies(name)").order("updated_at", { ascending: false }).limit(EACH);
      for (const w of words) q = q.ilike("title", `%${w}%`);
      const { data } = loaded("deals", await q);
      return (data ?? []).map((d) => {
        const company = d.company as unknown as { name: string } | null;
        const state = d.status === "open" ? null : d.status === "won" ? "Won" : "Lost";
        return { kind: "deal", id: d.id as string, name: d.title as string, detail: [company?.name, state].filter(Boolean).join(", ") || null };
      });
    };
    return { ok: true, data: (await Promise.all([contacts(), companies(), deals()])).flat() };
  } catch (e) {
    console.error("[crm-search]", e instanceof Error ? e.message : "failed");
    return { ok: false, error: "Search didn't work. Try again." };
  }
}
