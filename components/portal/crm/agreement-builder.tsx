"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Badge, Button, ErrorText, Field, Modal, Select, TextArea, TextInput } from "./ui";
import { Choice, PersonPicker, type Option } from "./agreement-fields";
import { AgreementPreview } from "./agreement-preview";
import {
  aiDraftSowAction, aiImproveSowAction, reviseAgreementAction, saveAgreementAction, sendAgreementAction,
  setAgreementKindAction, setAgreementReviewAction, syncAgreementAction, type SendAgreementResult,
} from "@/lib/crm/agreement-actions";
import { resendRecipientAction, voidEnvelopeAction } from "@/app/portal/documents/esign-actions";
import {
  DETAIL_FIELDS, EMPTY_WORKSTREAM, FEE_BASES, FEE_BASIS_LABEL, KIND_LABEL, SOW_SECTIONS, STATUS_LABEL,
  changedFromStandard, checkAgreement, customDetailKeys, hasMsa, hasSow, humanizeKey, isEditable, renderDocs,
  type AgreementContent, type AgreementKind, type AgreementOptions, type AgreementPerson, type AgreementStatus, type Check, type Details, type MsaContent,
  type Section, type SowContent, type SowTextKey, type Workstream,
} from "@/lib/crm/agreements/model";
import type { CheckBase, EnvelopeView } from "@/lib/crm/agreements/service";
import { envelopeStatusLabel, recipientStatusLabel } from "@/lib/esign/types";

type Tab = "details" | "msa" | "sow" | "send";
type Props = {
  id: string;
  dealId: string;
  status: AgreementStatus;
  revision: number;
  content: AgreementContent;
  base: CheckBase;
  library: Workstream[];
  isAdmin: boolean;
  envelope: EnvelopeView | null;
  workspace: { id: string; name: string } | null;
  workspaces: { id: string; name: string }[];
  companyName: string;
  options: AgreementOptions;
};
type Draft = { details: Details; sowNumber: number | null; msa: MsaContent | null; sow: SowContent | null };
type SaveState = "saved" | "dirty" | "saving" | "error";

const date = (s: string | null) =>
  s ? new Date(s).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "";
const newId = () => crypto.randomUUID();

/**
 * The builder restarts whenever the saved packet moves on. The result of a send
 * lives out here because sending does exactly that, and it can hold the only
 * copy of a signing link whose email failed.
 */
export function AgreementBuilder(p: Props) {
  const [result, setResult] = useState<SendAgreementResult | null>(null);
  return (
    <>
      <Builder key={`${p.id}:${p.status}:${p.revision}`} {...p} onSent={setResult} />
      <Modal open={!!result} onClose={() => setResult(null)} title="Sent">
        <div className="flex flex-col gap-3 text-sm text-ink">
          <p>{result?.emailed ? "The signing email is on its way." : "Check that the client has the link."}</p>
          {result?.links.filter((l) => !l.emailed).map((l) => (
            <Field key={l.url} label={`The email to ${l.name} didn't send. Share this private link yourself:`}>
              <TextInput readOnly value={l.url} onFocus={(e) => e.target.select()} />
            </Field>
          ))}
          {result?.notes.map((n) => <p key={n} className="text-muted">{n}</p>)}
          <div className="flex justify-end"><Button onClick={() => setResult(null)}>Done</Button></div>
        </div>
      </Modal>
    </>
  );
}

