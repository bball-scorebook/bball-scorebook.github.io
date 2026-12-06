import type { jsPDF as JsPDF } from 'jspdf';
import { ROMAN, commentLine, playSet, setsWon, sides, type Match, type SetState, type Side, type SubColor } from '../volleyball/match.ts';

// The volleyball scoresheet as a PDF, drawn (not photographed) so it prints sharp:
// US letter landscape, two sets per page, each set's comments under it, the key at the
// bottom of the last page, our team on the right (Ben, 2026-12-04). Jersey numbers only.

export interface VbSheetMeta { date: string; site?: string; start?: string; end?: string; scorer?: string }

const BLUE: [number, number, number] = [29, 63, 155];
const SHADE: [number, number, number] = [219, 227, 244];
const RULE: [number, number, number] = [169, 187, 226];
const INK: [number, number, number] = [17, 17, 17];
const SUB_RGB: Record<Exclude<SubColor, ''>, [number, number, number]> = { red: [212, 22, 46], blue: [21, 89, 230], green: [19, 136, 62] };
const rgb = (c: SubColor) => (c ? SUB_RGB[c] : INK);

const W = 792, H = 612, M = 22;
const BOX_W = (W - 2 * M - 14) / 2;
const PTS_W = 48, RN_W = 15, PL_W = 40, COLS = 20;
const CELL = (BOX_W - PTS_W - RN_W - PL_W) / COLS;
const LINE_H = 12.5, ROW_H = LINE_H * 2, HEAD_H = 24, CH_H = 10, SUBS_H = 14;
export const BOX_H = HEAD_H + CH_H + 6 * ROW_H + SUBS_H;

// The app's fonts when they load (Archivo Narrow for the sheet, Archivo Black for SET numbers and positions), else Helvetica.
let F = { reg: ['helvetica', 'normal'], bold: ['helvetica', 'bold'], heavy: ['helvetica', 'bold'] } as Record<'reg' | 'bold' | 'heavy', [string, string]>;
const setF = (doc: JsPDF, k: 'reg' | 'bold' | 'heavy') => doc.setFont(F[k][0], F[k][1]);

function txt(doc: JsPDF, s: string, x: number, y: number, size: number, opts: { bold?: boolean; heavy?: boolean; color?: [number, number, number]; align?: 'left' | 'center' | 'right' } = {}) {
  setF(doc, opts.heavy ? 'heavy' : opts.bold === false ? 'reg' : 'bold');
  doc.setFontSize(size);
  doc.setTextColor(...(opts.color ?? INK));
  doc.text(s, x, y, { align: opts.align ?? 'center', baseline: 'middle' });
}

const dateText = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });

