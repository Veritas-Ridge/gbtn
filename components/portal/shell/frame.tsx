"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, useTransition, type ReactNode } from "react";
import type { Client } from "@/lib/types";
import type { ClientRole } from "@/lib/permissions";
import { clientSpace, firmSpace, locate, spaceOf, type FeatureMap, type NavSection, type NavTab } from "@/lib/portal/nav";
import { Icon } from "./icons";
import { Palette, type Command } from "./palette";
import { usePopover } from "./popover";
import { QuickCreate, type NewKind, type OnRecord } from "./quick-create";

// The frame around every portal page: the menu, the tabs across the top, search
// and New. What's in the menu comes from lib/portal/nav.ts. It only decides
// which links show. Every page checks access itself.

const NEW: { kind: NewKind; label: string }[] = [
  { kind: "task", label: "Task" },
  { kind: "contact", label: "Contact" },
  { kind: "company", label: "Company" },
  { kind: "deal", label: "Deal" },
];
const RECORD = /^\/portal\/crm\/(contacts|companies|deals)\/([0-9a-f-]{36})/;
const RECORD_KIND = { contacts: "contact", companies: "company", deals: "deal" } as const;
/** How many clients the GBTN menu lists before it hands over to the picker. */
const CLIENTS_IN_MENU = 7;

const initials = (name: string) =>
  name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("") || "?";

type Props = {
  isAdmin: boolean;
  /** GBTN staff (admin or employee). Employees see GBTN's own pages and no client data. */
  isStaff: boolean;
  clients: Client[];
  defaultClientId: string | null;
  userEmail: string;
  /** clientId to this person's role there. Empty for platform admins. */
  roles: Record<string, ClientRole>;
  features: FeatureMap | null;
  children: ReactNode;
};

