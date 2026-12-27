"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition, type DragEvent, type ReactNode } from "react";
import { Button, ErrorText, Field, Modal, Select, TextArea, TextInput } from "./ui";
import { createDeal, moveDealStage } from "@/lib/crm/actions";
import { createEngagementAction } from "@/lib/crm/engagement-actions";
import { formatCurrency } from "@/lib/format";
import { dealMoney, moneyText } from "@/lib/crm/deal-money";
import type { CrmDealJoined, CrmStage, OfferRung } from "@/lib/crm/types";
import { contactName, OFFER_RUNGS, RUNG_LABEL } from "@/lib/crm/types";

type Opt = { id: string; name: string };
type DealEngagement = { rung: OfferRung | null; name: string };

const PER: Record<string, string> = { monthly: "/mo", annual: "/yr" };
const total = (list: CrmDealJoined[]) => moneyText(dealMoney(list));

// Open stages wrap to fill the width, so the whole pipeline is on screen with no
// sideways scrolling and phones get one stage under another. Won and Lost sit
// below, because finished deals pile up and would crowd out the live ones.
export function DealBoard({
  stages,
  deals,
  contacts,
  companies,
  engagementsByDeal,
  clients,
}: {
  stages: CrmStage[];
  deals: CrmDealJoined[];
  contacts: { id: string; first_name: string | null; last_name: string | null; email: string | null }[];
  companies: Opt[];
  engagementsByDeal: Record<string, DealEngagement>;
  clients: Opt[];
}) {
  const router = useRouter();
  const [, start] = useTransition();
  const [dragId, setDragId] = useState<string | null>(null);
  const [overStage, setOverStage] = useState<string | null>(null);
  const [showNew, setShowNew] = useState(false);
  const [engageDeal, setEngageDeal] = useState<CrmDealJoined | null>(null);
  const [moveDeal, setMoveDeal] = useState<CrmDealJoined | null>(null);
  const [localDeals, setLocalDeals] = useState(deals);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [lostMove, setLostMove] = useState<{ deal: CrmDealJoined; stage: CrmStage } | null>(null);
  const [lostReason, setLostReason] = useState("");
  const [lostError, setLostError] = useState("");

  // Re-sync the board whenever the server prop changes (e.g. after a successful
  // move's router.refresh, or another edit) so optimistic state never drifts.
  useEffect(() => setLocalDeals(deals), [deals]);

  const openStages = stages.filter((s) => !s.is_won && !s.is_lost);
  const closedStages = stages.filter((s) => s.is_won || s.is_lost);
  const byStage = (stageId: string) => localDeals.filter((d) => d.stage_id === stageId);
  // Deleting a stage clears stage_id on its deals. Show them, or they vanish.
  const unplaced = localDeals.filter((d) => !stages.some((s) => s.id === d.stage_id));

  function applyMove(deal: CrmDealJoined, stage: CrmStage, reason?: string) {
    const from = deal.stage_id;
    const place = (stage_id: string | null) =>
      setLocalDeals((prev) => prev.map((d) => (d.id === deal.id ? { ...d, stage_id } : d)));
    const failed = (message: string) => {
      place(from);
      if (reason === undefined) setError(`${deal.title} didn't move. ${message}`);
      else setLostError(message);
    };
    setError("");
    setNotice("");
    setBusy(true);
    place(stage.id);
    start(async () => {
      try {
        const res = await moveDealStage(deal.id, stage.id, reason);
        if (!res.ok) failed(res.error);
        else {
          setNotice(`Moved ${deal.title} to ${stage.name}.`);
          closeLost();
        }
      } catch {
        failed("Check your connection and try again.");
      } finally {
        setBusy(false);
        router.refresh();
      }
    });
  }

  function requestMove(deal: CrmDealJoined | undefined, stage: CrmStage) {
    if (!deal || busy || deal.stage_id === stage.id) return;
    if (stage.is_lost) {
      setLostError("");
      setLostReason("");
      setLostMove({ deal, stage });
    } else applyMove(deal, stage);
  }

  function closeLost() {
    setLostMove(null);
    setLostReason("");
    setLostError("");
  }

  const dropZone = (stage: CrmStage) => ({
    onDragOver: (e: DragEvent) => {
      if (!dragId) return;
      e.preventDefault();
      setOverStage(stage.id);
    },
    onDrop: (e: DragEvent) => {
      e.preventDefault();
      const deal = localDeals.find((d) => d.id === dragId);
      setOverStage(null);
      setDragId(null);
      requestMove(deal, stage);
    },
  });

  const card = (d: CrmDealJoined) => (
    <DealCard
      key={d.id}
      deal={d}
      engagement={engagementsByDeal[d.id]}
      busy={busy}
      onDragStart={() => setDragId(d.id)}
      onDragEnd={() => {
        setDragId(null);
        setOverStage(null);
      }}
      onMove={() => setMoveDeal(d)}
      onEngage={() => setEngageDeal(d)}
    />
  );

  const panel = "min-w-0 rounded-2xl border bg-paper-soft/60 p-2.5";
  const edge = (id: string) => (overStage === id ? "border-brand-700" : "border-line");

  return (
    <>
      <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
        <p role="status" className="text-sm text-muted">
          {notice}
        </p>
        <Button onClick={() => setShowNew(true)} className="ml-auto">
          New deal
        </Button>
      </div>
      <div role="alert" className="mt-3 empty:hidden">
        {error ? <ErrorText>{error}</ErrorText> : null}
      </div>

      {unplaced.length ? (
        <section className={`${panel} mt-4 border-line`}>
          <StageHeading name="No stage" deals={unplaced} />
          <p className="mb-2 px-1 text-sm text-muted">These deals lost their stage. Move each one to put it back.</p>
          <div className={CARD_GRID}>{unplaced.map(card)}</div>
        </section>
      ) : null}

      <div className="mt-4 grid gap-2.5 sm:grid-cols-[repeat(auto-fit,minmax(10rem,1fr))]">
        {openStages.map((s) => {
          const list = byStage(s.id);
          return (
            <section key={s.id} {...dropZone(s)} className={`${panel} ${edge(s.id)}`}>
              <StageHeading name={s.name} deals={list} />
              {list.length ? (
                <div className="flex flex-col gap-2">{list.map(card)}</div>
              ) : (
                <p className="hidden px-1 py-4 text-center text-xs text-caption sm:block">Drop deals here</p>
              )}
            </section>
          );
        })}
      </div>

      <div className="mt-2.5 grid gap-2.5 lg:grid-cols-2">
        {closedStages.map((s) => (
          <section key={s.id} {...dropZone(s)} className={`${panel} ${edge(s.id)}`}>
            <ClosedDeals stage={s} deals={byStage(s.id)} preview={s.is_won ? 3 : 0} card={card} />
          </section>
        ))}
      </div>

      <NewDealModal
        open={showNew}
        onClose={() => setShowNew(false)}
        // A new deal starts open. Winning or losing one has to go through a move,
        // which is what sets its status and close date.
        stages={openStages}
        contacts={contacts}
        companies={companies}
      />

      <CreateEngagementModal
        deal={engageDeal}
        clients={clients}
        onClose={() => setEngageDeal(null)}
      />

      {/* A list of buttons, not a select: arrowing through a closed select fires a
          change per key in some browsers, and every stage move creates a task. */}
      <Modal open={!!moveDeal} onClose={() => setMoveDeal(null)} title={moveDeal ? `Move ${moveDeal.title}` : "Move deal"}>
        <ul className="flex flex-col gap-1.5">
          {stages.map((s) => {
            const here = s.id === moveDeal?.stage_id;
            return (
              <li key={s.id}>
                <button
                  type="button"
                  disabled={here || busy}
                  onClick={() => {
                    const deal = moveDeal ?? undefined;
                    setMoveDeal(null);
                    requestMove(deal, s);
                  }}
                  className="flex min-h-11 w-full items-center justify-between gap-3 rounded-xl border border-line bg-white px-3 py-2 text-left text-sm font-semibold text-ink hover:bg-paper-soft disabled:bg-paper-soft disabled:text-muted"
                >
                  {s.name}
                  {here ? <span className="text-xs font-normal">Here now</span> : null}
                </button>
              </li>
            );
          })}
        </ul>
      </Modal>

      <Modal open={!!lostMove} onClose={closeLost} title={lostMove ? `Move ${lostMove.deal.title} to ${lostMove.stage.name}` : "Lost reason"}>
        <div className="flex flex-col gap-3">
          <Field label="Why was this deal lost?">
            <TextArea
              value={lostReason}
              onChange={(e) => setLostReason(e.target.value)}
              placeholder="e.g. Chose another firm, budget cut, went quiet"
            />
          </Field>
          <ErrorText>{lostError}</ErrorText>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={closeLost}>
              Cancel
            </Button>
            <Button
              onClick={() => lostMove && applyMove(lostMove.deal, lostMove.stage, lostReason.trim())}
              disabled={busy || !lostReason.trim()}
            >
              {busy ? "Moving…" : "Mark as lost"}
            </Button>
          </div>
        </div>
      </Modal>
    </>
  );
}

