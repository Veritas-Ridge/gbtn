import Link from "next/link";
import { requireStaff } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { CrmNav } from "@/components/portal/crm/crm-nav";
import { MailboxCard, TodayRow } from "@/components/portal/crm/today-client";
import { PortalHeader, PortalShell } from "@/components/portal/ui";
import { getFirmConnection } from "@/lib/crm/billing/service";
import { microsoftConfig } from "@/lib/crm/mail/microsoft";
import { getMailConnection } from "@/lib/crm/mail/sync";
import { loadToday } from "@/lib/crm/today";
import { relativeTime } from "@/lib/format";

const MAIL_NOTE: Record<string, string> = {
  connected: "Outlook is connected.",
  cancelled: "Outlook wasn't connected.",
  expired: "That sign-in timed out. Try connecting again.",
  not_configured: "Email isn't set up yet. An admin can do it in Settings.",
  error: "Outlook didn't connect. Try again in a minute.",
};

export default async function TodayPage({ searchParams }: { searchParams: Promise<{ mail?: string; who?: string }> }) {
  const session = await requireStaff();
  const sp = await searchParams;
  const everyone = sp.who === "all";
  const db = createAdminClient();
  const [today, [mailbox, mailSetUp], firm] = await Promise.all([
    loadToday(db, session, { everyone }),
    // Undefined means the read failed, which isn't the same as not connected.
    Promise.all([getMailConnection(db, session.user.id), microsoftConfig().then(Boolean)]).catch((e) => {
      console.error("[crm-today] mailbox", e instanceof Error ? e.message : "failed");
      return [undefined, false] as const;
    }),
    session.isAdmin ? getFirmConnection(db).catch(() => null) : null,
  ]);
  const date = new Date().toLocaleDateString("en-US", { timeZone: "America/Phoenix", weekday: "long", month: "long", day: "numeric" });
  const shown = today.sections.filter((s) => s.items.length || s.failed);
  const partial = today.sections.some((s) => s.failed);
  const waiting = today.openCount === 0 ? (partial ? "" : "Nothing is waiting on you.") : `${today.openCount} thing${today.openCount === 1 ? "" : "s"} to look at.`;
  const note = sp.mail ? MAIL_NOTE[sp.mail] : null;

  return (
    <PortalShell wide>
      <PortalHeader
        title="Today"
        subtitle={[`${date}.`, waiting, partial ? "Some of this didn't load." : ""].filter(Boolean).join(" ")}
      />
      <CrmNav />
      {note ? <p className="mt-5 rounded-xl border border-line bg-white px-4 py-3 text-sm text-ink" role="status">{note}</p> : null}
      {firm?.lastError ? (
        <p className="mt-5 rounded-xl bg-watch-tint px-4 py-3 text-sm text-watch">
          GBTN&apos;s QuickBooks didn&apos;t update. <Link href="/portal/crm/profit" className="font-semibold underline">See why</Link>
        </p>
      ) : null}

      <div className="mt-6 grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="flex min-w-0 flex-col gap-5">
          <nav className="flex gap-4 text-sm" aria-label="Whose tasks">
            {[{ label: "Your tasks", href: "/portal/crm", on: !everyone }, { label: "Everyone's tasks", href: "/portal/crm?who=all", on: everyone }].map((t) => (
              <Link key={t.href} href={t.href} aria-current={t.on ? "page" : undefined} className={t.on ? "font-semibold text-ink" : "text-muted hover:text-ink"}>{t.label}</Link>
            ))}
          </nav>
          {shown.length === 0 ? (
            <div className="rounded-2xl border border-line bg-white px-5 py-12 text-center ring-soft">
              <p className="text-base font-bold text-ink">You&apos;re caught up</p>
              <p className="mt-1 text-sm text-muted">Tasks, agreements, client dates and new leads show here when they need you.</p>
            </div>
          ) : shown.map((s) => (
            <section key={s.key} className="rounded-2xl border border-line bg-white ring-soft">
              <div className="flex items-baseline justify-between border-b border-line px-5 py-3">
                <h2 className="text-sm font-bold text-ink">
                  {s.title} {s.failed ? null : <span className="font-normal text-muted">({s.items.length + s.more})</span>}
                </h2>
                {s.moreHref ? <Link href={s.moreHref} className="text-xs font-semibold text-brand-700 hover:underline">See all</Link> : null}
              </div>
              {s.failed ? <p className="px-5 py-4 text-sm text-muted">This couldn&apos;t load. Refresh to try again.</p> : (
                <ul className="divide-y divide-line">{s.items.map((i) => <TodayRow key={i.id} item={i} />)}</ul>
              )}
              {s.more ? <p className="border-t border-line px-5 py-2.5 text-xs text-muted">{s.more} more</p> : null}
            </section>
          ))}
        </div>

        <div className="flex flex-col gap-5">
          <section className="rounded-2xl border border-line bg-white p-5 ring-soft">
            <h2 className="text-sm font-bold text-ink">Client meetings today</h2>
            {today.meetings === null || mailbox === undefined ? (
              <p className="mt-1 text-sm text-muted">This couldn&apos;t load. Refresh to try again.</p>
            ) : today.meetings.length === 0 ? (
              <p className="mt-1 text-sm text-muted">{mailbox ? "None with your contacts." : "Connect Outlook to see them here."}</p>
            ) : (
              <ul className="mt-3 flex flex-col gap-3">
                {today.meetings.map((m) => (
                  <li key={m.id} className="text-sm">
                    <p className="text-xs font-semibold text-muted">{m.time}</p>
                    {m.link ? <a href={m.link} target="_blank" rel="noopener noreferrer" className="font-semibold text-ink hover:text-brand-700">{m.subject}</a> : <p className="font-semibold text-ink">{m.subject}</p>}
                    {m.href ? <Link href={m.href} className="block text-brand-700 hover:underline">{m.company ?? "See contact"}</Link> : null}
                    {m.location ? <p className="break-words text-xs text-muted">{m.location}</p> : null}
                  </li>
                ))}
              </ul>
            )}
          </section>
          {mailbox === undefined ? null : (
            <MailboxCard
              configured={mailSetUp} isAdmin={session.isAdmin} connection={mailbox}
              lastRead={mailbox?.lastSyncedAt ? relativeTime(mailbox.lastSyncedAt) : null}
            />
          )}
        </div>
      </div>
    </PortalShell>
  );
}