export function PortalFrame({ isAdmin, isStaff, clients, defaultClientId, userEmail, roles, features, children }: Props) {
  const pathname = usePathname();
  const router = useRouter();
  const param = useSearchParams().get("client");

  // Client pages resolve ?client= on the server and fall back to the first
  // client (getActiveClient), so mirror that exactly there: the menu must never
  // name a different client than the page is showing. Pages that belong to no
  // client remember the last one.
  const here = spaceOf(pathname);
  const validParam = clients.some((c) => c.id === param) ? param : null;
  const [lastClientId, setLastClientId] = useState<string | null>(validParam);
  const clientId = validParam ?? (here === "client" ? null : lastClientId) ?? defaultClientId;
  if (clientId !== lastClientId) setLastClientId(clientId);
  const [lastSpace, setLastSpace] = useState<"firm" | "client">(here ?? (isStaff ? "firm" : "client"));
  const space = isStaff ? here ?? lastSpace : "client";
  if (space !== lastSpace) setLastSpace(space);

  const client = clients.find((c) => c.id === clientId) ?? null;
  const viewer = useMemo(() => ({ isAdmin, isStaff }), [isAdmin, isStaff]);
  const forClient = useCallback(
    (c: Client | null) => clientSpace(viewer, c, c ? roles[c.id] ?? null : null, features),
    [viewer, roles, features]
  );
  const firm = useMemo(() => firmSpace(viewer), [viewer]);
  const mine = useMemo(() => forClient(client), [forClient, client]);
  const current = space === "firm" ? firm : mine;
  const at = locate(current.sections, pathname);

  const link = useCallback((t: NavTab, id = clientId) => (spaceOf(t.href) === "firm" || !id ? t.href : `${t.href}?client=${id}`), [clientId]);

  // The page keeps showing the old client until the new one is ready, so name the one on its way.
  const [loading, startSwitch] = useTransition();
  const [picked, setPicked] = useState<string | null>(null);
  const openClient = useCallback(
    (c: Client) => {
      // Stay on the same page when the other client has it. Otherwise go to their home.
      const same = here === "client" && (locate(forClient(c).sections, pathname) || clientSettings(forClient(c).settings, pathname));
      setPicked(c.id);
      startSwitch(() => router.push(`${same ? pathname : "/portal"}?client=${c.id}`));
    },
    [here, forClient, pathname, router]
  );

  const [drawer, setDrawer] = useState(false);
  const [searching, setSearching] = useState(false);
  const [creating, setCreating] = useState<NewKind | null>(null);
  const [saved, setSaved] = useState("");
  const [mac, setMac] = useState(false);
  useEffect(() => setMac(/Mac|iPhone|iPad/.test(navigator.userAgent)), []);
  useEffect(() => setDrawer(false), [pathname, param]);
  useEffect(() => {
    if (!saved) return;
    const t = setTimeout(() => setSaved(""), 4000);
    return () => clearTimeout(t);
  }, [saved]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "k") {
        // Not over a form or a question that's already open.
        if (document.querySelector('dialog[open], [role="dialog"][aria-modal="true"]')) return;
        e.preventDefault();
        setSearching(true);
      }
    };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, []);

  const record = pathname.match(RECORD);
  const on: OnRecord = record ? { kind: RECORD_KIND[record[1] as keyof typeof RECORD_KIND], id: record[2] } : null;

  const signOut = useRef<HTMLFormElement>(null);
  const go = useCallback((href: string) => router.push(href), [router]);
  const settings: NavTab[] = [
    ...(space === "firm" ? firm.settings : mine.settings),
    ...(isAdmin ? [{ label: "Admin", href: "/portal/admin", words: "users clients integrations invite" }] : mine.sections.length && client && roles[client.id] === "admin" ? [{ label: "Your team", href: "/portal/admin", words: "users invite people" }] : []),
    { label: "Your account", href: "/portal/account", words: "password profile email" },
  ];

  const commands = useMemo<Command[]>(() => {
    const pages = (group: string, sections: NavSection[]) =>
      sections.flatMap((s) =>
        s.tabs.map((t) => ({
          id: t.href,
          group,
          label: t.label === "Overview" || t.label === "Sales" ? `${s.label}: ${t.label}` : t.label,
          detail: s.label === t.label ? null : s.label,
          words: t.words,
          icon: s.icon,
          run: () => go(link(t)),
        }))
      );
    const firmPages = isStaff ? pages("GBTN", firm.sections) : [];
    const clientPages = client ? pages(client.name, mine.sections) : [];
    return [
      ...(isStaff ? NEW.map((n) => ({ id: `new:${n.kind}`, group: "Add", label: `New ${n.label.toLowerCase()}`, words: "create add", icon: "plus" as const, run: () => setCreating(n.kind) })) : []),
      ...(space === "firm" ? [...firmPages, ...clientPages] : [...clientPages, ...firmPages]),
      ...(clients.length > 1 ? clients.map((c) => ({ id: `client:${c.id}`, group: "Clients", label: c.name, detail: c.id === clientId && space === "client" ? "Open now" : null, words: "client switch", icon: "company" as const, run: () => openClient(c) })) : []),
      ...settings.map((t) => ({ id: t.href, group: "Settings", label: t.label, words: t.words, icon: "gear" as const, run: () => go(link(t)) })),
      { id: "signout", group: "Settings", label: "Sign out", words: "log out", icon: "out" as const, run: () => signOut.current?.requestSubmit() },
    ];
    // settings is left out on purpose: it is rebuilt from the same inputs.
  }, [client, clientId, clients, firm, go, isStaff, link, mine, openClient, space]);

  const nameOnItsWay = loading ? clients.find((c) => c.id === picked)?.name : null;
  const spaceName = nameOnItsWay ?? (space === "firm" ? "GBTN" : client?.name ?? "GBTN Portal");

  const menu = (
    <Menu
      {...{ clients, client, space, isStaff, sections: current.sections, active: at?.section.id ?? null, settings, link, openClient, userEmail, pathname, spaceName }}
      loading={Boolean(nameOnItsWay)}
    />
  );
  const tabs = at && at.section.tabs.length > 1 ? at.section.tabs : null;

  return (
    <div className="lg:grid lg:grid-cols-[15rem_minmax(0,1fr)]">
      <aside aria-label="Menu" className="sticky top-0 z-40 hidden h-dvh bg-stage lg:block">{menu}</aside>
      {drawer ? <Drawer onClose={() => setDrawer(false)}>{menu}</Drawer> : null}

      <div className="min-w-0 pb-20 lg:pb-0">
        <header className="sticky top-0 z-30 border-b border-line bg-white">
          <div className="flex h-14 items-stretch gap-3 px-3 sm:px-6 2xl:px-10">
            <button type="button" onClick={() => setDrawer(true)} aria-haspopup="dialog" className="flex min-w-0 items-center gap-2.5 rounded-xl px-1 text-left lg:hidden">
              <Avatar name={spaceName} firm={space === "firm"} />
              <span className="min-w-0 truncate text-[15px] font-semibold text-ink">{spaceName}</span>
              <Icon name="chevrons" className="h-4 w-4 text-caption" />
            </button>
            <div className="hidden min-w-0 flex-1 items-stretch lg:flex">
              {tabs ? <Tabs label={at!.section.label} tabs={tabs} current={at!.tab.href} link={link} /> : <p className="self-center truncate text-sm text-caption">{spaceName}</p>}
            </div>
            <div className="ml-auto flex items-center gap-2">
              <button type="button" onClick={() => setSearching(true)} className="flex h-9 items-center gap-2 rounded-xl border border-line bg-paper-soft px-2.5 text-sm text-caption transition-colors hover:border-stone hover:text-ink pointer-coarse:h-11 pointer-coarse:px-3 xl:w-52">
                <Icon name="search" />
                <span className="max-xl:sr-only">Search</span>
                <kbd className="ml-auto hidden rounded border border-line bg-white px-1.5 font-sans text-2xs xl:inline">{mac ? "⌘ K" : "Ctrl K"}</kbd>
              </button>
              {isStaff ? <NewMenu onPick={setCreating} /> : null}
            </div>
          </div>
          {tabs ? (
            <div className="border-t border-line px-3 sm:px-6 lg:hidden">
              <Tabs label={at!.section.label} tabs={tabs} current={at!.tab.href} link={link} />
            </div>
          ) : null}
        </header>
        <div aria-busy={loading}>{children}</div>
      </div>

      <PhoneBar sections={current.sections} active={at?.section.id ?? null} link={link} onMore={() => setDrawer(true)} />

      <form ref={signOut} action="/auth/signout" method="post" className="hidden" />
      {searching ? <Palette commands={commands} records={isStaff} go={go} onClose={() => setSearching(false)} /> : null}
      {creating ? <QuickCreate key={creating} kind={creating} on={on} onClose={() => setCreating(null)} onSaved={setSaved} /> : null}
      <p role="status" className={saved ? "fixed bottom-24 left-1/2 z-50 -translate-x-1/2 rounded-xl bg-ink px-4 py-2.5 text-sm font-medium text-white shadow-xl lg:bottom-6" : "sr-only"}>{saved}</p>
    </div>
  );
}

