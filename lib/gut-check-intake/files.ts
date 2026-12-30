import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { guessCategory, normalizeLabel } from "@/lib/financials/categories";
import { computePL, money, percent } from "@/lib/financials/metrics";
import { parseWorkbook } from "@/lib/financials/parse";
import { FILE_KINDS, type FileRead, type SourceLine } from "./model";

// Reads what a prospect uploaded. A profit and loss or balance sheet in Excel or
// CSV is totalled by the same keyword rules as the Financials importer, for the
// staff draft only: nothing here is saved to the client's financial tables.
// Everything else is listed so a person knows to open it.

const MAX_READ_BYTES = 10 * 1024 * 1024;
const SHEET = /\.(xlsx|xlsm|xls|csv)$/i;
const m = (v: number) => money(v);
const p = (v: number | null) => (v == null ? "not available" : percent(v));

function readSheet(name: string, kind: "pl" | "bs", buffer: Buffer): FileRead | null {
  const sheet = parseWorkbook(buffer);
  if (!sheet.columns.length) return null;
  const total = sheet.columns.findIndex((c) => /\btotal\b/i.test(c.header));
  const col = total >= 0 ? total : sheet.suggestedColumn;
  const unmatched: string[] = [];
  const items = sheet.rows.flatMap((r) => {
    const amount = r.values[col];
    if (amount == null) return [];
    const category = guessCategory(kind, r.rawLabel);
    if (category !== "exclude") return [{ category, amount }];
    if (amount !== 0 && !/\b(total|subtotal|gross profit|net|operating income)\b/.test(normalizeLabel(r.rawLabel))) unmatched.push(r.rawLabel.slice(0, 80));
    return [];
  });
  const base = { name, kind, column: sheet.columns[col].header.slice(0, 60), unmatched: unmatched.slice(0, 40) };
  const missed = unmatched.length ? [`Lines left out because they couldn't be sorted: ${unmatched.length}.`] : [];

  if (kind === "pl") {
    const pl = computePL(items as Parameters<typeof computePL>[0]);
    if (pl.revenue <= 0) return null;
    return {
      ...base,
      facts: [
        `Revenue ${m(pl.revenue)}, direct costs ${m(pl.cogs)}, gross margin ${p(pl.grossMargin)}.`,
        `Overhead ${m(pl.opex)}, EBITDA ${m(pl.ebitda)}, EBITDA margin ${p(pl.ebitdaMargin)}.`,
        ...missed,
      ],
    };
  }
  const sum = (key: string) => items.filter((i) => i.category === key).reduce((t, i) => t + i.amount, 0);
  if (!items.length) return null;
  return {
    ...base,
    facts: [
      `Cash ${m(sum("cash"))}, owed by customers ${m(sum("accounts_receivable"))}, owed to suppliers ${m(sum("accounts_payable"))}.`,
      `Long term debt ${m(sum("non_current_liability"))}, other short term liabilities ${m(sum("other_current_liability"))}.`,
      ...missed,
    ],
  };
}

export async function readFiles(db: SupabaseClient, clientId: string): Promise<{ reads: FileRead[]; sources: SourceLine[] }> {
  const { data, error } = await db
    .from("documents")
    .select("file_name, storage_path, byte_size, title, category")
    .eq("client_id", clientId)
    .order("created_at", { ascending: false })
    .limit(30);
  if (error) throw new Error(`documents: ${error.message}`);

  const reads: FileRead[] = [];
  const sources: SourceLine[] = [];
  for (const d of data ?? []) {
    const name = d.file_name as string;
    const kind = FILE_KINDS.find((k) => k.label === d.title);
    const label = kind?.label ?? (d.category as string | null) ?? "File";
    if (kind?.key !== "pl" && kind?.key !== "bs") {
      sources.push({ name: label, state: "attached", detail: `${name}. Open it in Documents.` });
      continue;
    }
    if (!SHEET.test(name) || Number(d.byte_size) > MAX_READ_BYTES) {
      sources.push({ name: label, state: "attached", detail: `${name}. Not a spreadsheet the portal can read, so open it in Documents.` });
      continue;
    }
    let read: FileRead | null = null;
    try {
      const file = await db.storage.from("client-files").download(d.storage_path as string);
      if (file.error || !file.data) throw new Error(file.error?.message ?? "no file");
      read = readSheet(name, kind.key, Buffer.from(await file.data.arrayBuffer()));
    } catch (e) {
      console.error("[gut-check-intake] file read:", e instanceof Error ? e.message : "failed");
    }
    if (read) reads.push(read);
    sources.push(
      read
        ? { name: label, state: "read", detail: `${name}. Totals below were read by keyword from column "${read.column}", so check them against the file.` }
        : { name: label, state: "attached", detail: `${name}. The totals couldn't be picked out, so open it in Documents.` }
    );
  }
  return { reads, sources };
}
