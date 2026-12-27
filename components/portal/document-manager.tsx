"use client";

import { Fragment, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { formatBytes, formatDate, relativeTime } from "@/lib/format";
import { DOCUMENT_CATEGORIES, type ClientDocument } from "@/lib/types";
import { Pill } from "@/components/portal/home/section";
import {
  ABANDON_SEAL_AFTER_MS,
  FINISH_SEALING_AFTER_MS,
  documentStatusLabel,
  effectiveEnvelopeStatus,
  envelopeStatusLabel,
  envelopeStatusTone,
  sendEligibility,
  type EnvelopeSummary,
  type EsignStaffData,
} from "@/lib/esign/types";
import {
  recordDocumentAction,
  getDownloadUrlAction,
  deleteDocumentAction,
} from "@/app/portal/documents/actions";
import {
  abandonSealingAction,
  finishSealingAction,
  getSignedCopyUrlAction,
  resendRecipientAction,
  voidEnvelopeAction,
  type EsignActionState,
} from "@/app/portal/documents/esign-actions";
import { SendEnvelopeWizard } from "@/components/portal/documents/send-envelope-wizard";
import { SignLinkPanel } from "@/components/portal/documents/sign-link-panel";
import { EnvelopeSignerLine, EnvelopeStatus } from "@/components/portal/documents/envelope-status";
import { useAsk } from "@/components/portal/ask";

const BUCKET = "client-files";
const TRANSPORT_ERROR = "We couldn't confirm that. Refresh the page before trying again.";

function safeName(name: string) {
  return name.replace(/[^a-zA-Z0-9.\-_]+/g, "_").slice(0, 180);
}

/** Whether any enabled type can send this document; else the reason to show. */
function sendOption(
  doc: ClientDocument,
  staff: EsignStaffData,
  latest: EnvelopeSummary | null,
  now: Date
): { ok: true } | { ok: false; reason: string } {
  const uploader = staff.uploaders[doc.uploaded_by ?? ""] ?? null;
  const opts = { replaceOpen: false, now };
  if (staff.types.some((t) => sendEligibility(doc, t, latest, uploader, opts).ok)) {
    return { ok: true };
  }
  const type = staff.types.find((t) => t.documentType === doc.doc_type) ?? staff.types[0] ?? null;
  const r = sendEligibility(doc, type, latest, uploader, opts);
  return { ok: false, reason: r.ok ? "This document can't be sent for signature." : r.reason };
}

type RowNotice = {
  docId: string;
  tone: "ok" | "error";
  message: string;
  link?: { name: string; url: string };
};

export function DocumentManager({
  clientId,
  documents,
  canUploadFinancials = true,
  staff = null,
  envelopeStates = null,
  nowIso,
  clientLegalName,
}: {
  clientId: string;
  documents: ClientDocument[];
  /** Roles without the financials capability can't file into that category —
      RLS would reject the insert, so don't offer it. */
  canUploadFinancials?: boolean;
  /** Non-null only for GBTN staff whose e-sign reads all succeeded. It is the
      only switch for the e-sign controls; clients see status + Signed copy. */
  staff?: EsignStaffData | null;
  /** Non-staff viewers only: status of the envelope each sent document points
      at, so a signed agreement that is still sealing reads "Signed, finishing". */
  envelopeStates?: Record<string, { id: string; status: string; expiresAt: string }> | null;
  /** Server render time. Every label and eligibility call uses it, so the
      server and client render agree. */
  nowIso: string;
  /** clients.legal_name ?? name — feeds signature-block detection. */
  clientLegalName: string;
}) {
  const ask = useAsk();
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [category, setCategory] = useState<string>(
    canUploadFinancials ? "Financials" : "Other"
  );
  const [dragOver, setDragOver] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const now = useMemo(() => new Date(nowIso), [nowIso]);
  // The wizard keeps the row it was opened on, so a refresh behind it (the
  // send revalidates this page) can't swap its inputs mid-flow.
  const [wizard, setWizard] = useState<{
    doc: ClientDocument;
    latest: EnvelopeSummary | null;
    staff: EsignStaffData;
  } | null>(null);
  // Outcome of a row action, shown in a row under the document it belongs to.
  const [notice, setNotice] = useState<RowNotice | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);

  async function uploadFiles(files: FileList | File[]) {
    setError(null);
    setBusy(true);
    const supabase = createClient();
    try {
      for (const file of Array.from(files)) {
        const path = `${clientId}/${crypto.randomUUID()}-${safeName(file.name)}`;
        const { error: upErr } = await supabase.storage
          .from(BUCKET)
          .upload(path, file, {
            contentType: file.type || undefined,
            upsert: false,
          });
        if (upErr) {
          setError(`Upload failed: ${upErr.message}`);
          break;
        }
        const res = await recordDocumentAction({
          clientId,
          storagePath: path,
          fileName: file.name,
          byteSize: file.size,
          contentType: file.type || undefined,
          category,
        });
        if (res.error) {
          setError(res.error);
          // Roll back the orphaned object.
          await supabase.storage.from(BUCKET).remove([path]);
          break;
        }
      }
    } catch {
      setError("Upload failed. Refresh the page and check what arrived before trying again.");
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = "";
      router.refresh();
    }
  }

  async function handleDownload(id: string) {
    try {
      const res = await getDownloadUrlAction(id);
      if (res.url) {
        window.open(res.url, "_blank", "noopener,noreferrer");
      } else {
        setError(res.error ?? "Could not generate download link.");
      }
    } catch {
      setError("Could not generate download link.");
    }
  }

  // The sealed PDF from the esign bucket — never the client-files copy.
  async function handleSignedCopy(id: string) {
    setError(null);
    try {
      const res = await getSignedCopyUrlAction(id);
      if (res.url) {
        window.open(res.url, "_blank", "noopener,noreferrer");
      } else {
        setError(res.error ?? "Could not generate the signed copy link.");
      }
    } catch {
      setError("Could not generate the signed copy link.");
    }
  }

  // Transport failures reject outside the actions' own try/catch. There is no
  // error.tsx, so an uncaught rejection in a transition would blank the page.
  async function handleDelete(id: string, name: string) {
    if (!(await ask.confirm({ title: "Delete this document?", body: `${name} is removed for everyone. This can't be undone.`, action: "Delete document", danger: true }))) return;
    startTransition(async () => {
      try {
        const res = await deleteDocumentAction(id);
        if (res.error) setError(res.error);
        else router.refresh();
      } catch {
        setError(TRANSPORT_ERROR);
      }
    });
  }

  /**
   * Runs one staff e-sign action for a row. Every outcome revalidates on the
   * server, so the page refreshes in `finally` whatever happened.
   */
  function runRowAction(
    docId: string,
    action: () => Promise<EsignActionState & { link?: { name: string; url: string; emailed: boolean } }>,
    opts: { neutralErrors?: boolean } = {}
  ) {
    setError(null);
    setNotice(null);
    startTransition(async () => {
      try {
        const res = await action();
        if (res.ok) {
          setNotice({
            docId,
            tone: "ok",
            message: res.message ?? "Done.",
            link: res.link ? { name: res.link.name, url: res.link.url } : undefined,
          });
        } else {
          setNotice({
            docId,
            tone: opts.neutralErrors ? "ok" : "error",
            message: res.error ?? res.message ?? "Something went wrong. Refresh and try again.",
          });
        }
      } catch {
        setNotice({ docId, tone: "error", message: TRANSPORT_ERROR });
      } finally {
        router.refresh();
      }
    });
  }

  async function handleVoid(doc: ClientDocument, latest: EnvelopeSummary) {
    if (!staff) return;
    const reason = await ask.text({
      title: "Void this envelope?",
      body: "Every signer's link stops working.",
      label: "Reason",
      optional: true,
      action: "Void envelope",
      danger: true,
    });
    if (reason === null) return;
    const target = staff.clientId;
    runRowAction(doc.id, () =>
      voidEnvelopeAction({
        clientId: target,
        envelopeId: latest.id,
        reason: reason.slice(0, 1000) || undefined,
      })
    );
  }

  // An envelope past its expiry that nothing has swept yet: closing it runs
  // the expiry path first, which restores the document and any superseded
  // siblings. Either outcome message is good news, so show it neutrally.
  function handleClearExpired(doc: ClientDocument, latest: EnvelopeSummary) {
    if (!staff) return;
    const target = staff.clientId;
    runRowAction(
      doc.id,
      () => voidEnvelopeAction({ clientId: target, envelopeId: latest.id, reason: "Cleared after expiry" }),
      { neutralErrors: true }
    );
  }

  function handleFinishSealing(doc: ClientDocument, latest: EnvelopeSummary) {
    if (!staff) return;
    const target = staff.clientId;
    runRowAction(doc.id, () => finishSealingAction({ clientId: target, envelopeId: latest.id }));
  }

  async function handleAbandonSealing(doc: ClientDocument, latest: EnvelopeSummary) {
    if (!staff) return;
    const reason = await ask.text({
      title: "Abandon sealing?",
      body: "Everyone has signed, but the executed copy couldn't be built. The envelope is voided and the document restored. You'll need to send it again.",
      label: "Reason",
      optional: true,
      action: "Abandon sealing",
      danger: true,
    });
    if (reason === null) return;
    const target = staff.clientId;
    runRowAction(doc.id, () =>
      abandonSealingAction({
        clientId: target,
        envelopeId: latest.id,
        reason: reason.slice(0, 1000) || undefined,
      })
    );
  }

  async function handleRecipientLink(doc: ClientDocument, latest: EnvelopeSummary, recipientId: string, activate: boolean) {
    if (!staff) return;
    const who = latest.recipients.find((r) => r.id === recipientId);
    const name = who?.name || "this signer";
    const ok = await ask.confirm(
      activate
        ? { title: `Email ${name} their signing link?`, action: "Send link" }
        : { title: `Send ${name} a new link?`, body: "Their current link stops working.", action: "Send new link" }
    );
    if (!ok) return;
    const target = staff.clientId;
    runRowAction(doc.id, () =>
      resendRecipientAction({ clientId: target, envelopeId: latest.id, recipientId })
    );
  }

  return (
    <div className="space-y-6">
      {/* Uploader */}
      <div className="rounded-2xl border border-line bg-white p-5 ring-soft">
        <div className="flex flex-wrap items-center gap-3">
          <label className="text-sm font-medium text-ink">Category</label>
          <select aria-label="Document category"
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className="field"
          >
            {DOCUMENT_CATEGORIES.filter(
              (c) => canUploadFinancials || c !== "Financials"
            ).map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>

        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragOver(false);
            if (e.dataTransfer.files?.length) void uploadFiles(e.dataTransfer.files);
          }}
          onClick={() => inputRef.current?.click()}
          className={`mt-4 flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed px-6 py-10 text-center transition-colors ${
            dragOver
              ? "border-brand-400 bg-brand-50/50"
              : "border-line hover:border-brand-300 hover:bg-paper-soft"
          }`}
        >
          <input aria-label="Files to upload"
            ref={inputRef}
            type="file"
            multiple
            className="hidden"
            onChange={(e) => e.target.files && void uploadFiles(e.target.files)}
          />
          <div className="grid h-11 w-11 place-items-center rounded-xl bg-gradient-brand text-white">
            <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" aria-hidden="true">
              <path d="M12 16V4m0 0L8 8m4-4l4 4M5 20h14" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </div>
          <p className="mt-3 text-sm font-semibold text-ink">
            {busy ? "Uploading…" : "Drop files here or click to upload"}
          </p>
          <p className="mt-1 text-xs text-caption">
            PDF, Excel, images, and more · stored privately
          </p>
        </div>

        {error ? <p className="mt-3 text-sm text-loss">{error}</p> : null}
      </div>

      {/* List */}
      {documents.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-line bg-white px-6 py-12 text-center">
          <p className="text-sm font-semibold text-ink">No documents yet</p>
          <p className="mt-1 text-sm text-muted">
            Uploaded files will appear here, visible to you and Tyler.
          </p>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-line bg-white ring-soft">
          <table className="w-full text-left text-sm max-sm:block">
            <thead className="max-sm:hidden border-b border-line bg-paper-soft text-xs uppercase tracking-wide text-caption">
              <tr>
                <th className="px-5 py-3 font-medium">Name</th>
                <th className="px-5 py-3 font-medium">Status</th>
                <th className="px-5 py-3 font-medium">Category</th>
                <th className="hidden px-5 py-3 font-medium sm:table-cell">Size</th>
                <th className="hidden px-5 py-3 font-medium sm:table-cell">Added</th>
                <th className="px-5 py-3" />
              </tr>
            </thead>
            <tbody className="divide-y divide-line max-sm:block">
              {documents.map((doc) => {
                const latest = staff?.envelopesByDocument[doc.id] ?? null;
                const docStatus = documentStatusLabel(doc, now, latest ?? envelopeStates?.[doc.id] ?? null);
                const eff = latest ? effectiveEnvelopeStatus(latest, now) : null;
                const open = eff === "in_progress" || eff === "completing";
                const completingFor =
                  eff === "completing" && latest?.completingAt
                    ? now.getTime() - new Date(latest.completingAt).getTime()
                    : -1;
                const canFinish = completingFor >= FINISH_SEALING_AFTER_MS;
                const canAbandon = completingFor >= ABANDON_SEAL_AFTER_MS;
                const canClearExpired = latest?.status === "in_progress" && eff === "expired";
                // Rows that can never be sent (signed, superseded, Financials) get no
                // button at all; other ineligible rows keep a disabled one whose
                // tooltip says what to fix.
                const neverSendable =
                  Boolean(doc.signed_at) || doc.status === "superseded" || doc.category === "Financials";
                const send = staff && !open && !neverSendable ? sendOption(doc, staff, latest, now) : null;
                // A superseded sibling is pinned by its signature_supersede row, so
                // the database refuses its delete; don't offer it.
                const hasEsignRecords =
                  Boolean(doc.signature_request_id || doc.esign_envelope_id || doc.signed_at) ||
                  doc.status === "superseded";
                const isExpanded = expanded === doc.id && latest !== null;

                return (
                  <Fragment key={doc.id}>
                    <tr className="hover:bg-paper-soft/60 max-sm:block max-sm:py-3">
                      <td className="max-w-[16rem] px-5 py-3 max-sm:block max-sm:max-w-none max-sm:py-0">
                        <p className="truncate font-medium text-ink">{doc.title ?? doc.file_name}</p>
                        {doc.title ? (
                          <p className="truncate text-xs text-caption">{doc.file_name}</p>
                        ) : null}
                      </td>
                      <td className="px-5 py-3 max-sm:block max-sm:py-0.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {docStatus ? <Pill tone={docStatus.tone}>{docStatus.label}</Pill> : null}
                          {latest && eff ? (
                            <span title={`sent ${relativeTime(latest.sentAt)}`} suppressHydrationWarning>
                              <Pill tone={envelopeStatusTone(eff)}>{envelopeStatusLabel(eff)}</Pill>
                            </span>
                          ) : null}
                        </div>
                        {staff && latest ? <EnvelopeSignerLine envelope={latest} now={now} /> : null}
                      </td>
                      <td className="px-5 py-3 max-sm:block max-sm:py-0.5">
                        <span className="rounded-full bg-paper-soft px-2.5 py-0.5 text-xs font-medium text-muted">
                          {doc.category}
                        </span>
                      </td>
                      <td className="hidden px-5 py-3 text-muted sm:table-cell">
                        {formatBytes(doc.byte_size)}
                      </td>
                      <td className="hidden px-5 py-3 text-muted sm:table-cell">
                        {formatDate(doc.created_at)}
                      </td>
                      <td className="px-5 py-3 max-sm:block max-sm:px-2 max-sm:pb-0 max-sm:pt-1">
                        <div className="flex flex-wrap items-center gap-1 sm:justify-end">
                          <button
                            onClick={() => void handleDownload(doc.id)}
                            className="btn btn-sm btn-quiet"
                          >
                            Download
                          </button>
                          {doc.signed_at && doc.esign_envelope_id ? (
                            <button
                              onClick={() => void handleSignedCopy(doc.id)}
                              className="btn btn-sm btn-quiet"
                            >
                              Signed copy
                            </button>
                          ) : null}
                          {staff && send ? (
                            send.ok ? (
                              <button
                                onClick={() => {
                                  setNotice(null);
                                  setWizard({ doc, latest, staff });
                                }}
                                disabled={pending}
                                className="btn btn-sm btn-quiet"
                              >
                                Send for signature
                              </button>
                            ) : (
                              <span title={send.reason}>
                                <button
                                  disabled
                                  className="btn btn-sm text-caption"
                                >
                                  Send for signature
                                </button>
                              </span>
                            )
                          ) : null}
                          {staff && latest ? (
                            <button
                              onClick={() => setExpanded(isExpanded ? null : doc.id)}
                              aria-expanded={isExpanded}
                              className="btn btn-sm btn-quiet"
                            >
                              {isExpanded ? "Hide signers" : "Signers"}
                            </button>
                          ) : null}
                          {staff && latest && eff === "in_progress" ? (
                            <button
                              onClick={() => handleVoid(doc, latest)}
                              disabled={pending}
                              className="btn btn-sm btn-quiet hover:bg-loss-tint hover:text-loss"
                            >
                              Void
                            </button>
                          ) : null}
                          {staff && latest && canClearExpired ? (
                            <button
                              onClick={() => handleClearExpired(doc, latest)}
                              disabled={pending}
                              title="Close the expired envelope and restore the document now"
                              className="btn btn-sm btn-quiet"
                            >
                              Clear expired
                            </button>
                          ) : null}
                          {staff && latest && canFinish ? (
                            <button
                              onClick={() => handleFinishSealing(doc, latest)}
                              disabled={pending}
                              className="btn btn-sm btn-quiet"
                            >
                              Finish sealing
                            </button>
                          ) : null}
                          {staff && latest && canAbandon ? (
                            <button
                              onClick={() => handleAbandonSealing(doc, latest)}
                              disabled={pending}
                              className="btn btn-sm btn-quiet hover:bg-loss-tint hover:text-loss"
                            >
                              Abandon sealing
                            </button>
                          ) : null}
                          {hasEsignRecords ? null : (
                            <button
                              onClick={() => handleDelete(doc.id, doc.title ?? doc.file_name)}
                              disabled={pending}
                              className="btn btn-sm btn-quiet hover:bg-loss-tint hover:text-loss"
                            >
                              Delete
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                    {staff && latest && isExpanded ? (
                      <tr className="bg-paper-soft/60 max-sm:block">
                        <td colSpan={6} className="px-5 py-4 max-sm:block">
                          <EnvelopeStatus
                            envelope={latest}
                            now={now}
                            pending={pending}
                            onResend={(rid) => handleRecipientLink(doc, latest, rid, false)}
                            onActivate={(rid) => handleRecipientLink(doc, latest, rid, true)}
                          />
                        </td>
                      </tr>
                    ) : null}
                    {notice && notice.docId === doc.id ? (
                      <tr className="bg-paper-soft/60 max-sm:block">
                        <td colSpan={6} className="px-5 py-4 max-sm:block">
                          <div className="flex items-start justify-between gap-3">
                            <p
                              className={`text-sm font-medium ${
                                notice.tone === "error" ? "text-loss" : "text-ink"
                              }`}
                            >
                              {notice.message}
                            </p>
                            <button
                              onClick={() => setNotice(null)}
                              className="btn btn-sm btn-quiet shrink-0"
                            >
                              Dismiss
                            </button>
                          </div>
                          {notice.link ? (
                            <div className="mt-3 max-w-xl">
                              <SignLinkPanel url={notice.link.url} signerName={notice.link.name} />
                            </div>
                          ) : null}
                        </td>
                      </tr>
                    ) : null}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {wizard ? (
        <SendEnvelopeWizard
          doc={wizard.doc}
          staff={wizard.staff}
          latest={wizard.latest}
          nowIso={nowIso}
          clientLegalName={clientLegalName}
          onClose={() => setWizard(null)}
        />
      ) : null}
    </div>
  );
}