function box(doc: JsPDF, m: Match, i: number, d: SetState, t: Side, x0: number, y0: number, mirror: boolean) {
  const s = m.sets[i];
  const gx = mirror ? x0 + PTS_W : x0; // grid part
  const px = mirror ? x0 : x0 + BOX_W - PTS_W; // points column
  const gw = BOX_W - PTS_W;
  doc.setLineWidth(0.4);
  // header band
  doc.setDrawColor(...BLUE);
  const cells: [string, string, number, boolean][] = [];
  const tos = Math.max(m.rules.tos, d.timeouts[t].length);
  const [L, R] = sides(m);
  for (let k = 0; k < tos; k++) {
    const x = d.timeouts[t][k];
    cells.push([`TIME OUT ${k + 1}`, x ? `${x.score[t]}-${x.score[t === L ? R : L]}` : '', 46, k >= m.rules.tos]);
  }
  cells.push(['W / L', s.done ? (d.winner === t ? 'W' : 'L') : '', 26, false]);
  cells.push(['FIRST SERVE', s.first === t ? '✓' : '', 34, false]);
  let cx = gx;
  doc.setFillColor(...SHADE); doc.rect(cx, y0, 44, HEAD_H, 'F');
  txt(doc, 'SET', cx + 13, y0 + HEAD_H / 2, 7, { color: BLUE });
  txt(doc, String(i + 1), cx + 30, y0 + HEAD_H / 2, 15, { color: BLUE, heavy: true });
  cx += 44; doc.line(cx, y0, cx, y0 + HEAD_H);
  for (const [label, val, w, over] of cells) {
    if (over) { doc.setFillColor(255, 214, 220); doc.rect(cx, y0, w, HEAD_H, 'F'); }
    txt(doc, label, cx + w / 2, y0 + 5, 4.8, { color: BLUE });
    if (val === '✓') { doc.setDrawColor(...INK); doc.setLineWidth(1); doc.lines([[3, 3], [6, -7]], cx + w / 2 - 4.5, y0 + 15); doc.setLineWidth(0.4); doc.setDrawColor(...BLUE); }
    else if (val) txt(doc, val, cx + w / 2, y0 + 15, 9.5);
    cx += w; doc.line(cx, y0, cx, y0 + HEAD_H);
  }
  txt(doc, 'REF. INITIALS', (cx + gx + gw) / 2, y0 + 5, 4.8, { color: BLUE });
  // column header
  const yh = y0 + HEAD_H;
  doc.setFillColor(...BLUE); doc.rect(gx, yh, gw, CH_H, 'F');
  txt(doc, 'SRV', gx + RN_W / 2, yh + CH_H / 2, 4.8, { color: [255, 255, 255] });
  txt(doc, "PLAYER'S #", gx + RN_W + PL_W / 2, yh + CH_H / 2, 4.8, { color: [255, 255, 255] });
  txt(doc, `${m.names[t]} · ${t === 'home' ? 'Home' : 'Visitor'}`, gx + RN_W + PL_W + (gw - RN_W - PL_W) / 2, yh + CH_H / 2, 6.5, { color: [255, 255, 255] });
  txt(doc, 'PLAY-BY-PLAY', gx + gw - 3, yh + CH_H / 2, 4.8, { color: [255, 255, 255], align: 'right' });
  // rows
  const yr = yh + CH_H;
  for (let p = 0; p < 6; p++) {
    const y = yr + p * ROW_H;
    doc.setFillColor(...SHADE); doc.rect(gx, y, RN_W, ROW_H, 'F');
    if (p % 2) doc.rect(gx + RN_W + PL_W, y, COLS * CELL, ROW_H, 'F');
    txt(doc, ROMAN[p], gx + RN_W / 2, y + ROW_H / 2, 7, { color: BLUE, heavy: true });
    // player numbers, in order, own colour, three across
    const col = d.players[t][p];
    const size = col.length < 2 ? 10 : col.length < 7 ? 8 : 6.5;
    const lh = size + 1.5, rowsN = Math.ceil(col.length / 3);
    col.forEach((e, k) => {
      const r = Math.floor(k / 3), c = k % 3;
      txt(doc, e.num, gx + RN_W + 4 + c * 12, y + ROW_H / 2 + (r - (rowsN - 1) / 2) * lh, size, { color: rgb(e.col), align: 'left' });
    });
    // grid
    doc.setDrawColor(...RULE); doc.setLineWidth(0.3);
    const gx2 = gx + RN_W + PL_W;
    const marks = d.rows[t][p];
    const lines = Math.max(2, Math.ceil((marks.length + 1) / COLS));
    const ch = ROW_H / lines;
    for (let c = 1; c < COLS; c++) doc.line(gx2 + c * CELL, y, gx2 + c * CELL, y + ROW_H);
    for (let l = 1; l < lines; l++) doc.line(gx2, y + l * ch, gx2 + COLS * CELL, y + l * ch);
    marks.forEach((mk, k) => {
      const mx = gx2 + (k % COLS) * CELL + CELL / 2, my = y + Math.floor(k / COLS) * ch + ch / 2;
      const color = 'col' in mk ? rgb(mk.col) : INK;
      const fs = lines > 2 ? 6.2 : 8.5; // the app's 16px marks in a 24px cell
      if (mk.k === 'pt') {
        const label = `${mk.pen ? 'P' : ''}${mk.n}`;
        if (mk.so) { doc.setDrawColor(...color); doc.setLineWidth(0.6); doc.circle(mx, my, Math.min(CELL, ch) / 2 - 0.6, 'S'); }
        const size = mk.so ? fs * 0.86 : fs;
        if (mk.ace) {
          // the A sits right against the number, as on screen
          const as = size * 0.62;
          setF(doc, 'bold'); doc.setFontSize(size); const nw = doc.getTextWidth(label);
          doc.setFontSize(as); const aw = doc.getTextWidth('A');
          const x1 = mx - (nw + aw + 0.3) / 2;
          txt(doc, label, x1, my + 0.3, size, { color, align: 'left' });
          txt(doc, 'A', x1 + nw + 0.3, my - size * 0.2, as, { color, align: 'left' });
        } else txt(doc, label, mx, my + 0.3, size, { color });
      } else if (mk.k === 'loss') {
        doc.setDrawColor(...color); doc.setFillColor(...color); doc.setLineWidth(0.7);
        if (mk.pen) txt(doc, 'P-', mx, my, fs, { color });
        else if (mk.serr) serrGlyph(doc, mx - CELL / 2, my - ch / 2, CELL, ch, color);
        else lossGlyph(doc, mx - CELL / 2, my - ch / 2, CELL, ch, color);
      } else {
        txt(doc, mk.k, mx, my, fs - 1, { color });
      }
      doc.setLineWidth(0.3);
    });
    doc.setDrawColor(...BLUE); doc.setLineWidth(0.4);
    doc.line(gx, y + ROW_H, gx + gw, y + ROW_H);
    doc.line(gx + RN_W, y, gx + RN_W, y + ROW_H);
    doc.line(gx + RN_W + PL_W, y, gx + RN_W + PL_W, y + ROW_H);
  }
  // subs
  const ys = yr + 6 * ROW_H;
  const n = Math.max(m.rules.subs, d.subs[t]);
  txt(doc, 'SUBS:', gx + 3, ys + SUBS_H / 2, 6.5, { color: BLUE, align: 'left' });
  const sw = (gw - 26) / n;
  for (let k = 0; k < n; k++) {
    const sx = gx + 24 + k * sw + sw / 2;
    txt(doc, String(k + 1), sx, ys + SUBS_H / 2, 6.5, { color: k >= m.rules.subs ? [200, 0, 0] : BLUE, bold: false });
    if (k < d.subs[t]) { doc.setDrawColor(...INK); doc.setLineWidth(0.7); doc.line(sx - 2.5, ys + SUBS_H / 2 + 3, sx + 2.5, ys + SUBS_H / 2 - 3); }
  }
  // points column
  doc.setDrawColor(...BLUE); doc.setLineWidth(0.4);
  doc.setFillColor(...SHADE); doc.rect(px, y0, PTS_W, HEAD_H, 'F');
  ['RALLY SCORING:', 'CIRCLE THE', 'SIDEOUT POINTS'].forEach((l, k) => txt(doc, l, px + PTS_W / 2, y0 + 6 + k * 5.5, 4.2, { color: BLUE }));
  doc.setFillColor(...BLUE); doc.rect(px, yh, PTS_W, CH_H, 'F');
  txt(doc, 'POINTS', px + PTS_W / 2, yh + CH_H / 2, 5, { color: [255, 255, 255] });
  const pw = PTS_W / 3, ph = (6 * ROW_H) / 12;
  for (let r = 0; r < 12; r++) for (let c = 0; c < 3; c++) {
    const nn = r + 1 + c * 12, x = px + c * pw, y = yr + r * ph, sc = d.points[t][nn - 1];
    if ([15, 25, 30].includes(nn)) { doc.setFillColor(...SHADE); doc.rect(x, y, pw, ph, 'F'); }
    doc.setDrawColor(...RULE); doc.setLineWidth(0.3); doc.rect(x, y, pw, ph, 'S');
    txt(doc, String(nn), x + pw / 2, y + ph / 2, 6, { color: sc ? INK : BLUE, bold: !!sc });
    if (sc) {
      doc.setDrawColor(...INK); doc.setLineWidth(0.6);
      if (sc.so) doc.circle(x + pw / 2, y + ph / 2, ph / 2 - 0.8, 'S');
      else doc.line(x + 3.5, y + ph - 2.5, x + pw - 3.5, y + 2.5);
    }
  }
  doc.setFillColor(...BLUE); doc.rect(px, ys, PTS_W, SUBS_H, 'F');
  txt(doc, 'FINAL', px + 3, ys + 4.2, 4.5, { color: [255, 255, 255], align: 'left' });
  txt(doc, 'SCORE', px + 3, ys + 9.6, 4.5, { color: [255, 255, 255], align: 'left' });
  if (s.done) txt(doc, String(d.score[t]), px + PTS_W - 3, ys + SUBS_H / 2, 10, { color: [255, 255, 255], align: 'right' });
  // outlines
  doc.setDrawColor(...BLUE); doc.setLineWidth(1.1);
  doc.rect(x0, y0, BOX_W, BOX_H, 'S');
  doc.line(px + (mirror ? PTS_W : 0), y0, px + (mirror ? PTS_W : 0), y0 + BOX_H);
  doc.setLineWidth(0.8);
  doc.line(gx, yh, gx + gw, yh); doc.line(gx, ys, gx + gw, ys);
}

