import "server-only";
import { LineCapStyle, PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import { userCornersToField, type Box } from "@/lib/esign/geometry";
import { fontCharset, toWinAnsi } from "@/lib/esign/seal";
import type { FieldKind, SendFieldInput } from "@/lib/esign/types";
import { inlineRuns, type Block, type RenderedDoc, type SignatureParty } from "./model";

// Draws an agreement packet as a US Letter PDF in the GBTN letterhead and
// returns the exact signature and date boxes, so nobody places them by hand.
// Recipient keys: r1 = the client's signer, r2 = the GBTN countersigner.

const W = 612, H = 792, M = 60, CW = W - M * 2;
const TOP_NEXT = 74, BOTTOM = 62;
const SIZE = 9.75, LEAD = 14.2;
const PAGE_BOX: Box = { x: 0, y: 0, w: W, h: H };

const NAVY = rgb(17 / 255, 41 / 255, 74 / 255);
const CRIMSON = rgb(158 / 255, 35 / 255, 53 / 255);
const STONE = rgb(200 / 255, 193 / 255, 182 / 255);
const INK = rgb(27 / 255, 29 / 255, 36 / 255);
const MUTED = rgb(0.44, 0.44, 0.47);
const CREAM = rgb(246 / 255, 242 / 255, 234 / 255);
const WHITE = rgb(1, 1, 1);
type Color = ReturnType<typeof rgb>;
type Fonts = { regular: PDFFont; bold: PDFFont; italic: PDFFont };
type Word = { text: string; font: PDFFont; glue: boolean };

export type PacketPdf = { bytes: Uint8Array; fields: SendFieldInput[]; pageCount: number };

export async function buildPacketPdf(docs: RenderedDoc[], opts: { title: string; draft: boolean }): Promise<PacketPdf> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(opts.title);
  pdf.setAuthor("Growth by the Numbers");
  const fonts: Fonts = {
    regular: await pdf.embedFont(StandardFonts.Helvetica),
    bold: await pdf.embedFont(StandardFonts.HelveticaBold),
    italic: await pdf.embedFont(StandardFonts.HelveticaOblique),
  };
  const fields: SendFieldInput[] = [];
  const footers: { page: PDFPage; n: number; doc: number }[] = [];
  const perDoc: number[] = [];

  docs.forEach((doc, docIndex) => {
    let page!: PDFPage;
    let y = 0;
    let n = 0;

    const clean = (s: string, font: PDFFont) => toWinAnsi(s, fontCharset(font));
    const put = (s: string, x: number, base: number, size: number, font: PDFFont, color: Color) => {
      const t = clean(s, font);
      if (t) page.drawText(t, { x, y: base, size, font, color });
    };
    /** Letter-spaced capitals, the brand's label voice. */
    const spaced = (s: string, x: number, base: number, size: number, font: PDFFont, color: Color, gap: number) => {
      let cx = x;
      for (const ch of clean(s.toUpperCase(), font)) {
        if (ch !== " ") page.drawText(ch, { x: cx, y: base, size, font, color });
        cx += font.widthOfTextAtSize(ch, size) + gap;
      }
      return cx;
    };
    const rule = (yy: number, color: Color, thickness: number) =>
      page.drawLine({ start: { x: M, y: yy }, end: { x: W - M, y: yy }, thickness, color });

    const mark = (x: number, top: number, s: number) => {
      const r = 24;
      page.drawSvgPath(
        `M${r},0 L${100 - r},0 Q100,0 100,${r} L100,${100 - r} Q100,100 ${100 - r},100 L${r},100 Q0,100 0,${100 - r} L0,${r} Q0,0 ${r},0 Z`,
        { x, y: top, scale: s / 100, color: NAVY }
      );
      const seg = (a: number[], b: number[]) => page.drawLine({
        start: { x: x + (a[0] * s) / 100, y: top - (a[1] * s) / 100 },
        end: { x: x + (b[0] * s) / 100, y: top - (b[1] * s) / 100 },
        thickness: (7 * s) / 100, color: CREAM, lineCap: LineCapStyle.Round,
      });
      seg([24, 66], [42, 52]); seg([42, 52], [56, 60]); seg([56, 60], [78, 30]);
      seg([66, 28], [80, 26]); seg([80, 26], [78, 40]);
    };

    const addPage = () => {
      page = pdf.addPage([W, H]);
      n++;
      footers.push({ page, n, doc: docIndex });
      if (n === 1) {
        mark(M, H - 44, 34);
        spaced("Growth by the Numbers", M + 46, H - 59, 13, fonts.bold, NAVY, 1.9);
        spaced("Fractional CFO & Value Creation", M + 46, H - 73, 6.8, fonts.regular, MUTED, 2.1);
        rule(H - 92, CRIMSON, 1.1);
        y = H - 112;
      } else {
        mark(M, H - 34, 9);
        const end = spaced("Growth by the Numbers", M + 15, H - 41.5, 6.6, fonts.bold, NAVY, 1.4);
        spaced(doc.title, end + 12, H - 41.5, 6, fonts.regular, MUTED, 1.4);
        rule(H - 52, CRIMSON, 0.9);
        y = H - TOP_NEXT;
      }
      if (opts.draft) {
        const t = "DRAFT, NOT FOR SIGNATURE";
        put(t, W - M - fonts.bold.widthOfTextAtSize(t, 7), H - 28, 7, fonts.bold, CRIMSON);
      }
    };
    const need = (h: number) => { if (y - h < BOTTOM) addPage(); };

    // ── Wrapping with inline bold ──
    const wrap = (text: string, base: PDFFont, size: number, width: number): Word[][] => {
      const words: Word[] = [];
      let glueNext = false;
      for (const run of inlineRuns(text)) {
        const font = run.bold ? fonts.bold : base;
        const lead = /^\s/.test(run.text), trail = /\s$/.test(run.text);
        clean(run.text, font).split(/\s+/).filter(Boolean).forEach((t, i) => {
          words.push({ text: t, font, glue: i === 0 && glueNext && !lead });
        });
        glueNext = !trail;
      }
      const lines: Word[][] = [];
      let line: Word[] = [], lw = 0;
      const space = base.widthOfTextAtSize(" ", size);
      for (const word of words) {
        const pieces: Word[] = [];
        // A token wider than the line (a long URL) breaks by character.
        if (word.font.widthOfTextAtSize(word.text, size) > width) {
          let cur = "";
          for (const ch of word.text) {
            if (cur && word.font.widthOfTextAtSize(cur + ch, size) > width) { pieces.push({ ...word, text: cur }); cur = ch; }
            else cur += ch;
          }
          if (cur) pieces.push({ ...word, text: cur });
        } else pieces.push(word);
        for (const p of pieces) {
          const ww = p.font.widthOfTextAtSize(p.text, size);
          const sp = line.length && !p.glue ? space : 0;
          if (line.length && lw + sp + ww > width) { lines.push(line); line = [p]; lw = ww; }
          else { line.push(p); lw += sp + ww; }
        }
      }
      if (line.length) lines.push(line);
      return lines;
    };
    const drawLine = (line: Word[], x: number, base: number, size: number, baseFont: PDFFont, color: Color) => {
      const space = baseFont.widthOfTextAtSize(" ", size);
      let cx = x;
      line.forEach((w, i) => {
        if (i && !w.glue) cx += space;
        page.drawText(w.text, { x: cx, y: base, size, font: w.font, color });
        cx += w.font.widthOfTextAtSize(w.text, size);
      });
    };
    const para = (text: string, o: { x?: number; font?: PDFFont; color?: Color; size?: number; lead?: number; after?: number; tag?: { s: string; x: number; font: PDFFont; color: Color } }) => {
      const x = o.x ?? M, font = o.font ?? fonts.regular, size = o.size ?? SIZE, lead = o.lead ?? LEAD;
      const lines = wrap(text, font, size, W - M - x);
      lines.forEach((line, i) => {
        // No single stranded line at the top or bottom of a page.
        need(i === 0 ? lead * Math.min(2, lines.length) : i === lines.length - 2 ? lead * 2 : lead);
        if (i === 0 && o.tag) put(o.tag.s, o.tag.x, y - size, size, o.tag.font, o.tag.color);
        drawLine(line, x, y - size, size, font, o.color ?? INK);
        y -= lead;
      });
      y -= o.after ?? 5;
    };

    const heading = (text: string) => {
      need(74);
      y -= 9;
      spaced(text, M, y - 10, 9.6, fonts.bold, NAVY, 1.15);
      y -= 16;
      rule(y, STONE, 0.8);
      y -= 9;
    };

    const draw = (b: Block) => {
      switch (b.t) {
        case "page": addPage(); break;
        case "h": heading(b.text); break;
        case "sub":
          need(62); y -= 6;
          para(b.text.toUpperCase(), { font: fonts.bold, color: CRIMSON, size: 8.8, lead: 13, after: 4 });
          break;
        case "minor": need(44); y -= 2; para(b.text, { font: fonts.bold, color: NAVY, after: 1 }); break;
        case "lead": para(b.text, { font: fonts.italic }); break;
        case "quote": para(b.text, { x: M + 26 }); break;
        case "bullet": para(b.text, { x: M + 28, after: 2.5, tag: { s: "•", x: M + 16, font: fonts.regular, color: INK } }); break;
        case "num": para(b.text, { x: M + 28, after: 2.5, tag: { s: b.n, x: M + 13, font: fonts.regular, color: INK } }); break;
        case "letter": para(b.text, { x: M + 46, after: 2.5, tag: { s: b.n, x: M + 28, font: fonts.regular, color: INK } }); break;
        case "clause": para(b.text, { x: M + 30, tag: { s: b.n, x: M, font: fonts.bold, color: NAVY } }); break;
        default: para(b.text, {});
      }
    };

    // ── Signature block: always kept whole, with its heading ──
    const field = (key: string, kind: FieldKind, rect: { x: number; y: number; w: number; h: number }) => {
      const f = userCornersToField(pdf.getPageCount() - 1,
        [{ x: rect.x, y: rect.y }, { x: rect.x + rect.w, y: rect.y + rect.h }], PAGE_BOX, 0);
      fields.push({
        recipientKey: key, kind, page: f.page, x_ppm: f.x_ppm, y_ppm: f.y_ppm, w_ppm: f.w_ppm, h_ppm: f.h_ppm,
        required: true, origin: "staff", detectedLabel: null,
      });
    };
    const partyHeight = (p: SignatureParty) => 14 + 46 + 12 + 14 * 3 + (p.contact ? 16 : 0) + 18;
    const party = (key: string, p: SignatureParty) => {
      put(p.heading, M, y - 10, 9.8, fonts.bold, NAVY);
      y -= 14;
      const sig = { x: M, y: y - 44, w: 250, h: 42 };
      page.drawLine({ start: { x: M, y: sig.y }, end: { x: M + 300, y: sig.y }, thickness: 1, color: INK });
      field(key, "signature", sig);
      y -= 46;
      put("By (signature)", M, y - 8, 7.2, fonts.regular, MUTED);
      y -= 12;
      put(`Name: ${p.name}`, M, y - 10, SIZE, fonts.regular, INK); y -= 14;
      put(`Title: ${p.title}`, M, y - 10, SIZE, fonts.regular, INK); y -= 14;
      put("Date:", M, y - 10, SIZE, fonts.regular, INK);
      const date = { x: M + 30, y: y - 13, w: 120, h: 13 };
      page.drawLine({ start: { x: date.x, y: date.y }, end: { x: date.x + date.w, y: date.y }, thickness: 0.6, color: MUTED });
      field(key, "date_signed", date);
      y -= 14;
      if (p.contact) { y -= 4; put(p.contact, M, y - 9, 8.4, fonts.regular, MUTED); y -= 12; }
      y -= 18;
    };

    // ── Draw it ──
    addPage();
    page.drawRectangle({ x: M, y: y - 21, width: CW, height: 21, color: NAVY });
    spaced(doc.title, M + 8, y - 15.2, 11.5, fonts.bold, WHITE, 1.6);
    y -= 29;
    para(doc.subtitle, { font: fonts.italic, color: MUTED, after: 9 });
    doc.body.forEach(draw);

    const s = doc.signature;
    need(74 + LEAD * 2 + partyHeight(s.advisor) + partyHeight(s.client) - 18);
    heading("Signatures");
    para(s.line, { after: 10 });
    party("r2", s.advisor);
    party("r1", s.client);
    doc.after.forEach(draw);
    perDoc[docIndex] = n;
  });

  for (const f of footers) {
    const t = `${docs[f.doc].title}  •  Confidential  •  Page ${f.n} of ${perDoc[f.doc]}`;
    const s = toWinAnsi(t, fontCharset(fonts.regular));
    f.page.drawText(s, { x: (W - fonts.regular.widthOfTextAtSize(s, 7)) / 2, y: 34, size: 7, font: fonts.regular, color: MUTED });
  }

  const bytes = await pdf.save({ useObjectStreams: false });
  return { bytes, fields, pageCount: pdf.getPageCount() };
}