const clientSettings = (tabs: NavTab[], path: string) => tabs.some((t) => t.href === path);

function Avatar({ name, firm = false }: { name: string; firm?: boolean }) {
  return (
    <span aria-hidden="true" className={`grid h-8 w-8 shrink-0 place-items-center rounded-lg text-2xs font-bold ${firm ? "bg-white text-ink" : "bg-steel text-white"}`}>
      {firm ? (
        <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none">
          <path d="M4 16.5l4.5-5 3.5 3.5L20 7M15 7h5v5" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      ) : initials(name)}
    </span>
  );
}

const ROW = "flex min-h-10 w-full items-center gap-3 rounded-xl px-2.5 text-left text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-steel-bright pointer-coarse:min-h-11";
const REST = "text-brand-100 hover:bg-white/[0.07] hover:text-white";

function Menu({ clients, client, space, isStaff, sections, active, settings, link, openClient, userEmail, pathname, spaceName, loading }: {
  clients: Client[]; client: Client | null; space: "firm" | "client"; isStaff: boolean;
  sections: NavSection[]; active: string | null; settings: NavTab[]; link: (t: NavTab) => string;
  openClient: (c: Client) => void; userEmail: string; pathname: string; spaceName: string; loading: boolean;
}) {
  const firm = space === "firm";
  const canSwitch = clients.length > 1 || (isStaff && clients.length > 0);
  return (
    <div className="flex h-full flex-col gap-1 px-3 pb-3 pt-3">
      {canSwitch ? (
        <Switcher {...{ clients, client, firm, isStaff, openClient, spaceName, loading }} />
      ) : (
        <Link href={firm ? "/portal/crm" : "/portal"} className="flex items-center gap-2.5 rounded-xl px-1.5 py-1.5">
          <Avatar name={spaceName} firm={firm} />
          <span className="min-w-0 truncate text-sm font-semibold text-white">{spaceName}</span>
        </Link>
      )}

      {isStaff && !firm ? (
        <Link href="/portal/crm" className={`mt-2 ${ROW} ${REST}`}>
          <Icon name="back" /> Back to GBTN
        </Link>
      ) : null}

      <div className="-mx-1 mt-2 min-h-0 flex-1 overflow-y-auto px-1">
        <nav aria-label={firm ? "GBTN" : "Portal"} className="flex flex-col gap-0.5">
          {sections.map((s) => (
            <Link key={s.id} href={link(s.tabs[0])} aria-current={s.id === active ? "page" : undefined} className={`${ROW} ${s.id === active ? "bg-white/[0.13] text-white" : REST}`}>
              <Icon name={s.icon} />
              {s.label}
            </Link>
          ))}
        </nav>
        {firm && clients.length > 0 ? (
          <div className="mt-6">
            <p className="px-2.5 pb-1 text-2xs font-semibold text-brand-300">Clients</p>
            <ul className="flex flex-col">
              {clients.slice(0, CLIENTS_IN_MENU).map((c) => (
                <li key={c.id}>
                  <Link href={`/portal?client=${c.id}`} className="flex min-h-8 items-center rounded-lg px-2.5 text-[13px] text-brand-100 transition-colors hover:bg-white/[0.07] hover:text-white focus-visible:outline-2 focus-visible:outline-steel-bright pointer-coarse:min-h-11">
                    <span className="truncate">{c.name}</span>
                  </Link>
                </li>
              ))}
            </ul>
            {clients.length > CLIENTS_IN_MENU ? <p className="px-2.5 pt-1 text-2xs text-brand-300">{clients.length - CLIENTS_IN_MENU} more in the picker above</p> : null}
          </div>
        ) : null}
      </div>

      <AccountMenu email={userEmail} settings={settings} link={link} pathname={pathname} />
    </div>
  );
}