/** The loss-of-rally and unsuccessful-serve glyphs, drawn to fill a cell (x0, y0, w, h) like the live sheet's 23×24 box. */
function lossGlyph(doc: JsPDF, x0: number, y0: number, w: number, h: number, color: [number, number, number]) {
  const sx = w / 23, my = y0 + h / 2;
  doc.setDrawColor(...color); doc.setFillColor(...color); doc.setLineWidth(0.7);
  doc.line(x0 + 3.5 * sx, my, x0 + 17.5 * sx, my);
  doc.rect(x0 + 17 * sx, y0, 6 * sx, h, 'F');
}
function serrGlyph(doc: JsPDF, x0: number, y0: number, w: number, h: number, color: [number, number, number]) {
  const sx = w / 23, sy = h / 24, my = y0 + h / 2;
  doc.setDrawColor(...color); doc.setLineWidth(0.7); // same weight as the loss line (Ben)
  doc.line(x0 + 2.5 * sx, my, x0 + 15.75 * sx, my);
  doc.line(x0 + 11 * sx, y0 + 2.5 * sy, x0 + 20.5 * sx, y0 + 21.5 * sy);
  doc.line(x0 + 20.5 * sx, y0 + 2.5 * sy, x0 + 11 * sx, y0 + 21.5 * sy);
}

