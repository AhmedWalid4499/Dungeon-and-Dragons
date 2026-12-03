import { PDFDocument, degrees, rgb, type PDFFont, type PDFImage, type PDFPage, type RGB } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import { bookFont } from './fonts';
import { parseText, type Book } from './books';

/**
 * Print-ready Storybook for print-on-demand services (Amazon KDP, Lulu, IngramSpark):
 * an interior PDF at a standard trim size, and a matching wraparound cover (back, spine,
 * front) whose spine width follows the page count.
 *
 * Layout follows the usual conventions for a novel: title page, copyright page and
 * contents; every chapter opens on a right-hand page; justified text with first-line
 * indents; running heads and page numbers; mirrored margins with a wider inside margin
 * as the book gets thicker (KDP minimums plus some breathing room); no single lines
 * stranded at the top or bottom of a page.
 */

export const TRIMS = {
  '5x8': { w: 5, h: 8, label: '5 × 8 in (12.7 × 20.3 cm)', size: 10.5 },
  '5.5x8.5': { w: 5.5, h: 8.5, label: '5.5 × 8.5 in (14 × 21.6 cm)', size: 10.75 },
  '6x9': { w: 6, h: 9, label: '6 × 9 in (15.2 × 22.9 cm)', size: 11 },
} as const;
export type Trim = keyof typeof TRIMS;
export type Paper = 'white' | 'cream';
export const isTrim = (t: unknown): t is Trim => typeof t === 'string' && t in TRIMS;

export interface PrintOptions { trim: Trim; paper: Paper; blurb?: string; people?: string[] }

const IN = 72; // points per inch
const BLEED = 0.125 * IN;
const MIN_PAGES = 24; // KDP's smallest paperback
const INK = rgb(0.08, 0.08, 0.09);
const SOFT = rgb(0.35, 0.35, 0.37);

/** Thickness of one page, by paper (KDP's published figures). */
const PAGE_THICKNESS: Record<Paper, number> = { white: 0.002252, cream: 0.0025 };
export const spineInches = (pages: number, paper: Paper) => pages * PAGE_THICKNESS[paper];

/** Inside (gutter) margin: KDP's minimum for the page count, plus room so words don't vanish into the fold. */
function insideMargin(pages: number) {
  const min = pages <= 150 ? 0.375 : pages <= 300 ? 0.5 : pages <= 500 ? 0.625 : pages <= 700 ? 0.75 : 0.875;
  return (min + 0.3) * IN;
}

// ---------- fonts ----------

interface Fonts { reg: PDFFont; it: PDFFont; bold: PDFFont; boldIt: PDFFont; caps: PDFFont; capsBold: PDFFont; chars: Set<number> }

async function loadFonts(doc: PDFDocument): Promise<Fonts> {
  doc.registerFontkit(fontkit);
  const g = (f: string) => doc.embedFont(bookFont('eb-garamond', `eb-garamond-latin-${f}`), { subset: true });
  const c = (f: string) => doc.embedFont(bookFont('cinzel', `cinzel-latin-${f}`), { subset: true });
  const [reg, it, bold, boldIt, caps, capsBold] = await Promise.all([g('400-normal'), g('400-italic'), g('700-normal'), g('700-italic'), c('400-normal'), c('700-normal')]);
  return { reg, it, bold, boldIt, caps, capsBold, chars: new Set(reg.getCharacterSet()) };
}

/** Keep only characters the book font can draw (accents are dropped from letters it lacks). */
function clean(text: string, chars: Set<number>) {
  let out = '';
  for (const ch of text.normalize('NFC')) {
    const cp = ch.codePointAt(0)!;
    if (chars.has(cp)) { out += ch; continue; }
    if (/\s/.test(ch)) { out += ' '; continue; }
    const bare = ch.normalize('NFD').replace(/\p{M}/gu, '');
    if (bare && [...bare].every((c) => chars.has(c.codePointAt(0)!))) out += bare;
    else if (/[‐-―]/.test(ch)) out += '-';
  }
  return out;
}

