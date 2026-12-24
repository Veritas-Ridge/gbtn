"use server";

import { headers } from "next/headers";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { sendEmail, emailLayout, CONTACT_NOTIFY_TO } from "@/lib/email";
import { ingestFormSubmission } from "@/lib/crm/service";
import { looksLikePitch } from "@/lib/spam";
import { attributionMeta, describeAttribution, parseAttribution } from "@/lib/attribution";

export type ContactState = { ok?: boolean; error?: string };

const schema = z.object({
  name: z.string().trim().min(1, "Please add your name.").max(120),
  email: z.string().trim().email("Enter a valid email."),
  company: z.string().trim().max(160).optional(),
  revenue: z.string().trim().max(60).optional(),
  message: z.string().trim().min(1, "Add a short message.").max(5000),
  heardFrom: z.string().trim().max(200).optional(),
});

function esc(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

export async function submitContactAction(
  _prev: ContactState,
  formData: FormData
): Promise<ContactState> {
  // Honeypot: real users never fill this hidden field. Pretend success.
  if (String(formData.get("website") ?? "")) return { ok: true };

  const parsed = schema.safeParse({
    name: formData.get("name"),
    email: formData.get("email"),
    company: formData.get("company") || undefined,
    revenue: formData.get("revenue") || undefined,
    message: formData.get("message"),
    heardFrom: formData.get("heardFrom") || undefined,
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Please check the form." };
  }
  const d = parsed.data;
  // Never a reason to reject a lead: a bad value just reads as unknown.
  const visit = parseAttribution(formData.get("attribution"));
  const origin = describeAttribution(visit, d.heardFrom);

  const userAgent = (await headers()).get("user-agent")?.slice(0, 500) ?? null;

  // 1. Persist first — the lead must survive even if email later fails.
  let submissionId: string | null = null;
  let pitch = false;
  try {
    const admin = createAdminClient();
    const { data, error } = await admin
      .from("contact_submissions")
      .insert({
        name: d.name,
        email: d.email,
        company: d.company ?? null,
        revenue_stage: d.revenue ?? null,
        message: d.message,
        user_agent: userAgent,
      })
      .select("id")
      .single();
    if (error) throw new Error(error.message);
    submissionId = data?.id ?? null;

    // A sales pitch is still saved and emailed, so a wrong guess is never lost.
    // It only gets a different subject and stays out of the CRM.
    pitch = await looksLikePitch(d);

    // Mirror the lead into the CRM (best-effort; never blocks the submission).
    if (!pitch) {
      await ingestFormSubmission(admin, {
        name: d.name,
        email: d.email,
        company: d.company ?? null,
        revenue: d.revenue ?? null,
        message: [d.message, origin.map(([k, v]) => `${k}: ${v}`).join("\n")].filter(Boolean).join("\n\n"),
        submissionId,
        meta: { attribution: attributionMeta(visit, d.heardFrom) },
      });
    }
  } catch {
    return {
      error:
        "Something went wrong saving your message. Please email us directly at " +
        CONTACT_NOTIFY_TO + ".",
    };
  }

  // 2. Notify by email (best-effort). Record whether it sent.
  const row = (label: string, value: string) =>
    `<tr><td style="padding:4px 14px 4px 0;color:#9a958c;white-space:nowrap">${label}</td><td style="color:#11294a"><strong>${value}</strong></td></tr>`;
  const html = emailLayout({
    heading: pitch ? "Likely spam from the website" : "New inquiry from the website",
    bodyHtml: `
      <table role="presentation" cellpadding="0" cellspacing="0" style="font-family:Arial,Helvetica,sans-serif;font-size:14px;">
        ${row("Name", esc(d.name))}
        ${row("Email", `<a href="mailto:${esc(d.email)}" style="color:#16335b">${esc(d.email)}</a>`)}
        ${row("Company", esc(d.company ?? "—"))}
        ${row("Revenue stage", esc(d.revenue ?? "—"))}
        ${origin.map(([k, v]) => row(k, esc(v))).join("")}
      </table>
      <p style="margin:18px 0 6px;color:#9a958c;font-size:13px">Message</p>
      <p style="margin:0;white-space:pre-wrap;border-left:3px solid #9e2335;padding-left:14px;color:#3a4252">${esc(d.message)}</p>`,
    footnote: pitch
      ? "This reads like a sales pitch, so it wasn't added to the CRM. If it's a real lead, reply to this email and add them there."
      : "Reply directly to this email to reach the prospect.",
  });

  const sent = await sendEmail({
    subject: `${pitch ? "Likely spam" : "New inquiry"} from ${d.name}`,
    html,
    replyTo: d.email,
  });

  if (sent.ok && submissionId) {
    try {
      const admin = createAdminClient();
      await admin
        .from("contact_submissions")
        .update({ notified: true })
        .eq("id", submissionId);
    } catch {
      /* non-fatal: the lead is stored regardless */
    }
  } else if (!sent.ok) {
    // Lead is saved; surface why the notification didn't send (Vercel logs).
    console.error("[contact] notification email failed:", sent.error);
  }

  // The submission is saved either way, so the visitor always sees success.
  return { ok: true };
}