const PANEL = "absolute z-50 overflow-hidden rounded-2xl border border-line bg-white p-1.5 text-ink shadow-2xl";
const PANEL_ROW = "flex min-h-9 w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-sm font-medium text-ink hover:bg-brand-50 focus-visible:bg-brand-50 focus-visible:outline-none pointer-coarse:min-h-11";

function Switcher({ clients, client, firm, isStaff, openClient, spaceName, loading }: {
  clients: Client[]; client: Client | null; firm: boolean; isStaff: boolean; openClient: (c: Client) => void; spaceName: string; loading: boolean;
}) {
  const { open, setOpen, box } = usePopover<HTMLDivElement>();
  const [text, setText] = useState("");
  const shown = clients.filter((c) => c.name.toLowerCase().includes(text.trim().toLowerCase()));
  return (
    <div ref={box} className="relative">
      <button type="button" aria-expanded={open} aria-label={`Switch from ${spaceName}`} onClick={() => { setText(""); setOpen(!open); }} className="flex w-full items-center gap-2.5 rounded-xl px-1.5 py-1.5 text-left hover:bg-white/[0.07] focus-visible:outline-2 focus-visible:outline-steel-bright">
        <Avatar name={spaceName} firm={firm && !loading} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-semibold text-white">{spaceName}</span>
          <span className="block text-2xs text-brand-300">{loading ? "Opening" : firm ? "Our own work" : isStaff ? "Client" : "Your company"}</span>
        </span>
        <Icon name="chevrons" className="h-4 w-4 text-brand-300" />
      </button>
      {open ? (
        <div className={`${PANEL} inset-x-0 top-full mt-1`}>
          {clients.length > 6 ? (
            <input autoFocus value={text} onChange={(e) => setText(e.target.value)} aria-label="Find a client" placeholder="Find a client" className="field field-sm mb-1.5 w-full" />
          ) : null}
          {isStaff && !text ? (
            <Link href="/portal/crm" onClick={() => setOpen(false)} className={PANEL_ROW}>
              <span className="min-w-0 flex-1 truncate">GBTN</span>
              {firm ? <Icon name="check" className="h-4 w-4 text-steel" /> : null}
            </Link>
          ) : null}
          <ul className="max-h-72 overflow-y-auto">
            {shown.map((c) => (
              <li key={c.id}>
                <button type="button" onClick={() => { setOpen(false); openClient(c); }} className={PANEL_ROW}>
                  <span className="min-w-0 flex-1 truncate">{c.name}</span>
                  {!firm && c.id === client?.id ? <Icon name="check" className="h-4 w-4 text-steel" /> : null}
                </button>
              </li>
            ))}
            {shown.length === 0 ? <li className="px-2.5 py-2 text-sm text-muted">No match.</li> : null}
          </ul>
        </div>
      ) : null}
    </div>
  );
}