const CARD_GRID = "grid gap-2 sm:grid-cols-[repeat(auto-fill,minmax(10rem,1fr))]";

function StageHeading({ name, deals }: { name: string; deals: CrmDealJoined[] }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-2 px-1 pb-2">
      <h2 className="text-sm font-bold text-ink">
        {name} <span className="font-normal text-muted">{deals.length}</span>
      </h2>
      {deals.length ? <span className="text-right text-xs text-muted">{total(deals)}</span> : null}
    </div>
  );
}

function ClosedDeals({
  stage,
  deals,
  preview,
  card,
}: {
  stage: CrmStage;
  deals: CrmDealJoined[];
  preview: number;
  card: (d: CrmDealJoined) => ReactNode;
}) {
  const [all, setAll] = useState(false);
  const shown = all ? deals : deals.slice(0, preview);
  return (
    <>
      <StageHeading name={stage.name} deals={deals} />
      {shown.length ? <div className={CARD_GRID}>{shown.map(card)}</div> : null}
      {deals.length > preview ? (
        <button
          type="button"
          aria-expanded={all}
          onClick={() => setAll(!all)}
          className="mt-1 min-h-11 px-1 text-sm font-semibold text-brand-700 hover:underline sm:min-h-8"
        >
          {all ? "Show fewer" : `${preview ? "Show all" : "Show"} ${deals.length}`}
          <span className="sr-only"> in {stage.name}</span>
        </button>
      ) : null}
    </>
  );
}