function keyLine(doc: JsPDF, y: number, withScores: boolean) {
  let x = M;
  const item = (glyph: (cx: number, cy: number) => void, label: string, bw = 13) => {
    doc.setDrawColor(...RULE); doc.setLineWidth(0.4); doc.rect(x, y - 5.5, bw, 11, 'S');
    glyph(x + bw / 2, y);
    txt(doc, label, x + bw + 3, y, 6, { color: BLUE, align: 'left' });
    x += bw + 6 + doc.getTextWidth(label) + 10;
  };
  item((cx, cy) => txt(doc, '7', cx, cy, 7), 'Point (serving)');
  item((cx, cy) => { doc.setDrawColor(...INK); doc.setLineWidth(0.6); doc.circle(cx, cy, 4.3, 'S'); txt(doc, '7', cx, cy, 6.5); }, 'Sideout point');
  item((cx, cy) => { txt(doc, '7', cx - 1.2, cy, 7.5); txt(doc, 'A', cx + 0.9, cy - 1.5, 4.6, { align: 'left' }); }, 'Ace');
  item((cx, cy) => lossGlyph(doc, cx - 5.25, cy - 5.5, 10.5, 11, INK), 'Loss of rally, end of service', 10.5);
  item((cx, cy) => serrGlyph(doc, cx - 5.25, cy - 5.5, 10.5, 11, INK), 'Unsuccessful serve', 10.5);
  item((cx, cy) => txt(doc, 'P7', cx, cy, 6.5), 'Penalty point', 15);
  item((cx, cy) => txt(doc, 'P-', cx, cy, 6.5), 'Penalty loss of rally', 15);
  item((cx, cy) => txt(doc, 'T', cx, cy, 6.5), 'Time-out (TX: opponent)');
  item((cx, cy) => txt(doc, 'S', cx, cy, 6.5), 'Sub (SX: opponent)');
  if (withScores) item((cx, cy) => txt(doc, '9-7', cx, cy, 5.5), 'Score after a comment: when it happened, left team first', 16);
}

