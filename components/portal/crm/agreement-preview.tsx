"use client";

import { Fragment, type ReactNode } from "react";
import { inlineRuns, type Block, type RenderedDoc } from "@/lib/crm/agreements/model";

// On-screen twin of lib/crm/agreements/pdf.ts, drawn from the same blocks.
// Unfilled blanks and leftover brackets are highlighted.

function marked(text: string): ReactNode[] {
  return text.split(/(\{\{[^}]*\}\}|\$?\[[^\]\n]{0,80}\])/).filter(Boolean).map((s, i) =>
    /^(\{\{|\$?\[)/.test(s) ? (
      <mark key={i} className="rounded bg-watch-tint px-1 text-ink">
        {s.startsWith("{{") ? s.replace(/[{}]/g, "").trim().replace(/_/g, " ") : s}
      </mark>
    ) : (
      <Fragment key={i}>{s}</Fragment>
    )
  );
}

function Rich({ text }: { text: string }) {
  return (
    <>
      {inlineRuns(text).map((r, i) => (r.bold ? <strong key={i}>{marked(r.text)}</strong> : <Fragment key={i}>{marked(r.text)}</Fragment>))}
    </>
  );
}

function BlockView({ b }: { b: Block }) {
  switch (b.t) {
    case "page":
      return <hr className="my-6 border-dashed border-line" />;
    case "h":
      return (
        <h3 className="mb-2 mt-5 border-b border-line pb-1 text-[12px] font-bold uppercase tracking-[0.1em] text-ink">
          <Rich text={b.text} />
        </h3>
      );
    case "sub":
      return <h4 className="mb-1 mt-4 text-[11px] font-bold uppercase text-crimson"><Rich text={b.text} /></h4>;
    case "minor":
      return <h5 className="mb-1 mt-3 font-bold text-ink"><Rich text={b.text} /></h5>;
    case "lead":
      return <p className="mb-2 italic"><Rich text={b.text} /></p>;
    case "quote":
      return <p className="mb-2 pl-6"><Rich text={b.text} /></p>;
    case "bullet":
      return <p className="relative mb-1 pl-7 before:absolute before:left-3 before:content-['•']"><Rich text={b.text} /></p>;
    case "num":
    case "letter":
    case "clause":
      return (
        <p className={`mb-1.5 flex gap-2 ${b.t === "letter" ? "pl-7" : b.t === "num" ? "pl-3" : ""}`}>
          <span className={b.t === "clause" ? "w-9 shrink-0 font-bold text-ink" : "shrink-0"}>{b.n}</span>
          <span className="min-w-0"><Rich text={b.text} /></span>
        </p>
      );
    default:
      return <p className="mb-2"><Rich text={b.text} /></p>;
  }
}

export function AgreementPreview({ doc }: { doc: RenderedDoc }) {
  const { signature: s } = doc;
  return (
    <article
      className="break-words bg-white p-5 text-[12.5px] leading-relaxed text-paper-ink sm:p-8"
      style={{ fontFamily: "Helvetica, Arial, sans-serif" }}
    >
      <p className="border-b border-crimson pb-3 text-[13px] font-bold uppercase tracking-[0.14em] text-ink">Growth by the Numbers</p>
      <h2 className="mt-4 bg-ink px-3 py-1.5 text-[14px] font-bold uppercase tracking-[0.12em] text-white">{doc.title}</h2>
      <p className="mb-4 mt-2 italic text-muted"><Rich text={doc.subtitle} /></p>
      {doc.body.map((b, i) => <BlockView key={i} b={b} />)}
      <BlockView b={{ t: "h", text: "Signatures" }} />
      <p className="mb-4"><Rich text={s.line} /></p>
      {([["Signs last", s.advisor], ["Signs first", s.client]] as const).map(([order, p]) => (
        <div key={order} className="mb-6">
          <p className="font-bold text-ink"><Rich text={p.heading} /></p>
          <div className="mt-2 flex h-11 max-w-xs items-end border-b border-paper-ink pb-1 text-[11px] text-muted">{order}</div>
          <p className="mt-1">Name: <Rich text={p.name} /></p>
          <p>Title: <Rich text={p.title} /></p>
          <p>Date:</p>
          {p.contact ? <p className="mt-1 text-[11px] text-muted"><Rich text={p.contact} /></p> : null}
        </div>
      ))}
      {doc.after.map((b, i) => <BlockView key={i} b={b} />)}
    </article>
  );
}