function DealCard({
  deal: d,
  engagement,
  busy,
  onDragStart,
  onDragEnd,
  onMove,
  onEngage,
}: {
  deal: CrmDealJoined;
  engagement?: DealEngagement;
  busy: boolean;
  onDragStart: () => void;
  onDragEnd: () => void;
  onMove: () => void;
  onEngage: () => void;
}) {
  const action = "min-h-11 text-xs font-semibold text-brand-700 hover:underline disabled:opacity-50 sm:min-h-7";
  return (
    <article
      draggable={!busy}
      onDragStart={(e) => {
        e.dataTransfer.setData("text/plain", d.title); // Firefox won't start a drag without data
        e.dataTransfer.effectAllowed = "move";
        onDragStart();
      }}
      onDragEnd={onDragEnd}
      className="min-w-0 cursor-grab rounded-xl border border-line bg-white p-3 ring-soft active:cursor-grabbing"
    >
      <Link
        href={`/portal/crm/deals/${d.id}`}
        draggable={false}
        className="text-sm font-semibold text-ink [overflow-wrap:anywhere] hover:underline"
      >
        {d.title}
      </Link>
      <p className="mt-0.5 text-xs text-muted [overflow-wrap:anywhere]">
        {d.company?.name}
        {d.company && d.contact ? <br /> : null}
        {d.contact ? (
          <Link href={`/portal/crm/contacts/${d.contact.id}`} draggable={false} className="text-brand-700 hover:underline">
            {contactName(d.contact)}
          </Link>
        ) : null}
        {!d.company && !d.contact ? "No company yet" : null}
      </p>
      <p className="mt-2 text-sm font-bold text-ink">
        {formatCurrency(Number(d.value))}
        <span className="font-normal text-muted">{PER[d.value_type] ?? ""}</span>
      </p>
      {engagement ? (
        <span className="mt-2 inline-flex rounded-xl bg-brand-50 px-2.5 py-1 text-xs font-semibold text-brand-700">
          Engagement{engagement.rung ? `: ${RUNG_LABEL[engagement.rung]}` : ""}
        </span>
      ) : null}
      <div className="mt-2 flex flex-wrap items-center gap-x-3 border-t border-line/60 pt-1">
        <button type="button" disabled={busy} onClick={onMove} aria-label={`Move to another stage: ${d.title}`} className={action}>
          Move to
        </button>
        {engagement ? null : (
          <button type="button" onClick={onEngage} aria-label={`Add engagement: ${d.title}`} className={action}>
            Add engagement
          </button>
        )}
      </div>
    </article>
  );
}

