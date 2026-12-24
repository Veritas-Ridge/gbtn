import { assertStaff } from "@/lib/auth";
import { packetTitle, renderDocs } from "@/lib/crm/agreements/model";
import { buildPacketPdf } from "@/lib/crm/agreements/pdf";
import { getAgreementForDeal, toContent } from "@/lib/crm/agreements/service";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Working copy of a packet, always marked DRAFT. The copy that is sent is built
// by sendAgreementAction; the signed one is served from Documents.
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  // Layouts don't run for route handlers, so this is the only role check.
  try {
    await assertStaff();
  } catch {
    return new Response("Not allowed.", { status: 403 });
  }
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new Response("Not found.", { status: 404 });
  try {
    const a = await getAgreementForDeal(createAdminClient(), id);
    if (!a) return new Response("Not found.", { status: 404 });
    const content = toContent(a);
    const { bytes } = await buildPacketPdf(renderDocs(content), { title: packetTitle(content), draft: true });
    return new Response(Buffer.from(bytes), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `inline; filename="${packetTitle(content)} (draft).pdf"`,
        "Cache-Control": "private, no-store",
      },
    });
  } catch (e) {
    console.error("[agreements] pdf", e instanceof Error ? e.name : "error");
    return new Response("Couldn't build the PDF.", { status: 500 });
  }
}
