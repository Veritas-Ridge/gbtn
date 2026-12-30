"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { searchRecords, type FoundRecord } from "@/lib/crm/search-actions";
import { Icon } from "./icons";

export type Command = {
  id: string;
  group: string;
  label: string;
  detail?: string | null;
  words?: string;
  icon: Parameters<typeof Icon>[0]["name"];
  run: () => void;
};

const RECORD_HREF = { contact: "contacts", company: "companies", deal: "deals" } as const;
const RECORD_ICON = { contact: "contact", company: "company", deal: "deals" } as const;

/** Every typed word has to appear somewhere in the name, its group or its other words. */
function matches(c: Command, text: string) {
  const hay = `${c.label} ${c.detail ?? ""} ${c.words ?? ""} ${c.group}`.toLowerCase();
  return text.toLowerCase().split(/\s+/).filter(Boolean).every((w) => hay.includes(w));
}
/** Names that start with what was typed come first. */
const rank = (c: Command, text: string) => (c.label.toLowerCase().startsWith(text.toLowerCase().trim()) ? 0 : 1);

/** Search: go to any page, client or CRM record, or start something new. Opens with Ctrl K or Command K. */
export function Palette({ commands, records, go, onClose }: { commands: Command[]; /** Staff only. */ records: boolean; go: (href: string) => void; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const [text, setText] = useState("");
  const [at, setAt] = useState(0);
  const [found, setFound] = useState<{ for: string; rows: FoundRecord[]; error: string | null }>({ for: "", rows: [], error: null });

  useEffect(() => {
    const d = dialog.current;
    if (d && !d.open) d.showModal();
    return () => d?.close();
  }, []);

  const typed = text.trim();
  useEffect(() => {
    if (!records || typed.length < 2) return;
    let live = true;
    const t = setTimeout(async () => {
      const res = await searchRecords(typed).catch(() => ({ ok: false as const, error: "Search didn't work. Try again." }));
      if (live) setFound(res.ok ? { for: typed, rows: res.data ?? [], error: null } : { for: typed, rows: [], error: res.error });
    }, 180);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [typed, records]);

  const looking = records && typed.length >= 2 && found.for !== typed;
  const shown = useMemo(() => {
    const pages = typed ? commands.filter((c) => matches(c, typed)).sort((a, b) => rank(a, typed) - rank(b, typed)).slice(0, 12) : commands;
    const rows: Command[] =
      typed.length >= 2
        ? found.rows.map((r) => ({
            id: `${r.kind}:${r.id}`,
            group: "In the CRM",
            label: r.name,
            detail: r.detail,
            icon: RECORD_ICON[r.kind],
            run: () => go(`/portal/crm/${RECORD_HREF[r.kind]}/${r.id}`),
          }))
        : [];
    // Keep each group together, in the order it first shows up.
    const all = [...pages, ...rows];
    const groups = [...new Set(all.map((c) => c.group))];
    return groups.flatMap((g) => all.filter((c) => c.group === g));
  }, [commands, found, typed, go]);

  const active = Math.min(at, Math.max(0, shown.length - 1));
  useEffect(() => {
    list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
  }, [active, shown]);

  const pick = (c: Command | undefined) => {
    if (!c) return;
    onClose();
    c.run();
  };

  return (
    <dialog
      ref={dialog}
      aria-label="Search"
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === dialog.current) onClose();
      }}
      className="mx-auto mb-auto mt-4 w-[calc(100%-1.5rem)] max-w-xl overflow-hidden rounded-2xl border border-line bg-white p-0 text-ink shadow-2xl backdrop:bg-stage/50 sm:mt-[12vh]"
    >
      <div className="flex items-center gap-3 border-b border-line px-4">
        <Icon name="search" className="h-5 w-5 text-caption" />
        <input
          autoFocus
          role="combobox"
          aria-expanded="true"
          aria-controls="palette-list"
          aria-activedescendant={shown[active] ? `cmd-${active}` : undefined}
          aria-label={records ? "Search pages, clients and records" : "Search pages"}
          placeholder={records ? "Search people, companies, deals and pages" : "Where do you want to go?"}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setAt(0);
          }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              if (shown.length) setAt((active + (e.key === "ArrowDown" ? 1 : shown.length - 1)) % shown.length);
            } else if (e.key === "Enter") {
              e.preventDefault();
              pick(shown[active]);
            }
          }}
          className="h-14 min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-caption"
        />
        <button type="button" onClick={onClose} className="btn btn-sm btn-quiet">Close</button>
      </div>
      <ul ref={list} id="palette-list" role="listbox" aria-label="Results" className="max-h-[min(26rem,60vh)] overflow-y-auto p-2">
        {shown.map((c, i) => (
          <li key={c.id} role="presentation">
            {i === 0 || shown[i - 1].group !== c.group ? <p className="px-3 pb-1 pt-3 text-2xs font-semibold text-caption">{c.group}</p> : null}
            <div
              id={`cmd-${i}`}
              role="option"
              aria-selected={i === active}
              onClick={() => pick(c)}
              onPointerMove={() => i !== active && setAt(i)}
              className={`flex min-h-10 cursor-pointer items-center gap-3 rounded-xl px-3 py-2 text-sm ${i === active ? "bg-brand-50" : ""}`}
            >
              <Icon name={c.icon} className="h-[18px] w-[18px] text-caption" />
              <span className="min-w-0 truncate font-medium">{c.label}</span>
              {c.detail ? <span className="ml-auto min-w-0 truncate text-xs text-caption">{c.detail}</span> : null}
            </div>
          </li>
        ))}
      </ul>
      <p role="status" className={shown.length && !found.error ? "sr-only" : "px-5 pb-5 text-sm text-muted"}>
        {looking ? "Searching" : found.error && typed.length >= 2 ? found.error : shown.length ? `${shown.length} results` : `Nothing matches "${typed}".`}
      </p>
    </dialog>
  );
}