function NewDealModal({
  open,
  onClose,
  stages,
  contacts,
  companies,
}: {
  open: boolean;
  onClose: () => void;
  stages: CrmStage[];
  contacts: { id: string; first_name: string | null; last_name: string | null; email: string | null }[];
  companies: Opt[];
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  const [form, setForm] = useState({
    title: "",
    value: "",
    value_type: "one_time",
    stage_id: stages[0]?.id ?? "",
    contact_id: "",
    company_id: "",
    expected_close: "",
  });
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));

  function submit() {
    setError("");
    start(async () => {
      const res = await createDeal({
        title: form.title,
        value: Number(form.value) || 0,
        value_type: form.value_type,
        stage_id: form.stage_id || null,
        contact_id: form.contact_id || null,
        company_id: form.company_id || null,
        expected_close: form.expected_close || null,
      });
      if (!res.ok) return setError(res.error);
      setForm((f) => ({ ...f, title: "", value: "", contact_id: "", company_id: "", expected_close: "" }));
      onClose();
      router.refresh();
    });
  }

  return (
    <Modal open={open} onClose={onClose} title="New deal">
      <div className="flex flex-col gap-3">
        <Field label="Title">
          <TextInput value={form.title} onChange={set("title")} placeholder="e.g. Acme Studio, fractional CFO" />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Value ($)">
            <TextInput type="number" value={form.value} onChange={set("value")} />
          </Field>
          <Field label="Type">
            <Select value={form.value_type} onChange={set("value_type")}>
              <option value="one_time">One time</option>
              <option value="monthly">Monthly</option>
              <option value="annual">Annual</option>
            </Select>
          </Field>
        </div>
        <Field label="Stage">
          <Select value={form.stage_id} onChange={set("stage_id")}>
            {stages.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </Select>
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Contact">
            <Select value={form.contact_id} onChange={set("contact_id")}>
              <option value="">None</option>
              {contacts.map((c) => (
                <option key={c.id} value={c.id}>
                  {contactName(c)}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Company">
            <Select value={form.company_id} onChange={set("company_id")}>
              <option value="">None</option>
              {companies.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <Field label="Expected close">
          <TextInput type="date" value={form.expected_close} onChange={set("expected_close")} />
        </Field>
        <ErrorText>{error}</ErrorText>
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={pending || !form.title.trim()}>
            {pending ? "Saving…" : "Create deal"}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

// Advantage OS: convert a deal into a client engagement on the offer ladder.
// Staff pick a rung and either link an existing client or create a new one from
// the deal. The write goes through createEngagementAction (assertStaff +
// service role); this component only collects input.
function CreateEngagementModal({
  deal,
  clients,
  onClose,
}: {
  deal: CrmDealJoined | null;
  clients: Opt[];
  onClose: () => void;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  const [rung, setRung] = useState<OfferRung>("diagnose");
  const [clientId, setClientId] = useState("");
  const [newName, setNewName] = useState("");

  // Reset the form each time a different deal opens the modal.
  useEffect(() => {
    if (!deal) return;
    setError("");
    setRung("diagnose");
    setClientId(clients.length > 0 ? clients[0].id : "__new__");
    setNewName(deal.company?.name ?? deal.title ?? "");
  }, [deal, clients]);

  const creatingNew = clientId === "__new__";

  function submit() {
    if (!deal) return;
    if (creatingNew && !newName.trim()) {
      setError("Enter a name for the new client.");
      return;
    }
    setError("");
    start(async () => {
      const res = await createEngagementAction({
        dealId: deal.id,
        offerRung: rung,
        clientId: creatingNew ? undefined : clientId,
        newClientName: creatingNew ? newName.trim() : undefined,
        dealTitle: deal.title,
      });
      if (!res.ok) return setError(res.error);
      onClose();
      router.refresh();
    });
  }

  return (
    <Modal open={!!deal} onClose={onClose} title="Create engagement">
      <div className="flex flex-col gap-3">
        <p className="text-sm text-muted">
          Convert <span className="font-semibold text-ink">{deal?.title}</span> into a client
          engagement on the Advantage OS ladder (Engage).
        </p>
        <Field label="Ladder rung">
          <Select value={rung} onChange={(e) => setRung(e.target.value as OfferRung)}>
            {OFFER_RUNGS.map((r) => (
              <option key={r} value={r}>
                {RUNG_LABEL[r]}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Client">
          <Select value={clientId} onChange={(e) => setClientId(e.target.value)}>
            {clients.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
            <option value="__new__">＋ New client from this deal</option>
          </Select>
        </Field>
        {creatingNew ? (
          <Field label="New client name">
            <TextInput
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Company name"
            />
          </Field>
        ) : null}
        <ErrorText>{error}</ErrorText>
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={pending}>
            {pending ? "Creating…" : "Create engagement"}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