const NUMBERS = ['Zero', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
export function numberWord(n: number): string {
  if (n < 20) return NUMBERS[n];
  if (n < 100) return TENS[Math.floor(n / 10)] + (n % 10 ? `-${NUMBERS[n % 10]}` : '');
  return String(n);
}

// ---------- text measuring and line breaking ----------

type Seg = { s: string; font: PDFFont };
type Word = { segs: Seg[]; w: number };
type Line = { words: Word[]; justify: boolean; indent: number };

function fontFor(f: Fonts, run: { i?: boolean; b?: boolean }) {
  return run.b ? (run.i ? f.boldIt : f.bold) : run.i ? f.it : f.reg;
}

/** Split styled runs into words (a word can mix styles, e.g. "*door*,"). */
function toWords(runs: { text: string; i?: boolean; b?: boolean }[], f: Fonts, size: number): Word[] {
  const words: Word[] = [];
  let cur: Seg[] = [];
  const push = () => {
    if (cur.length) words.push({ segs: cur, w: cur.reduce((n, s) => n + s.font.widthOfTextAtSize(s.s, size), 0) });
    cur = [];
  };
  for (const run of runs) {
    const font = fontFor(f, run);
    const parts = clean(run.text, f.chars).split(/(\s+)/);
    for (const p of parts) {
      if (!p) continue;
      if (/^\s+$/.test(p)) push();
      else cur.push({ s: p, font });
    }
  }
  push();
  return words;
}

/** Greedy line breaking; a word wider than the line is split by letters. */
function breakLines(words: Word[], width: number, firstIndent: number, size: number, space: number): Line[] {
  const lines: Line[] = [];
  let line: Word[] = [];
  let used = 0;
  let indent = firstIndent;
  const flush = (justify: boolean) => { lines.push({ words: line, justify, indent }); line = []; used = 0; indent = 0; };
  for (const w of words) {
    const avail = width - indent;
    const need = line.length ? used + space + w.w : w.w;
    if (need <= avail || !line.length) {
      if (!line.length && w.w > avail) {
        // Very long word: break it by characters.
        let piece: Seg[] = [];
        let pw = 0;
        for (const seg of w.segs) {
          for (const ch of seg.s) {
            const cw = seg.font.widthOfTextAtSize(ch, size);
            if (pw + cw > avail && pw > 0) { line = [{ segs: piece, w: pw }]; flush(false); piece = []; pw = 0; }
            const last = piece.at(-1);
            if (last && last.font === seg.font) last.s += ch; else piece.push({ s: ch, font: seg.font });
            pw += cw;
          }
        }
        line = [{ segs: piece, w: pw }];
        used = pw;
        continue;
      }
      line.push(w);
      used = need;
    } else {
      flush(true);
      line.push(w);
      used = w.w;
    }
  }
  if (line.length) flush(false);
  return lines;
}

/** Wrap plain text in one font (headings, contents, cover). */
function wrap(text: string, font: PDFFont, size: number, width: number) {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let cur = '';
  for (const w of words) {
    const next = cur ? `${cur} ${w}` : w;
    if (!cur || font.widthOfTextAtSize(next, size) <= width) cur = next;
    else { lines.push(cur); cur = w; }
  }
  if (cur) lines.push(cur);
  return lines;
}

/** Draw letter-spaced text (for small capitals headings). Returns the width. */
function tracked(text: string, font: PDFFont, size: number, track: number) {
  return [...text].reduce((n, ch) => n + font.widthOfTextAtSize(ch, size) + track, 0) - track;
}
function drawTracked(page: PDFPage, text: string, x: number, y: number, font: PDFFont, size: number, track: number, color: RGB = INK) {
  for (const ch of text) {
    page.drawText(ch, { x, y, size, font, color });
    x += font.widthOfTextAtSize(ch, size) + track;
  }
}

// ---------- page model ----------

/** Something to draw, positioned from the text block's left edge and the page's bottom. */
type Op =
  | { k: 'text'; s: string; x: number; y: number; size: number; font: PDFFont; color?: RGB }
  | { k: 'track'; s: string; x: number; y: number; size: number; font: PDFFont; track: number; color?: RGB }
  | { k: 'line'; words: Word[]; x: number; y: number; size: number; width: number; justify: boolean; space: number }
  | { k: 'orn'; x: number; y: number; width: number; color?: RGB };

/** A small ornament: a thin rule with a diamond in the middle. */
function drawOrnament(page: PDFPage, cx: number, y: number, width: number, color: RGB = INK) {
  const half = width / 2;
  page.drawLine({ start: { x: cx - half, y }, end: { x: cx - 5, y }, thickness: 0.5, color });
  page.drawLine({ start: { x: cx + 5, y }, end: { x: cx + half, y }, thickness: 0.5, color });
  page.drawRectangle({ x: cx, y: y - 2.5, width: 3.5, height: 3.5, color, rotate: degrees(45) });
}

interface PageSpec { ops: Op[]; folio: boolean; head: boolean; chapter?: string }

interface Geometry { w: number; h: number; top: number; bottom: number; outside: number; inside: number; text: number; size: number; lead: number; perPage: number }

function geometry(trim: Trim, pages: number): Geometry {
  const t = TRIMS[trim];
  const w = t.w * IN;
  const h = t.h * IN;
  const top = 0.8 * IN;
  const bottom = 0.8 * IN;
  const outside = 0.6 * IN;
  const inside = insideMargin(pages);
  const size = t.size;
  const lead = Math.round(size * 1.4 * 10) / 10;
  return { w, h, top, bottom, outside, inside, text: w - inside - outside, size, lead, perPage: Math.floor((h - top - bottom) / lead) };
}

/** Baseline of line i (0 = first line of the text block). */
const baseline = (g: Geometry, i: number) => g.h - g.top - g.size - i * g.lead;

function layout(book: Book, f: Fonts, g: Geometry) {
  const space = f.reg.widthOfTextAtSize(' ', g.size);
  const pages: PageSpec[] = [];
  const centre = (s: string, font: PDFFont, size: number) => (g.text - font.widthOfTextAtSize(s, size)) / 2;

  // Title page.
  const title: Op[] = [];
  let y = g.h * 0.68;
  for (const l of wrap(clean(book.title, f.chars), f.capsBold, 24, g.text)) { title.push({ k: 'text', s: l, x: centre(l, f.capsBold, 24), y, size: 24, font: f.capsBold }); y -= 31; }
  if (book.subtitle) {
    y -= 6;
    for (const l of wrap(clean(book.subtitle, f.chars), f.it, 13, g.text)) { title.push({ k: 'text', s: l, x: centre(l, f.it, 13), y, size: 13, font: f.it }); y -= 18; }
  }
  y -= 22;
  title.push({ k: 'orn', x: g.text / 2, y: y + 4, width: 70 });
  y -= 34;
  for (const l of wrap(clean(book.author, f.chars), f.reg, 12, g.text * 0.85)) { title.push({ k: 'text', s: l, x: centre(l, f.reg, 12), y, size: 12, font: f.reg }); y -= 17; }
  const imprint = 'DESPERATE HOUSEWIVES D&D';
  title.push({ k: 'track', s: imprint, x: (g.text - tracked(imprint, f.caps, 7.5, 1.6)) / 2, y: g.bottom, size: 7.5, font: f.caps, track: 1.6, color: SOFT });
  pages.push({ ops: title.filter((o) => !('s' in o) || o.s.trim()), folio: false, head: false });

  // Copyright page.
  const now = new Date();
  const month = now.toLocaleString('en-GB', { month: 'long', year: 'numeric' });
  const legal = [
    clean(book.title, f.chars),
    '',
    `Copyright © ${now.getFullYear()} ${clean(book.author, f.chars)}. All rights reserved.`,
    '',
    'This is a work of fiction, born at the gaming table. Names, characters, places and events are the products of the players’ imaginations.',
    '',
    `First printing, ${month}.`,
    'Written with Desperate Housewives D&D.',
  ];
  const cr: Op[] = [];
  const crLines = legal.flatMap((p) => (p ? wrap(p, f.reg, 8.5, g.text) : ['']));
  crLines.forEach((l, i) => l && cr.push({ k: 'text', s: l, x: 0, y: g.bottom + (crLines.length - 1 - i) * 12, size: 8.5, font: f.reg, color: SOFT }));
  pages.push({ ops: cr, folio: false, head: false });

  // Contents (page numbers filled in once the chapters are laid out).
  const tocPages: PageSpec[] = [];
  const tocEntries: { page: PageSpec; y: number; chapter: number }[] = [];
  if (book.chapters.length > 1) {
    const numW = f.reg.widthOfTextAtSize('000', 10.5);
    let page: PageSpec = { ops: [], folio: false, head: false };
    tocPages.push(page);
    let line = Math.floor(g.perPage * 0.18);
    const heading = 'CONTENTS';
    page.ops.push({ k: 'track', s: heading, x: (g.text - tracked(heading, f.capsBold, 13, 2.5)) / 2, y: baseline(g, line), size: 13, font: f.capsBold, track: 2.5 });
    line += 3;
    book.chapters.forEach((ch, i) => {
      const label = `${i + 1}.`;
      const labelW = f.reg.widthOfTextAtSize('00.  ', 10.5);
      const lines = wrap(clean(ch.title || `Chapter ${numberWord(i + 1)}`, f.chars), f.reg, 10.5, g.text - labelW - numW - 18);
      if (line + lines.length > g.perPage) {
        page = { ops: [], folio: false, head: false };
        tocPages.push(page);
        line = 0;
      }
      page.ops.push({ k: 'text', s: label, x: 0, y: baseline(g, line), size: 10.5, font: f.reg });
      lines.forEach((l, j) => page.ops.push({ k: 'text', s: l, x: labelW, y: baseline(g, line + j), size: 10.5, font: f.reg }));
      tocEntries.push({ page, y: baseline(g, line + lines.length - 1), chapter: i });
      line += lines.length + 0.6;
    });
    pages.push(...tocPages);
  }

  // Chapters, each opening on a right-hand (odd) page.
  const chapterStart: number[] = [];
  book.chapters.forEach((ch, ci) => {
    if (pages.length % 2 === 1) pages.push({ ops: [], folio: false, head: false });
    chapterStart.push(pages.length + 1);
    const chTitle = clean(ch.title || `Chapter ${numberWord(ci + 1)}`, f.chars);
    let page: PageSpec = { ops: [], folio: true, head: false, chapter: chTitle };
    pages.push(page);
    const sink = Math.floor(g.perPage * 0.26);
    const label = `CHAPTER ${numberWord(ci + 1).toUpperCase()}`;
    page.ops.push({ k: 'track', s: label, x: (g.text - tracked(label, f.caps, 8.5, 2)) / 2, y: baseline(g, sink), size: 8.5, font: f.caps, track: 2, color: SOFT });
    let hy = baseline(g, sink) - 30;
    const hs = g.size * 1.6;
    for (const l of wrap(chTitle, f.capsBold, hs, g.text * 0.9)) {
      page.ops.push({ k: 'text', s: l, x: centre(l, f.capsBold, hs), y: hy, size: hs, font: f.capsBold });
      hy -= hs * 1.3;
    }
    page.ops.push({ k: 'orn', x: g.text / 2, y: hy + hs * 0.35, width: 50 });
    hy -= hs * 0.4;
    // Continue on the line grid below the heading.
    let line = Math.ceil((g.h - g.top - g.size - hy) / g.lead) + 2;
    const newPage = () => {
      page = { ops: [], folio: true, head: true, chapter: chTitle };
      pages.push(page);
      line = 0;
    };
    let firstPara = true;
    for (const block of parseText(ch.body)) {
      if (block.kind === 'break') {
        if (line > 0 && line + 2 <= g.perPage) {
          page.ops.push({ k: 'text', s: '*   *   *', x: centre('*   *   *', f.reg, g.size), y: baseline(g, line + 0.5), size: g.size, font: f.reg });
          line += 2;
        } else if (line > 0) newPage();
        firstPara = true;
        continue;
      }
      const words = toWords(block.runs, f, g.size);
      if (!words.length) continue;
      const lines = breakLines(words, g.text, firstPara ? 0 : g.size * 1.4, g.size, space);
      firstPara = false;
      let i = 0;
      while (i < lines.length) {
        const room = g.perPage - line;
        if (room <= 0) { newPage(); continue; }
        const left = lines.length - i;
        let take = Math.min(room, left);
        if (take < left) {
          if (take === 1 && i === 0) { newPage(); continue; } // orphan: don't leave one line at the bottom
          if (left - take === 1 && take >= 2) take -= 1; // widow: don't leave one line at the top
        }
        for (let j = 0; j < take; j++) {
          const l = lines[i + j];
          page.ops.push({ k: 'line', words: l.words, x: l.indent, y: baseline(g, line + j), size: g.size, width: g.text - l.indent, justify: l.justify, space });
        }
        line += take;
        i += take;
        if (i < lines.length) newPage();
      }
    }
  });

  // Pad to the printer's minimum and an even number of pages.
  while (pages.length < MIN_PAGES || pages.length % 2) pages.push({ ops: [], folio: false, head: false });

  for (const e of tocEntries) {
    const n = String(chapterStart[e.chapter]);
    e.page.ops.push({ k: 'text', s: n, x: g.text - f.reg.widthOfTextAtSize(n, 10.5), y: e.y, size: 10.5, font: f.reg });
  }
  return pages;
}

function render(doc: PDFDocument, pages: PageSpec[], book: Book, f: Fonts, g: Geometry) {
  const head = clean(book.title, f.chars).toUpperCase();
  pages.forEach((spec, idx) => {
    const n = idx + 1;
    const recto = n % 2 === 1;
    const left = recto ? g.inside : g.outside;
    const page = doc.addPage([g.w, g.h]);
    for (const op of spec.ops) {
      if (op.k === 'text') page.drawText(op.s, { x: left + op.x, y: op.y, size: op.size, font: op.font, color: op.color ?? INK });
      else if (op.k === 'track') drawTracked(page, op.s, left + op.x, op.y, op.font, op.size, op.track, op.color);
      else if (op.k === 'orn') drawOrnament(page, left + op.x, op.y, op.width, op.color);
      else {
        const natural = op.words.reduce((s, w) => s + w.w, 0);
        const gaps = op.words.length - 1;
        const gap = op.justify && gaps > 0 ? (op.width - natural) / gaps : op.space;
        let x = left + op.x;
        for (const w of op.words) {
          let wx = x;
          for (const s of w.segs) {
            page.drawText(s.s, { x: wx, y: op.y, size: op.size, font: s.font, color: INK });
            wx += s.font.widthOfTextAtSize(s.s, op.size);
          }
          x += w.w + gap;
        }
      }
    }
    if (spec.head) {
      // Running head: book title on the left page, chapter title on the right.
      let text = recto ? (spec.chapter ?? '').toUpperCase() : head;
      const size = 7.5;
      while (text.length > 4 && tracked(text, f.caps, size, 1.2) > g.text) text = `${text.slice(0, -2).trimEnd()}…`;
      const w = tracked(text, f.caps, size, 1.2);
      drawTracked(page, text, left + (g.text - w) / 2, g.h - g.top + g.lead * 0.9, f.caps, size, 1.2, SOFT);
    }
    if (spec.folio) {
      const s = String(n);
      page.drawText(s, { x: left + (g.text - f.reg.widthOfTextAtSize(s, 9.5)) / 2, y: g.bottom - g.lead * 1.6, size: 9.5, font: f.reg, color: SOFT });
    }
  });
}

/** The book's inside pages. */
export async function printInterior(book: Book, opts: PrintOptions): Promise<{ bytes: Uint8Array; pages: number }> {
  // The inside margin depends on the page count, so lay out until it settles.
  let guess = 0;
  for (let round = 0; round < 4; round++) {
    const doc = await PDFDocument.create();
    const f = await loadFonts(doc);
    const g = geometry(opts.trim, guess);
    const pages = layout(book, f, g);
    if (insideMargin(pages.length) !== g.inside && round < 3) { guess = pages.length; continue; }
    render(doc, pages, book, f, g);
    meta(doc, book, 'Interior');
    return { bytes: await doc.save(), pages: pages.length };
  }
  throw new Error('unreachable');
}

function meta(doc: PDFDocument, book: Book, part: string) {
  doc.setTitle(`${book.title} (${part})`);
  doc.setAuthor(book.author);
  doc.setCreator('Desperate Housewives D&D');
  doc.setProducer('Desperate Housewives D&D');
}

export interface CoverSize { widthIn: number; heightIn: number; spineIn: number; spineText: boolean }
export function coverSize(trim: Trim, paper: Paper, pages: number): CoverSize {
  const t = TRIMS[trim];
  const spineIn = spineInches(pages, paper);
  return { widthIn: 0.125 * 2 + t.w * 2 + spineIn, heightIn: t.h + 0.25, spineIn, spineText: pages >= 80 };
}

const COVER_BG = rgb(0.11, 0.1, 0.16);
const GOLD = rgb(0.91, 0.72, 0.36);
const CREAM = rgb(0.96, 0.93, 0.86);

/** The wraparound cover: back on the left, spine in the middle, front on the right. */
export async function printCover(book: Book, opts: PrintOptions, pages: number): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const f = await loadFonts(doc);
  const t = TRIMS[opts.trim];
  const size = coverSize(opts.trim, opts.paper, pages);
  const W = size.widthIn * IN;
  const H = size.heightIn * IN;
  const trimW = t.w * IN;
  const trimH = t.h * IN;
  const spine = size.spineIn * IN;
  const frontX = BLEED + trimW + spine; // left edge of the front cover (at the trim line)
  const safe = 0.375 * IN; // keep words well away from the trim and fold
  const page = doc.addPage([W, H]);
  page.setTrimBox(BLEED, BLEED, W - 2 * BLEED, trimH);
  page.setBleedBox(0, 0, W, H);
  page.drawRectangle({ x: 0, y: 0, width: W, height: H, color: COVER_BG });

  // Front picture, filling the front panel and its bleed.
  let img: PDFImage | null = null;
  if (book.cover) {
    try { img = book.cover.mime === 'image/png' ? await doc.embedPng(book.cover.bytes) : book.cover.mime === 'image/jpeg' ? await doc.embedJpg(book.cover.bytes) : null; } catch { img = null; }
  }
  const panelW = W - frontX;
  if (img) {
    const scale = Math.max(panelW / img.width, H / img.height);
    const iw = img.width * scale;
    const ih = img.height * scale;
    page.drawImage(img, { x: frontX + (panelW - iw) / 2, y: (H - ih) / 2, width: iw, height: ih });
    // Anything that spilled left of the fold gets covered by the spine and back below.
    page.drawRectangle({ x: 0, y: 0, width: frontX, height: H, color: COVER_BG });
  }

  // Front: title band near the top, names near the bottom.
  const textW = trimW - 2 * safe;
  const fx = frontX + safe;
  const centreF = (s: string, font: PDFFont, sz: number) => fx + (textW - font.widthOfTextAtSize(s, sz)) / 2;
  const titleLines = wrap(clean(book.title, f.chars).toUpperCase(), f.capsBold, 26, textW);
  const titleSize = titleLines.length > 3 ? 20 : 26;
  const tl = wrap(clean(book.title, f.chars).toUpperCase(), f.capsBold, titleSize, textW);
  const bandH = tl.length * titleSize * 1.25 + (book.subtitle ? 26 : 0) + 40;
  const bandTop = H - BLEED - safe * 1.2;
  if (img) page.drawRectangle({ x: frontX, y: bandTop - bandH, width: panelW, height: bandH + safe * 1.2 + BLEED, color: rgb(0, 0, 0), opacity: 0.55 });
  let y = bandTop - 20 - titleSize * 0.8;
  for (const l of tl) { page.drawText(l, { x: centreF(l, f.capsBold, titleSize), y, size: titleSize, font: f.capsBold, color: GOLD }); y -= titleSize * 1.25; }
  if (book.subtitle) {
    const s = clean(book.subtitle, f.chars);
    page.drawText(s, { x: centreF(s, f.it, 13), y: y + 2, size: 13, font: f.it, color: CREAM });
  }
  const authorLines = wrap(clean(book.author, f.chars), f.reg, 12, textW);
  const authorH = authorLines.length * 16 + 24;
  if (img) page.drawRectangle({ x: frontX, y: 0, width: panelW, height: BLEED + safe + authorH, color: rgb(0, 0, 0), opacity: 0.55 });
  authorLines.forEach((l, i) => page.drawText(l, { x: centreF(l, f.reg, 12), y: BLEED + safe + (authorLines.length - 1 - i) * 16 + 6, size: 12, font: f.reg, color: CREAM }));
  if (!img) {
    drawOrnament(page, frontX + trimW / 2, H / 2, trimW * 0.4, GOLD);
  }

  // Spine: title and names running top to bottom (only on books thick enough to print it).
  const spineX = BLEED + trimW;
  page.drawRectangle({ x: spineX, y: 0, width: spine, height: H, color: rgb(0.08, 0.07, 0.12) });
  if (size.spineText) {
    const room = spine - 0.125 * IN; // KDP: keep spine text 0.0625 in from each fold
    const sz = Math.min(12, room * 0.62);
    const spineTitle = clean(book.title, f.chars).toUpperCase();
    const names = clean(book.author.split(',')[0]?.trim() ?? '', f.chars);
    const maxLen = trimH - 2 * safe;
    let label = names ? `${spineTitle}   ·   ${names}` : spineTitle;
    while (label.length > 4 && f.capsBold.widthOfTextAtSize(label, sz) > maxLen) label = `${label.slice(0, -2).trimEnd()}…`;
    const lw = f.capsBold.widthOfTextAtSize(label, sz);
    // Rotated -90°: reads top to bottom, as on English-language books.
    page.drawText(label, { x: spineX + spine / 2 - sz * 0.35, y: BLEED + (trimH + lw) / 2, size: sz, font: f.capsBold, color: GOLD, rotate: degrees(-90) });
  }

  // Back: blurb and the people who made the story. The bottom right stays clear for the barcode.
  const bx = BLEED + safe;
  const bw = trimW - 2 * safe;
  let by = H - BLEED - safe - 14;
  const blurb = (opts.blurb ?? '').trim();
  if (blurb) {
    for (const para of blurb.split(/\n\s*\n|\n/)) {
      for (const l of wrap(clean(para, f.chars), f.reg, 11.5, bw)) { page.drawText(l, { x: bx, y: by, size: 11.5, font: f.reg, color: CREAM }); by -= 16; }
      by -= 8;
    }
  } else {
    const tl2 = wrap(clean(book.title, f.chars).toUpperCase(), f.capsBold, 16, bw);
    for (const l of tl2) { page.drawText(l, { x: bx, y: by, size: 16, font: f.capsBold, color: GOLD }); by -= 22; }
  }
  const people = (opts.people ?? []).filter(Boolean);
  if (people.length) {
    by -= 10;
    page.drawText('THE TABLE', { x: bx, y: by, size: 8, font: f.caps, color: GOLD });
    by -= 15;
    for (const l of wrap(clean(people.join(' · '), f.chars), f.it, 10.5, bw)) { page.drawText(l, { x: bx, y: by, size: 10.5, font: f.it, color: CREAM }); by -= 14; }
  }
  drawTracked(page, 'DESPERATE HOUSEWIVES D&D', bx, BLEED + safe, f.caps, 7, 1.4, rgb(0.6, 0.58, 0.55));
  meta(doc, book, 'Cover');
  return doc.save();
}