/** Draws the whole match; returns the document (call .save(name) or .output()). */
export async function vbScoresheetPdf(m: Match, meta: VbSheetMeta): Promise<JsPDF> {
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'letter' });
  const own = await import('./pdfFonts.ts').then(f => f.addSheetFonts(doc)).catch(() => false);
  F = own
    ? { reg: ['ArchivoNarrow', 'normal'], bold: ['ArchivoNarrow', 'bold'], heavy: ['ArchivoBlack', 'normal'] }
    : { reg: ['helvetica', 'normal'], bold: ['helvetica', 'bold'], heavy: ['helvetica', 'bold'] };
  const sets = m.sets.map((s, i) => ({ s, i })).filter(x => x.s.started && x.s.first);
  const [L, R] = sides(m), w = setsWon(m);
  const pages = Math.max(1, Math.ceil(sets.length / 2));
  let anyComments = false;
  for (let pg = 0; pg < pages; pg++) {
    if (pg) doc.addPage('letter', 'landscape');
    let y = M + 6;
    txt(doc, 'Rally scoring', M, y, 11, { color: BLUE, align: 'left' });
    setF(doc, 'bold'); doc.setFontSize(11);
    txt(doc, `·  ${m.names.home} vs. ${m.names.away}`, M + doc.getTextWidth('Rally scoring') + 5, y, 11, { align: 'left' });
    const fields: [string, string][] = [['Site', meta.site ?? ''], ['Date', meta.date ? dateText(meta.date) : ''], ['Start', meta.start ?? ''], ['End', meta.end ?? ''], ['Official scorekeeper', meta.scorer ?? '']];
    let fx = W - M;
    for (const [k, v] of [...fields].reverse()) {
      const vw = Math.max(44, (setF(doc, 'reg'), doc.setFontSize(8), doc.getTextWidth(v) + 8));
      txt(doc, v, fx - vw / 2, y, 8, { bold: false });
      doc.setDrawColor(...BLUE); doc.setLineWidth(0.4); doc.line(fx - vw, y + 5, fx, y + 5);
      fx -= vw + 3;
      setF(doc, 'bold'); doc.setFontSize(6.5); const kw = doc.getTextWidth(k);
      txt(doc, k, fx, y, 6.5, { color: BLUE, align: 'right' });
      fx -= kw + 10;
    }
    y += 14;
    txt(doc, pg === 0 ? `${m.done ? 'Final' : 'In progress'}: ${m.names[L]} ${w[L]}, ${m.names[R]} ${w[R]}` : '(continued)', M, y, 8.5, { color: BLUE, align: 'left' });
    y += 10;
    for (const { i } of sets.slice(pg * 2, pg * 2 + 2)) {
      const d = playSet(m, i);
      box(doc, m, i, d, L, M, y, false);
      box(doc, m, i, d, R, M + BOX_W + 14, y, true);
      y += BOX_H + 10;
      const c = commentLine(m, i);
      if (c) anyComments = true;
      txt(doc, `COMMENTS · SET ${i + 1}`, M, y, 6.5, { color: BLUE, align: 'left' });
      setF(doc, 'reg'); doc.setFontSize(8); doc.setTextColor(...INK);
      const wrapped = doc.splitTextToSize(c, W - 2 * M - 70) as string[];
      wrapped.slice(0, 2).forEach((ln, k) => doc.text(ln, M + 68, y + k * 9, { baseline: 'middle' }));
      doc.setDrawColor(...BLUE); doc.setLineWidth(0.4); doc.line(M, y + 5 + (Math.min(2, wrapped.length) - 1) * 9, W - M, y + 5 + (Math.min(2, wrapped.length) - 1) * 9);
      y += 18;
    }
    if (pg === pages - 1) keyLine(doc, H - M - 8, anyComments || sets.some(x => commentLine(m, x.i)));
    txt(doc, `Page ${pg + 1} of ${pages}`, W - M, H - 10, 6, { color: [100, 100, 110], bold: false, align: 'right' });
  }
  return doc;
}

export const vbSheetFileName = (m: Match, date: string) =>
  `${date} ${m.names.away} at ${m.names.home} volleyball`.replace(/[^\p{L}\p{N} ._-]/gu, '').replace(/\s+/g, ' ').trim() + '.pdf';
