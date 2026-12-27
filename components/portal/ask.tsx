"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

type Question = {
  title: string;
  body?: string;
  /** The button that goes ahead. Say what it does: "Delete document". */
  action: string;
  /** Red button, for anything that removes, withdraws or can't be undone. */
  danger?: boolean;
};
type TextQuestion = Question & { label: string; optional?: boolean; multiline?: boolean };
type Asked = { q: Question | TextQuestion; answer: (value: string | null) => void };
type Ask = {
  /** Resolves true only when the person presses the action button. */
  confirm: (q: Question) => Promise<boolean>;
  /** Resolves to the trimmed text, or null when the person backs out. */
  text: (q: TextQuestion) => Promise<string | null>;
};

const AskContext = createContext<Ask | null>(null);

/** In-app questions. Use this and never window.confirm or window.prompt. */
export function useAsk(): Ask {
  const ask = useContext(AskContext);
  if (!ask) throw new Error("useAsk needs AskProvider, which the portal layout renders.");
  return ask;
}

export function AskProvider({ children }: { children: ReactNode }) {
  const [asked, setAsked] = useState<Asked | null>(null);
  const open = useRef<Asked | null>(null);

  const put = useCallback(
    (q: Asked["q"]) =>
      new Promise<string | null>((resolve) => {
        // A second question replaces the first, which counts as backing out.
        open.current?.answer(null);
        const next: Asked = {
          q,
          answer: (value) => {
            if (open.current === next) {
              open.current = null;
              setAsked(null);
            }
            resolve(value);
          },
        };
        open.current = next;
        setAsked(next);
      }),
    []
  );
  const ask = useMemo<Ask>(
    () => ({ confirm: async (q) => (await put(q)) !== null, text: (q) => put(q) }),
    [put]
  );

  return (
    <AskContext.Provider value={ask}>
      {children}
      {asked ? <AskDialog key={asked.q.title} asked={asked} /> : null}
    </AskContext.Provider>
  );
}

function AskDialog({ asked: { q, answer } }: { asked: Asked }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [value, setValue] = useState("");
  const text = "label" in q ? q : null;

  // showModal() keeps focus inside, makes the page behind inert and sits above
  // the full screen signing wizard.
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    const before = document.activeElement as HTMLElement | null;
    // Keys pressed here must not reach the shortcuts of whatever is underneath.
    const keep = (e: KeyboardEvent) => e.stopPropagation();
    d.addEventListener("keydown", keep);
    if (!d.open) d.showModal();
    return () => {
      d.removeEventListener("keydown", keep);
      if (d.open) d.close();
      before?.focus();
    };
  }, []);

  const input = {
    value,
    "aria-label": text?.label,
    onChange: (e: { target: { value: string } }) => setValue(e.target.value),
    className: "field mt-1.5 w-full",
    autoFocus: true,
  };

  return (
    <dialog
      ref={ref}
      aria-label={q.title}
      onCancel={(e) => {
        e.preventDefault();
        answer(null);
      }}
      className="m-auto w-[calc(100%-2rem)] max-w-md rounded-2xl border border-line bg-white p-6 text-ink shadow-xl backdrop:bg-ink/40"
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          // Submits bubble through React to a form around the caller.
          e.stopPropagation();
          answer(value.trim());
        }}
      >
        <h2 className="text-lg font-bold text-ink">{q.title}</h2>
        {q.body ? <p className="mt-2 text-sm text-muted">{q.body}</p> : null}
        {text ? (
          <label className="mt-4 block text-sm font-medium text-ink">
            {text.label}
            {text.optional ? <span className="font-normal text-muted"> (optional)</span> : null}
            {text.multiline ? <textarea rows={3} {...input} /> : <input type="text" {...input} />}
          </label>
        ) : null}
        <div className="mt-6 flex flex-wrap justify-end gap-2">
          <button type="button" className="btn btn-secondary" autoFocus={!text} onClick={() => answer(null)}>
            Cancel
          </button>
          <button
            type="submit"
            className={`btn ${q.danger ? "btn-delete" : "btn-primary"}`}
            disabled={Boolean(text && !text.optional && !value.trim())}
          >
            {q.action}
          </button>
        </div>
      </form>
    </dialog>
  );
}