function AccountMenu({ email, settings, link, pathname }: { email: string; settings: NavTab[]; link: (t: NavTab) => string; pathname: string }) {
  const { open, setOpen, box } = usePopover<HTMLDivElement>();
  const on = settings.some((t) => pathname.startsWith(t.href));
  return (
    <div ref={box} className="relative border-t border-white/10 pt-2">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className={`${ROW} ${on ? "bg-white/[0.13] text-white" : REST}`}>
        <Icon name="gear" />
        <span className="min-w-0 flex-1">
          <span className="block leading-tight">Settings</span>
          <span className="block truncate text-2xs font-normal text-brand-300">{email}</span>
        </span>
        <Icon name="chevrons" className="h-4 w-4 text-brand-300" />
      </button>
      {open ? (
        <div className={`${PANEL} inset-x-0 bottom-full mb-1`}>
          {settings.map((t) => (
            <Link key={t.href} href={link(t)} onClick={() => setOpen(false)} aria-current={pathname.startsWith(t.href) ? "page" : undefined} className={PANEL_ROW}>{t.label}</Link>
          ))}
          <form action="/auth/signout" method="post" className="mt-1.5 border-t border-line pt-1.5">
            <button type="submit" className={PANEL_ROW}>Sign out</button>
          </form>
        </div>
      ) : null}
    </div>
  );
}

function NewMenu({ onPick }: { onPick: (k: NewKind) => void }) {
  const { open, setOpen, box } = usePopover<HTMLDivElement>();
  return (
    <div ref={box} className="relative">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="btn btn-primary min-h-9 px-3">
        <Icon name="plus" className="h-4 w-4" />
        <span className="max-sm:sr-only">New</span>
      </button>
      {open ? (
        <div className={`${PANEL} right-0 top-full mt-1.5 w-44`}>
          {NEW.map((n) => (
            <button key={n.kind} type="button" onClick={() => { setOpen(false); onPick(n.kind); }} className={PANEL_ROW}>{n.label}</button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

/** The pages that sit together in one section. One swipeable row when they don't fit. */
function Tabs({ label, tabs, current, link }: { label: string; tabs: NavTab[]; current: string; link: (t: NavTab) => string }) {
  const row = useRef<HTMLElement>(null);
  useEffect(() => {
    const tab = row.current?.querySelector<HTMLElement>('[aria-current="page"]');
    if (row.current && tab) row.current.scrollLeft = tab.offsetLeft - (row.current.clientWidth - tab.offsetWidth) / 2;
  }, [current]);
  return (
    <nav ref={row} aria-label={label} className="relative flex min-w-0 gap-5 overflow-x-auto [scrollbar-width:none]">
      {tabs.map((t) => (
        <Link
          key={t.href}
          href={link(t)}
          aria-current={t.href === current ? "page" : undefined}
          className={`flex min-h-11 items-center whitespace-nowrap border-b-2  text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-steel ${
            t.href === current ? "border-b-ink text-ink" : "border-b-transparent text-muted hover:text-ink"
          }`}
        >
          {t.label}
        </Link>
      ))}
    </nav>
  );
}

function Drawer({ onClose, children }: { onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
    return () => d?.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label="Menu"
      onCancel={(e) => {
        // Escape closes an open picker inside first.
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        // A tap outside, or on any link inside, closes it.
        if (e.target === ref.current || (e.target as HTMLElement).closest("a")) onClose();
      }}
      className="m-0 h-dvh max-h-none w-72 max-w-[85vw] bg-stage p-0 backdrop:bg-stage/60 lg:hidden"
    >
      {children}
    </dialog>
  );
}

function PhoneBar({ sections, active, link, onMore }: { sections: NavSection[]; active: string | null; link: (t: NavTab) => string; onMore: () => void }) {
  const first = sections.slice(0, 4);
  if (!first.length) return null;
  const cell = "flex min-w-0 flex-1 flex-col items-center gap-1 pb-2 pt-2.5 text-2xs font-medium";
  return (
    <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-30 flex border-t border-line bg-white pb-[env(safe-area-inset-bottom)] lg:hidden">
      {first.map((s) => (
        <Link key={s.id} href={link(s.tabs[0])} aria-current={s.id === active ? "page" : undefined} className={`${cell} ${s.id === active ? "text-ink" : "text-caption"}`}>
          <span className={`grid h-7 w-12 place-items-center rounded-full ${s.id === active ? "bg-brand-100" : ""}`}><Icon name={s.icon} className="h-5 w-5" /></span>
          {s.label}
        </Link>
      ))}
      <button type="button" onClick={onMore} className={`${cell} text-caption`}>
        <span className="grid h-7 w-12 place-items-center"><Icon name="menu" className="h-5 w-5" /></span>
        More
      </button>
    </nav>
  );
}