function Builder(p: Props & { onSent: (r: SendAgreementResult) => void }) {
  const router = useRouter();
  const editable = isEditable(p.status);
  const [draft, setDraft] = useState<Draft>({
    details: p.content.details, sowNumber: p.content.sow_number, msa: p.content.msa, sow: p.content.sow,
  });
  const [tab, setTab] = useState<Tab>(p.status === "draft" ? "details" : "send");
  const [previewKey, setPreviewKey] = useState<"msa" | "sow">(hasMsa(p.content.kind) ? "msa" : "sow");
  const [showPreview, setShowPreview] = useState(false);
  const [save, setSave] = useState<SaveState>("saved");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [people, setPeople] = useState(p.options.people);

  // ── Autosave: one save in flight, always the newest draft ──
  const root = useRef<HTMLDivElement>(null);
  const latest = useRef(draft);
  const revision = useRef(p.revision);
  const dirty = useRef(false);
  const inFlight = useRef<Promise<boolean> | null>(null);

  const flush = useCallback(async (): Promise<boolean> => {
    if (inFlight.current) await inFlight.current;
    if (!dirty.current) return true;
    const run = (async () => {
      const d = latest.current;
      dirty.current = false;
      setSave("saving");
      try {
        const res = await saveAgreementAction({
          id: p.id, revision: revision.current, sow_number: d.sowNumber, details: d.details, msa: d.msa, sow: d.sow,
        });
        if (res.ok && res.data) {
          revision.current = res.data.revision;
          setSave(dirty.current ? "dirty" : "saved");
          setError("");
          return true;
        }
        setError(res.ok ? "Couldn't save." : res.error);
      } catch {
        setError("Couldn't reach the server. Your changes are still on this page.");
      }
      dirty.current = true;
      setSave("error");
      return false;
    })();
    inFlight.current = run;
    const ok = await run;
    inFlight.current = null;
    return ok;
  }, [p.id]);

  const change = useCallback((fn: (d: Draft) => Draft) => {
    if (!editable) return;
    const next = fn(latest.current);
    latest.current = next;
    dirty.current = true;
    setSave("dirty");
    setDraft(next);
  }, [editable]);

  useEffect(() => {
    if (save !== "dirty") return;
    const t = setTimeout(() => void flush(), 1500);
    return () => clearTimeout(t);
  }, [draft, save, flush]);

  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => { if (dirty.current || inFlight.current) e.preventDefault(); };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, []);
  // In-app navigation unmounts without a beforeunload; save what's left.
  useEffect(() => () => { if (dirty.current) void flush(); }, [flush]);

  // ── Derived ──
  const slow = useDeferredValue(draft);
  const content = useMemo<AgreementContent>(
    () => ({ kind: p.content.kind, advisor: p.content.advisor, sow_number: slow.sowNumber, details: slow.details, msa: slow.msa, sow: slow.sow }),
    [slow, p.content.kind, p.content.advisor]
  );
  const docs = useMemo(() => renderDocs(content), [content]);
  const changed = useMemo(() => changedFromStandard(content, p.base.std), [content, p.base.std]);
  const checks = useMemo(() => checkAgreement(content, { ...p.base, changed }), [content, p.base, changed]);
  const blocks = checks.filter((c) => c.level === "block");
  const custom = useMemo(() => customDetailKeys(content), [content]);
  const doc = docs.find((d) => d.key === previewKey) ?? docs[0];

  const setDetails = (patch: Details) => change((d) => ({ ...d, details: { ...d.details, ...patch } }));
  const setSow = (patch: Partial<SowContent>) => change((d) => (d.sow ? { ...d, sow: { ...d.sow, ...patch } } : d));
  const setMsa = (patch: Partial<MsaContent>) => change((d) => (d.msa ? { ...d, msa: { ...d.msa, ...patch } } : d));

  const go = (t: Tab) => {
    setTab(t);
    if (t === "msa" || t === "sow") setPreviewKey(t);
    const top = root.current?.getBoundingClientRect().top ?? 0;
    if (top < 0) root.current?.scrollIntoView();
  };

  async function openPdf() {
    // Opened before the await so the browser treats it as the user's click.
    const w = window.open("", "_blank");
    if (await flush()) {
      const url = `/portal/crm/deals/${p.dealId}/agreement/pdf`;
      if (w) w.location.href = url;
      else window.location.href = url;
    } else w?.close();
  }

  async function switchKind(kind: AgreementKind) {
    setBusy("kind");
    if (await flush()) {
      const res = await setAgreementKindAction(p.id, revision.current, kind);
      if (!res.ok) setError(res.error);
      else router.refresh(); // the page remounts the builder on a new revision
    }
    setBusy("");
  }

  async function review(ready: boolean) {
    setBusy("review");
    if (await flush()) {
      const res = await setAgreementReviewAction(p.id, revision.current, ready);
      if (!res.ok) setError(res.error);
      else router.refresh();
    }
    setBusy("");
  }

  const tabs: { key: Tab; label: string }[] = [
    { key: "details", label: "Details" },
    ...(hasMsa(p.content.kind) ? [{ key: "msa" as const, label: "MSA" }] : []),
    ...(hasSow(p.content.kind) ? [{ key: "sow" as const, label: `SOW ${draft.sowNumber ?? ""}`.trim() }] : []),
    { key: "send", label: editable ? "Review and send" : "Signing" },
  ];
  const count = (t: Tab) => (t === "send" ? 0 : blocks.filter((b) => b.tab === t).length);

  return (
    <div className="mt-6" ref={root}>
      <div className="sticky top-0 z-20 -mx-1 flex flex-wrap items-center gap-2 border-b border-line bg-cream px-1 py-2">
        <div role="tablist" aria-label="Agreement steps" className="flex flex-wrap gap-1">
          {tabs.map((t) => (
            <button
              key={t.key}
              role="tab"
              aria-selected={tab === t.key}
              onClick={() => go(t.key)}
              className={`rounded-lg px-3 py-2 text-sm font-semibold ${tab === t.key ? "bg-ink text-white" : "text-muted hover:bg-white hover:text-ink"}`}
            >
              {t.label}
              {editable && count(t.key) > 0 ? (
                <span className="ml-1.5 rounded-full bg-watch-tint px-1.5 text-[11px] text-ink" aria-label={`${count(t.key)} to fix`}>{count(t.key)}</span>
              ) : null}
            </button>
          ))}
        </div>
        <div className="ml-auto flex items-center gap-2">
          {editable ? (
            <span className="text-xs text-muted" role="status">
              {{ saved: "Saved", dirty: "Editing", saving: "Saving…", error: "Not saved" }[save]}
            </span>
          ) : null}
          {save === "error" ? <Button size="sm" variant="secondary" onClick={() => void flush()}>Try saving again</Button> : null}
          <Button size="sm" variant="secondary" className="xl:hidden" onClick={() => setShowPreview((v) => !v)}>
            {showPreview ? "Back to writing" : "Preview"}
          </Button>
          <Button size="sm" variant="secondary" onClick={() => void openPdf()}>Open PDF</Button>
        </div>
      </div>
      {error ? <div className="mt-3"><ErrorText>{error}</ErrorText></div> : null}

      <div className="mt-5 grid gap-6 xl:grid-cols-2">
        <div className={`min-w-0 ${showPreview ? "hidden xl:block" : ""}`}>
          <fieldset disabled={!editable && tab !== "send"} className="min-w-0">
            {tab === "details" ? (
              <DetailsTab
                kind={p.content.kind} details={draft.details} sowNumber={draft.sowNumber} custom={custom} hasParent={p.base.hasParent}
                busy={busy === "kind"} onKind={switchKind} onDetails={setDetails}
                agreementId={p.id} options={p.options} people={people} onAdded={(x) => setPeople((all) => [...all, x])}
                onSowNumber={(n) => change((d) => ({ ...d, sowNumber: n }))}
              />
            ) : null}
            {tab === "msa" && draft.msa ? <MsaTab msa={draft.msa} std={p.base.std.msa} onChange={setMsa} /> : null}
            {tab === "sow" && draft.sow ? (
              <SowTab
                id={p.id} sow={draft.sow} std={p.base.std.sow} library={p.library} canChangeFee={p.content.kind === "sow"}
                editable={editable} onChange={setSow} beforeAi={flush}
              />
            ) : null}
          </fieldset>
          {tab === "send" ? (
            editable ? (
              <SendTab
                {...p} checks={checks} docTitles={docs.map((d) => d.title)} signer={draft.details} busy={busy}
                onFix={go} onReview={review} flush={flush} getRevision={() => revision.current}
              />
            ) : (
              <SigningTab {...p} />
            )
          ) : null}
        </div>

        <div className={`min-w-0 ${showPreview ? "" : "hidden xl:block"}`}>
          <div className="xl:sticky xl:top-16">
            {docs.length > 1 ? (
              <div className="mb-2 flex gap-1">
                {docs.map((d) => (
                  <button
                    key={d.key}
                    onClick={() => setPreviewKey(d.key)}
                    aria-pressed={doc?.key === d.key}
                    className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${doc?.key === d.key ? "bg-white text-ink ring-soft" : "text-muted hover:text-ink"}`}
                  >
                    {d.title}
                  </button>
                ))}
              </div>
            ) : null}
            <div className="overflow-y-auto rounded-2xl border border-line bg-white ring-soft xl:max-h-[calc(100vh-8rem)]">
              {doc ? <AgreementPreview doc={doc} /> : null}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function Panel({ title, hint, children, actions }: { title: string; hint?: string; children: ReactNode; actions?: ReactNode }) {
  return (
    <section className="mb-5 rounded-2xl border border-line bg-white p-5 ring-soft">
      <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 className="text-sm font-bold text-ink">{title}</h2>
          {hint ? <p className="mt-0.5 text-xs text-muted">{hint}</p> : null}
        </div>
        {actions}
      </div>
      {children}
    </section>
  );
}

// ── Details ─────────────────────────────────────────────────────────────────

const ENTITIES: Option[] = [
  "an Arizona limited liability company", "an Arizona professional limited liability company", "an Arizona corporation",
  "an Arizona nonprofit corporation", "a Delaware limited liability company", "a Delaware corporation",
  "a Nevada limited liability company", "a Nevada corporation", "a sole proprietor",
].map((value) => ({ value }));
const TITLES: Option[] = [
  "Owner", "Member", "Managing Member", "Manager", "President", "Chief Executive Officer", "Chief Financial Officer",
  "Chief Operating Officer", "General Manager", "Executive Director",
].map((value) => ({ value }));
const TERMS: Option[] = ["30", "60", "90", "120", "180", "365"].map((value) => ({ value, label: `${value} days` }));
const SOW_TITLES: Option[] = ["Fractional Chief Financial Officer"].map((value) => ({ value }));
const TIMINGS: Option[] = ["ongoing", "first 30 days", "first 60 days", "first 90 days", "monthly", "quarterly"].map((value) => ({ value }));

function DetailsTab(p: {
  kind: AgreementKind; details: Details; sowNumber: number | null; custom: string[]; hasParent: boolean; busy: boolean;
  onKind: (k: AgreementKind) => void; onDetails: (patch: Details) => void; onSowNumber: (n: number | null) => void;
  agreementId: string; options: AgreementOptions; people: AgreementPerson[]; onAdded: (p: AgreementPerson) => void;
}) {
  const d = p.details;
  const choice = (key: string, known: Option[], empty?: string) => {
    const f = DETAIL_FIELDS.find((x) => x.key === key)!;
    return (
      <Choice
        key={key} label={f.label} hint={f.hint} value={d[key] ?? ""} empty={empty} numeric={f.type === "number"}
        options={[...known, ...(p.options.past[key] ?? []).map((value) => ({ value }))]}
        onChange={(v) => p.onDetails({ [key]: v })}
      />
    );
  };
  const person = (key: "client_contact" | "signer_name") => {
    const f = DETAIL_FIELDS.find((x) => x.key === key)!;
    return (
      <PersonPicker
        key={key} label={f.label} hint={f.hint} agreementId={p.agreementId} people={p.people} name={d[key] ?? ""}
        email={key === "signer_name" ? d.signer_email : undefined} onAdded={p.onAdded}
        onName={(v) => p.onDetails({ [key]: v })}
        // A new signer never keeps the last one's title or email, even if theirs isn't on file.
        onPick={(x) => p.onDetails(key === "signer_name" ? { signer_name: x.name, signer_title: x.title, signer_email: x.email } : { [key]: x.name })}
      />
    );
  };
  const record = Object.fromEntries(Object.entries(p.options.company).filter(([k, v]) => v && v !== (d[k] ?? "").trim()));
  const input = (key: string) => {
    const f = DETAIL_FIELDS.find((x) => x.key === key)!;
    return (
      <Field key={key} label={f.label} hint={f.hint}>
        <TextInput
          type={f.type === "date" ? "date" : f.type === "email" ? "email" : "text"}
          inputMode={f.type === "number" ? "decimal" : undefined}
          value={d[key] ?? ""}
          onChange={(e) => p.onDetails({ [key]: e.target.value })}
        />
      </Field>
    );
  };
  return (
    <>
      <Panel title="What are you sending?" hint={p.hasParent ? "This client already signed an MSA in gbtn, so a new phase only needs a SOW." : undefined}>
        <Select value={p.kind} disabled={p.busy} onChange={(e) => p.onKind(e.target.value as AgreementKind)} aria-label="What are you sending?">
          {(Object.keys(KIND_LABEL) as AgreementKind[]).map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
        </Select>
        {p.kind === "sow" && !p.hasParent ? (
          <div className="mt-3 grid gap-3 sm:grid-cols-2">{["msa_date", "msa_fee"].map(input)}</div>
        ) : null}
      </Panel>
      <Panel
        title="Client"
        hint={Object.keys(record).length ? `Different from the company record: ${Object.keys(record).map((k) => DETAIL_FIELDS.find((f) => f.key === k)!.label.toLowerCase()).join(", ")}.` : undefined}
        actions={Object.keys(record).length ? <Button size="sm" variant="secondary" onClick={() => p.onDetails(record)}>Use the company record</Button> : null}
      >
        <div className="grid gap-3 sm:grid-cols-2">
          {input("client_legal_name")}
          {choice("client_entity", [...(p.options.company.client_entity ? [{ value: p.options.company.client_entity }] : []), ...ENTITIES])}
          {input("client_address")}
          {person("client_contact")}
        </div>
      </Panel>
      <Panel title="Signer" hint="They get the signing link by email. GBTN countersigns after them.">
        <div className="grid gap-3 sm:grid-cols-2">
          {person("signer_name")}
          {choice("signer_title", TITLES)}
          {input("signer_email")}
          {choice("signer_for", [], "Nobody else")}
        </div>
      </Panel>
      <Panel title="Terms" hint="The MSA and the SOW both print these, so they always agree.">
        <div className="grid gap-3 sm:grid-cols-2">
          {["monthly_fee", "effective_date"].map(input)}
          {choice("initial_term_days", TERMS)}
          {hasSow(p.kind) ? (
            <>
              <Field label="SOW number">
                <TextInput
                  inputMode="numeric" value={p.sowNumber ?? ""}
                  onChange={(e) => {
                    const n = Number(e.target.value.replace(/\D/g, "").slice(0, 3));
                    p.onSowNumber(n >= 1 ? n : 1);
                  }}
                />
              </Field>
              <div className="sm:col-span-2">{choice("sow_title", SOW_TITLES)}</div>
            </>
          ) : null}
        </div>
      </Panel>
      {p.custom.length ? (
        <Panel title="Other blanks" hint="The wording asks for these.">
          <div className="grid gap-3">
            {p.custom.map((k) => p.options.past[k]?.length ? (
              <Choice key={k} label={humanizeKey(k)} value={d[k] ?? ""} area options={p.options.past[k].map((value) => ({ value }))} onChange={(v) => p.onDetails({ [k]: v })} />
            ) : (
              <Field key={k} label={humanizeKey(k)}>
                <TextArea className="!min-h-[44px]" rows={2} value={d[k] ?? ""} onChange={(e) => p.onDetails({ [k]: e.target.value })} />
              </Field>
            ))}
          </div>
        </Panel>
      ) : null}
    </>
  );
}

// ── MSA ─────────────────────────────────────────────────────────────────────

const same = (a: string, b: string) => a.replace(/\s+/g, " ").trim() === b.replace(/\s+/g, " ").trim();

function MsaTab({ msa, std, onChange }: { msa: MsaContent; std: MsaContent | null; onChange: (p: Partial<MsaContent>) => void }) {
  const list = (key: "sections" | "exhibits") =>
    msa[key].map((s) => {
      const o = std?.[key].find((x) => x.id === s.id);
      return (
        <Wording
          key={s.id} title={s.heading} value={s.body} standard={o?.body ?? null}
          onChange={(body) => onChange({ [key]: msa[key].map((x: Section) => (x.id === s.id ? { ...x, body } : x)) })}
        />
      );
    });
  return (
    <Panel title="Master Services Agreement" hint="This is your standard wording with the blanks filled in from Details. Open a section only if this client needs something different. Anything you change is flagged at review.">
      <Wording title="Opening" value={msa.intro} standard={std?.intro ?? null} onChange={(intro) => onChange({ intro })} />
      {list("sections")}
      {list("exhibits")}
    </Panel>
  );
}

function Wording({ title, value, standard, onChange }: { title: string; value: string; standard: string | null; onChange: (v: string) => void }) {
  const isChanged = standard !== null && !same(value, standard);
  return (
    <details className="border-t border-line first:border-t-0">
      <summary className="flex cursor-pointer items-center gap-2 py-3 text-sm font-semibold text-ink">
        <span className="min-w-0 flex-1">{title}</span>
        {isChanged ? <Badge tone="amber">Changed</Badge> : null}
      </summary>
      <div className="pb-4">
        <TextArea rows={Math.min(18, value.split("\n").length + 5)} value={value} onChange={(e) => onChange(e.target.value)} aria-label={title} />
        {isChanged ? (
          <Button size="sm" variant="ghost" className="mt-1" onClick={() => onChange(standard)}>Put the standard wording back</Button>
        ) : null}
      </div>
    </details>
  );
}

// ── SOW ─────────────────────────────────────────────────────────────────────

function SowTab({ id, sow, std, library, canChangeFee, editable, onChange, beforeAi }: {
  id: string; sow: SowContent; std: SowContent | null; library: Workstream[]; canChangeFee: boolean; editable: boolean;
  onChange: (p: Partial<SowContent>) => void; beforeAi: () => Promise<boolean>;
}) {
  const [drafting, setDrafting] = useState(false);
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [undo, setUndo] = useState<SowContent | null>(null);
  const [help, setHelp] = useState<{ key: SowTextKey; label: string } | null>(null);

  async function draftIt() {
    setBusy(true);
    setError("");
    if (await beforeAi()) {
      try {
        const res = await aiDraftSowAction(id, notes);
        if (res.ok && res.data) {
          setUndo(sow);
          onChange(res.data);
          setDrafting(false);
        } else if (!res.ok) setError(res.error);
      } catch {
        setError("The draft took too long. Try shorter notes.");
      }
    } else setError("Save your changes first.");
    setBusy(false);
  }

  const setWs = (wid: string, patch: Partial<Workstream>) =>
    onChange({ workstreams: sow.workstreams.map((w) => (w.id === wid ? { ...w, ...patch } : w)) });
  const move = (i: number, by: number) => {
    const next = [...sow.workstreams];
    const [w] = next.splice(i, 1);
    next.splice(i + by, 0, w);
    onChange({ workstreams: next });
  };
  const section = (key: SowTextKey) => {
    const s = SOW_SECTIONS.find((x) => x.key === key)!;
    if (s.legal) return <Wording key={key} title={s.label} value={sow[key]} standard={std?.[key] ?? null} onChange={(v) => onChange({ [key]: v })} />;
    return (
      <Panel
        key={key} title={s.label} hint={s.hint}
        actions={editable ? <Button size="sm" variant="ghost" onClick={() => setHelp({ key, label: s.label })}>Improve</Button> : null}
      >
        <TextArea rows={Math.min(16, sow[key].split("\n").length + 4)} value={sow[key]} onChange={(e) => onChange({ [key]: e.target.value })} aria-label={s.label} />
      </Panel>
    );
  };

  return (
    <>
      {editable ? (
        <div className="mb-5 flex flex-wrap items-center gap-3 rounded-2xl border border-line bg-paper-soft p-4">
          <p className="min-w-0 flex-1 text-sm text-ink">Paste your call notes and get a first draft to edit.</p>
          {undo ? <Button size="sm" variant="ghost" onClick={() => { onChange(undo); setUndo(null); }}>Undo the draft</Button> : null}
          <Button size="sm" onClick={() => { setError(""); setDrafting(true); }}>Draft from notes</Button>
        </div>
      ) : null}
      {section("situation")}
      {section("objective")}
      {section("approach")}

      <Panel title="Workstreams" hint="Deliverables become the delivery checklist once both sides sign. Write one per line, as: Name. What it is.">
        {sow.workstreams.length === 0 ? <p className="text-sm text-muted">None yet. Add one from your standard list or start blank.</p> : null}
        {sow.workstreams.map((w, i) => (
          <div key={w.id} className="mb-4 rounded-xl border border-line p-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Name"><TextInput value={w.name} onChange={(e) => setWs(w.id, { name: e.target.value })} /></Field>
              <Choice label="Timing" value={w.timing} options={[...library.filter((x) => x.timing).map((x) => ({ value: x.timing })), ...TIMINGS]} onChange={(timing) => setWs(w.id, { timing })} />
            </div>
            <div className="mt-3 grid gap-3">
              <Field label="Purpose"><TextInput value={w.purpose} onChange={(e) => setWs(w.id, { purpose: e.target.value })} /></Field>
              <Field label="Activities, one per line">
                <TextArea rows={Math.min(12, w.activities.split("\n").length + 2)} value={w.activities} onChange={(e) => setWs(w.id, { activities: e.target.value })} />
              </Field>
              <Field label="Deliverables, one per line">
                <TextArea rows={Math.min(14, w.deliverables.split("\n").length + 2)} value={w.deliverables} onChange={(e) => setWs(w.id, { deliverables: e.target.value })} />
              </Field>
            </div>
            <div className="mt-2 flex gap-1">
              <Button size="sm" variant="ghost" disabled={i === 0} onClick={() => move(i, -1)}>Move up</Button>
              <Button size="sm" variant="ghost" disabled={i === sow.workstreams.length - 1} onClick={() => move(i, 1)}>Move down</Button>
              <Button size="sm" variant="ghost" className="ml-auto" onClick={() => onChange({ workstreams: sow.workstreams.filter((x) => x.id !== w.id) })}>Remove</Button>
            </div>
          </div>
        ))}
        <div className="flex flex-wrap gap-2">
          {library.map((w) => (
            <Button key={w.id} size="sm" variant="secondary" onClick={() => onChange({ workstreams: [...sow.workstreams, { ...w, id: newId() }] })}>Add {w.name}</Button>
          ))}
          <Button size="sm" variant="secondary" onClick={() => onChange({ workstreams: [...sow.workstreams, { id: newId(), ...EMPTY_WORKSTREAM }] })}>Add blank</Button>
        </div>
      </Panel>
      {section("rhythm")}

      <Panel title="Fee and the MSA" hint="The amount comes from Details. This says how it relates to the fee in the MSA.">
        <Select
          value={sow.fee_basis} disabled={!canChangeFee && sow.fee_basis === "same"} aria-label="Fee and the MSA"
          onChange={(e) => onChange({ fee_basis: e.target.value as SowContent["fee_basis"] })}
        >
          {FEE_BASES.map((b) => <option key={b} value={b}>{FEE_BASIS_LABEL[b]}</option>)}
        </Select>
        {!canChangeFee ? <p className="mt-2 text-xs text-muted">The first SOW always confirms its MSA.</p> : null}
      </Panel>

      <Panel
        title="Terms" hint="Standard wording. Changes are flagged at review."
        actions={editable && !sow.ownership.trim() && std?.ownership.trim() ? (
          <Button size="sm" variant="secondary" onClick={() => onChange({ ownership: std.ownership })}>Add platform and ownership terms</Button>
        ) : null}
      >
        {sow.ownership.trim() ? (
          <>
            {section("ownership")}
            {editable ? <Button size="sm" variant="ghost" onClick={() => onChange({ ownership: "" })}>Remove platform and ownership terms</Button> : null}
          </>
        ) : null}
        {(["access", "assumptions", "out_of_scope", "term_fee"] as const).map(section)}
      </Panel>

      <Modal open={drafting} onClose={() => { if (!busy) setDrafting(false); }} title="Draft from notes" wide>
        <div className="flex flex-col gap-3">
          <p className="text-sm text-muted">
            Your notes go to Claude, on GBTN&apos;s own account, to write the situation, objective, approach, workstreams and rhythm. It replaces what is there now, and you can undo it.
            It never writes fees, dates or legal terms.
          </p>
          <TextArea rows={12} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Call notes, an email thread, or a few sentences about what they need" aria-label="Notes" />
          <ErrorText>{error}</ErrorText>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" disabled={busy} onClick={() => setDrafting(false)}>Cancel</Button>
            <Button disabled={busy || notes.trim().length < 20} onClick={() => void draftIt()}>{busy ? "Writing, up to a minute…" : "Write the draft"}</Button>
          </div>
        </div>
      </Modal>
      {help ? (
        <Improve
          id={id} label={help.label} current={sow[help.key]} onClose={() => setHelp(null)}
          onUse={(t) => { onChange({ [help.key]: t }); setHelp(null); }}
        />
      ) : null}
    </>
  );
}

function Improve({ id, label, current, onClose, onUse }: { id: string; label: string; current: string; onClose: () => void; onUse: (t: string) => void }) {
  const [ask, setAsk] = useState("");
  const [out, setOut] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function run() {
    setBusy(true);
    setError("");
    try {
      const res = await aiImproveSowAction(id, { section: label, current, instruction: ask });
      if (res.ok && res.data) setOut(res.data.text);
      else if (!res.ok) setError(res.error);
    } catch {
      setError("That took too long. Try again.");
    }
    setBusy(false);
  }
  return (
    <Modal open onClose={() => { if (!busy) onClose(); }} title={`Improve: ${label}`} wide>
      <div className="flex flex-col gap-3">
        <Field label="What should change? Leave blank to make it clearer and tighter.">
          <TextInput value={ask} onChange={(e) => setAsk(e.target.value)} />
        </Field>
        {out ? <TextArea rows={10} value={out} onChange={(e) => setOut(e.target.value)} aria-label="Suggested text" /> : null}
        <ErrorText>{error}</ErrorText>
        <div className="flex justify-end gap-2">
          <Button variant="secondary" disabled={busy} onClick={() => void run()}>{busy ? "Writing…" : out ? "Try again" : "Suggest"}</Button>
          <Button disabled={!out || busy} onClick={() => onUse(out)}>Use this</Button>
        </div>
      </div>
    </Modal>
  );
}

// ── Review and send ─────────────────────────────────────────────────────────

function CheckList({ checks, onFix }: { checks: Check[]; onFix: (t: Tab) => void }) {
  return (
    <ul className="divide-y divide-line">
      {checks.map((c) => (
        <li key={c.text} className="flex items-start gap-3 py-2.5 text-sm">
          <Badge tone={c.level === "block" ? "red" : "amber"}>{c.level === "block" ? "Fix" : "Look"}</Badge>
          <span className="min-w-0 flex-1 text-ink">{c.text}</span>
          <button onClick={() => onFix(c.tab)} className="shrink-0 text-xs font-semibold text-brand-700 hover:underline">Go there</button>
        </li>
      ))}
    </ul>
  );
}

function SendTab(p: Props & {
  onSent: (r: SendAgreementResult) => void;
  checks: Check[]; docTitles: string[]; signer: Details; busy: string;
  onFix: (t: Tab) => void; onReview: (ready: boolean) => Promise<void>; flush: () => Promise<boolean>; getRevision: () => number;
}) {
  const router = useRouter();
  const [choice, setChoice] = useState("");
  const [confirm, setConfirm] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const blocked = p.checks.some((c) => c.level === "block");
  const chosen = p.workspaces.find((w) => w.id === choice);

  async function send() {
    setSending(true);
    setError("");
    try {
      if (!(await p.flush())) throw new Error("Your last changes didn't save, so nothing was sent.");
      const res = await sendAgreementAction({ id: p.id, revision: p.getRevision(), clientId: p.workspace ? null : choice || null });
      if (!res.ok) throw new Error(res.error);
      setConfirm(false);
      p.onSent(res.data ?? { emailed: true, links: [], notes: [] });
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong. Refresh and check the status before trying again.");
    }
    setSending(false);
  }

  return (
    <>
      <Panel title="Checks" hint={blocked ? "Fix these before it can go out." : undefined}>
        {p.checks.length ? <CheckList checks={p.checks} onFix={p.onFix} /> : <p className="text-sm text-ink">Everything is filled in and matches your standard wording.</p>}
      </Panel>
      <Panel title="Send for signature">
        <ol className="mb-4 list-decimal space-y-1 pl-5 text-sm text-ink">
          <li>{p.signer.signer_name || "The client"} gets one email and signs {p.docTitles.length > 1 ? "both documents in one session" : "the document"}.</li>
          <li>{p.content.advisor.signer_name || "GBTN"} gets an email to countersign, signed in to the portal.</li>
          <li>Both sides get the sealed copy, the deal moves to Won, and the deliverables become a checklist.</li>
        </ol>
        {p.isAdmin ? (
          <>
            {p.workspace ? (
              <p className="mb-3 text-sm text-muted">Filed in the {p.workspace.name} client workspace.</p>
            ) : (
              <div className="mb-3">
                <Field label="Client workspace" hint="Where the signed copy and their portal live.">
                  <Select value={choice} onChange={(e) => setChoice(e.target.value)}>
                    <option value="">Create a new one: {p.companyName}</option>
                    {p.workspaces.map((w) => <option key={w.id} value={w.id}>Use {w.name}</option>)}
                  </Select>
                </Field>
              </div>
            )}
            <div className="flex flex-wrap gap-2">
              <Button disabled={blocked} onClick={() => { setError(""); setConfirm(true); }}>Send for signature</Button>
              {p.status === "review" ? (
                <Button variant="secondary" disabled={!!p.busy} onClick={() => void p.onReview(false)}>Back to draft</Button>
              ) : null}
            </div>
          </>
        ) : p.status === "review" ? (
          <div className="flex flex-wrap items-center gap-3">
            <p className="text-sm text-ink">With an admin to review and send.</p>
            <Button variant="secondary" disabled={!!p.busy} onClick={() => void p.onReview(false)}>Take it back</Button>
          </div>
        ) : (
          <Button disabled={blocked || !!p.busy} onClick={() => void p.onReview(true)}>Ready for review</Button>
        )}
      </Panel>

      <Modal open={confirm} onClose={() => { if (!sending) setConfirm(false); }} title="Send for signature?">
        <div className="flex flex-col gap-3 text-sm text-ink">
          <p>
            <strong>{p.docTitles.join(" and ")}</strong> will go to <strong>{p.signer.signer_name}</strong> at <strong>{p.signer.signer_email}</strong> now.
          </p>
          {!p.workspace ? <p>{chosen ? `It will be filed under ${chosen.name}.` : `A new client workspace, ${p.companyName}, will be created.`}</p> : null}
          {p.checks.length ? <ul className="list-disc pl-5 text-muted">{p.checks.map((c) => <li key={c.text}>{c.text}</li>)}</ul> : null}
          <ErrorText>{error}</ErrorText>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" disabled={sending} onClick={() => setConfirm(false)}>Cancel</Button>
            <Button disabled={sending} onClick={() => void send()}>{sending ? "Sending…" : "Send it"}</Button>
          </div>
        </div>
      </Modal>
    </>
  );
}

function SigningTab(p: Props) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [link, setLink] = useState<string | null>(null);
  const [voiding, setVoiding] = useState(false);
  const e = p.envelope;
  const closed = !!e && ["declined", "voided", "expired"].includes(e.status);

  async function run(fn: () => Promise<{ error?: string; message?: string; link?: string | null }>) {
    setBusy(true);
    setError("");
    setMessage("");
    setLink(null);
    try {
      const r = await fn();
      if (r.error) setError(r.error);
      else {
        setMessage(r.message ?? "");
        setLink(r.link ?? null);
        router.refresh();
      }
    } catch {
      setError("Something went wrong. Refresh and try again.");
    }
    setBusy(false);
  }
  const sync = () => run(async () => {
    const r = await syncAgreementAction(p.id);
    return r.ok ? { message: r.data?.message } : { error: r.error };
  });

  return (
    <Panel title={p.status === "signed" ? "Signed by both sides" : e ? envelopeStatusLabel(e.status) : STATUS_LABEL[p.status]}>
      {e ? (
        <>
          <p className="mb-3 text-sm text-muted">
            Sent {date(e.sentAt)}{e.status === "in_progress" ? `. The link expires ${date(e.expiresAt)}.` : "."}
          </p>
          <ul className="mb-4 divide-y divide-line">
            {e.recipients.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5 text-sm">
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold text-ink">{r.name}</span>
                  <span className="block break-all text-xs text-muted">{r.email}</span>
                </span>
                <Badge tone={r.status === "signed" ? "green" : r.status === "declined" ? "red" : "blue"}>{recipientStatusLabel(r.status)}</Badge>
                {r.signedAt ? <span className="text-xs text-muted">{date(r.signedAt)}</span> : null}
                {p.isAdmin && e.status === "in_progress" && !["signed", "pending", "declined", "canceled"].includes(r.status) ? (
                  <Button size="sm" variant="secondary" disabled={busy} onClick={() => void run(async () => {
                    const x = await resendRecipientAction({ clientId: e.clientId, envelopeId: e.id, recipientId: r.id });
                    return { error: x.error, message: x.message, link: x.link && !x.link.emailed ? x.link.url : null };
                  })}>Send again</Button>
                ) : null}
              </li>
            ))}
          </ul>
        </>
      ) : null}
      {message ? <p className="mb-3 text-sm text-ink" role="status">{message}</p> : null}
      {link ? <div className="mb-3"><Field label="Private signing link"><TextInput readOnly value={link} onFocus={(x) => x.target.select()} /></Field></div> : null}
      <ErrorText>{error}</ErrorText>
      <div className="mt-3 flex flex-wrap gap-2">
        {e ? (
          <Link href={`/portal/documents?client=${e.clientId}`} className="inline-flex items-center rounded-xl border border-line bg-white px-4 py-2 text-sm font-semibold text-ink hover:bg-paper-soft">
            Open in Documents
          </Link>
        ) : null}
        {p.isAdmin && p.status !== "signed" ? (
          <>
            {closed ? (
              <Button disabled={busy} onClick={() => void run(async () => { const r = await reviseAgreementAction(p.id); return r.ok ? {} : { error: r.error }; })}>Edit and send again</Button>
            ) : (
              <Button variant="secondary" disabled={busy} onClick={() => void sync()}>{e?.status === "completed" ? "Finish updates" : "Check status"}</Button>
            )}
            {e?.status === "in_progress" ? <Button variant="danger" disabled={busy} onClick={() => setVoiding(true)}>Void</Button> : null}
          </>
        ) : null}
      </div>
      <Modal open={voiding} onClose={() => setVoiding(false)} title="Void this agreement?">
        <p className="text-sm text-ink">The signing link stops working and anyone who was sent it is told. You can then edit and send again.</p>
        <div className="mt-4 flex justify-end gap-2">
          <Button variant="secondary" onClick={() => setVoiding(false)}>Keep it</Button>
          <Button variant="danger" onClick={() => {
            setVoiding(false);
            if (e) void run(() => voidEnvelopeAction({ clientId: e.clientId, envelopeId: e.id }));
          }}>Void it</Button>
        </div>
      </Modal>
    </Panel>
  );
}
