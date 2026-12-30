import Link from "next/link";
import { Badge } from "@/components/portal/crm/ui";
import { EmptyState } from "@/components/portal/ui";
import { appBaseUrl } from "@/lib/crm/comms";
import type { SaidLine } from "@/lib/meetings/service";
import type { Meeting } from "@/lib/meetings/types";
import { CopyLink, MeetingActions, When } from "./meetings-client";

// The meeting list and the page for one meeting, the same in the CRM and in a
// client's portal. The pages check access; these only draw.

export const meetUrl = (code: string) => `${appBaseUrl()}/meet/${code}`;

function statusOf(m: Meeting): { label: string; tone: "neutral" | "blue" } {
  if (m.status === "live") return { label: "Live now", tone: "blue" };
  if (m.status === "cancelled") return { label: "Cancelled", tone: "neutral" };
  if (m.status === "scheduled") {
    return Date.parse(m.starts_at) + m.minutes * 60_000 < Date.now()
      ? { label: "Didn't start", tone: "neutral" }
      : { label: "Upcoming", tone: "neutral" };
  }
  if (m.notes_status === "ready") return { label: "Notes ready", tone: "blue" };
  if (m.notes_status === "failed") return { label: "Notes need a retry", tone: "neutral" };
  if (m.notes_status === "pending" || m.notes_status === "building") return { label: "Writing notes", tone: "neutral" };
  return { label: "Ended", tone: "neutral" };
}

const isOpen = (m: Meeting) =>
  m.status === "live" || (m.status === "scheduled" && Date.parse(m.starts_at) + (m.minutes + 30) * 60_000 >= Date.now());

export function MeetingList({ meetings, href }: { meetings: Meeting[]; href: (id: string) => string }) {
  if (!meetings.length) return <EmptyState title="No meetings yet" body="Start one now, or schedule one and send the link." />;
  const open = meetings.filter(isOpen).sort((a, b) => a.starts_at.localeCompare(b.starts_at));
  const past = meetings.filter((m) => !isOpen(m));
  return (
    <div className="flex flex-col gap-8">
      {open.length ? <Group title="Coming up" rows={open} href={href} /> : null}
      {past.length ? <Group title="Past" rows={past} href={href} /> : null}
    </div>
  );
}

function Group({ title, rows, href }: { title: string; rows: Meeting[]; href: (id: string) => string }) {
  return (
    <section>
      <h2 className="mb-3 text-base font-bold text-ink">{title}</h2>
      <ul className="divide-y divide-line rounded-2xl border border-line bg-white ring-soft">
        {rows.map((m) => {
          const s = statusOf(m);
          return (
            <li key={m.id} className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <Link href={href(m.id)} className="font-semibold text-ink hover:text-brand-700">{m.title}</Link>
                  <Badge tone={s.tone}>{s.label}</Badge>
                </div>
                <p className="mt-1 text-muted"><When iso={m.started_at ?? m.starts_at} /></p>
              </div>
              {isOpen(m) ? (
                <div className="flex shrink-0 gap-2">
                  <CopyLink url={meetUrl(m.code)} />
                  <a href={`/meet/${m.code}`} className="btn btn-sm btn-secondary">Join</a>
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export function MeetingRecord({ meeting: m, people, lines, canDelete }: {
  meeting: Meeting;
  people: string[];
  /** Null when this person may read the notes but not every word. */
  lines: SaidLine[] | null;
  canDelete: boolean;
}) {
  const ended = m.status === "ended";
  const n = m.notes;
  const stuck = m.notes_status === "building" && Date.now() - Date.parse(m.notes_started_at ?? m.created_at) > 10 * 60_000;
  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <div className="flex flex-col gap-3 text-sm text-muted">
        <p><When iso={m.started_at ?? m.starts_at} /></p>
        {people.length ? <p>{people.join(", ")}</p> : null}
        {isOpen(m) ? (
          <div className="flex flex-wrap gap-2">
            <a href={`/meet/${m.code}`} className="btn btn-sm btn-primary">Join</a>
            <CopyLink url={meetUrl(m.code)} />
          </div>
        ) : null}
        <MeetingActions
          id={m.id}
          canCancel={m.status === "scheduled"}
          canWrite={ended && (m.notes_status === "failed" || m.notes_status === "pending" || stuck)}
          canDelete={canDelete && ended && (Boolean(n) || Boolean(lines?.length)) && (m.notes_status !== "building" || stuck)}
        />
      </div>

      {n ? (
        <section className="rounded-2xl border border-line bg-white p-6 text-ink ring-soft">
          <h2 className="text-base font-bold">Summary</h2>
          <p className="mt-2 whitespace-pre-line">{n.summary}</p>
          {n.decisions.length ? (
            <>
              <h2 className="mt-6 text-base font-bold">Decisions</h2>
              <ul className="mt-2 list-disc space-y-1 pl-5">{n.decisions.map((d, i) => <li key={i}>{d}</li>)}</ul>
            </>
          ) : null}
          {n.actions.length ? (
            <>
              <h2 className="mt-6 text-base font-bold">Actions</h2>
              <ul className="mt-2 divide-y divide-line">
                {n.actions.map((a, i) => (
                  <li key={i} className="py-2">
                    {a.task}
                    {a.owner || a.due ? <span className="block text-sm text-muted">{[a.owner, a.due].filter(Boolean).join(", ")}</span> : null}
                  </li>
                ))}
              </ul>
            </>
          ) : null}
          <p className="mt-6 text-sm text-muted">Written by AI from the transcript. Check anything important.</p>
        </section>
      ) : ended ? (
        <EmptyState
          title={m.notes_status === "none" ? "No notes" : m.notes_status === "failed" ? "The notes weren't written" : "Writing the notes"}
          body={
            m.notes_status === "none"
              ? m.transcription === "declined"
                ? "Someone asked for notes to stay off."
                : "Nothing was transcribed in this meeting."
              : m.notes_status === "failed"
                ? (m.notes_error ?? "Try again.")
                : "This takes a minute or two. Refresh to check."
          }
        />
      ) : null}

      {lines?.length ? (
        <details className="rounded-2xl border border-line bg-white p-6 ring-soft">
          <summary className="cursor-pointer font-bold text-ink">Full transcript</summary>
          <div className="mt-4 flex flex-col gap-3">
            {lines.map((l) => (
              <p key={l.id} className="text-ink"><span className="font-semibold">{l.name}:</span> {l.text}</p>
            ))}
          </div>
        </details>
      ) : null}
    </div>
  );
}
