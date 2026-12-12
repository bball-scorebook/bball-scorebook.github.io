import type { jsPDF as JsPDF } from 'jspdf';
import type { LiveGame, Mark, Period, Side } from '../live/game.ts';
import * as G from '../live/game.ts';
import { isOvertime, regulation, rulesFor, runningMax, type RuleProfile } from '../rules/profiles.ts';
import type { TimeoutMark } from '../live/game.ts';

/**
 * Filled-in scoresheets as a PDF: one page per team, drawn in the same layout
 * as the printed scorebook (print/single_sheet.py), then filled from the game.
 * Runs in the browser, so it works offline on the scorekeeper's laptop.
 *
 * Coordinates follow the print script (points, origin bottom-left) and are
 * flipped for jsPDF (origin top-left) by the helpers below.
 *
 * Two layouts, picked by the rule profile's `book`:
 * - middle school (COMSAC): five period columns plus OT, periods played 1-3 above
 *   4-5, running score 1-90, period score boxes beside DATE, five time-out boxes.
 * - high school (MHSAA varsity; Ben, 2026-12-11, "just adjusting the sheet we've
 *   already put together"): four wider quarter columns plus one OT column that every
 *   overtime shares, quarters played 1 2 above 3 4, running score 1-120 in four rows,
 *   quarter score boxes beside SCORER/TIMER, time-out boxes printed 60 60 60 30 30
 *   then a shaded OT 60 (Ben picked this "B" layout for paper), team fouls by quarter
 *   with overtime continuing the 4th.
 */

const PW = 792, PH = 612, M = 27, W = PW - 2 * M, X0 = M, TOP = PH - M, BOT = M, XR = X0 + W;
const SHADE = 0.9, LBL = 0.3, NUM = 0.25;
const INK: [number, number, number] = [20, 40, 140]; // filled-in marks in dark blue, like pen on a printed sheet

const LEFT: [string, number][] = [['POS', 24], ['QTRS', 44], ['PLAYER', 130], ['NO', 26], ['FOULS', 76]];
const RIGHT: [string, number][] = [['2s', 24], ['3s', 24], ['FTA', 22], ['FTM', 22], ['TP', 26]];

/** Column geometry for a book: the period columns differ, everything around them is the same. */
interface Layout {
  hs: boolean;
  cols: [string, number][];
  cx: Record<string, [number, number]>;
  /** Regulation period columns, then the OT column. */
  periodCols: string[];
  /** Running-score rows of 30 (3 → 1-90, 4 → 1-120). */
  runRows: number;
}
function layoutFor(rules: RuleProfile): Layout {
  const hs = rules.book === 'high-school';
  const mid: [string, number][] = hs
    ? [['Q1', 70], ['Q2', 70], ['Q3', 70], ['Q4', 70], ['OT', 40]]
    : [['Q1', 56], ['Q2', 56], ['Q3', 56], ['Q4', 56], ['Q5', 56], ['OT', 40]];
  const cols = [...LEFT, ...mid, ...RIGHT];
  const cx: Record<string, [number, number]> = {};
  { let x = X0; for (const [n, w] of cols) { cx[n] = [x, w]; x += w; } }
  return { hs, cols, cx, periodCols: mid.map(([n]) => n), runRows: runningMax(rules) / 30 };
}
const LW = LEFT.slice(0, 4).reduce((s, [, w]) => s + w, 0);
const T_INSET = 1.3, T_LABEL = 5.6; // technical boxes: a T at the left, the period written at the right
const RH = 16, GX = X0 + LW, PR = 18, HH = 26, FH = 32, N = 15, QW = 78, HS_TO_LABEL = 42;
const Y5 = TOP - 5 * RH, Y6 = Y5 - 2 * PR, YH = Y6 - HH, ROW = (YH - BOT - FH) / N;

function painter(doc: JsPDF) {
  const gray = (v: number) => Math.round(v * 255);
  const fillGray = (v: number) => doc.setFillColor(gray(v), gray(v), gray(v));
  const strokeGray = (v: number) => doc.setDrawColor(gray(v), gray(v), gray(v));
  const font = (bold: boolean, size: number) => { doc.setFont('helvetica', bold ? 'bold' : 'normal'); doc.setFontSize(size); };
  const p = {
    rect(x: number, y: number, w: number, h: number, fill: number | null = null, lw = 0.6) {
      doc.setLineWidth(lw); strokeGray(0);
      if (fill !== null) { fillGray(fill); doc.rect(x, PH - y - h, w, h, 'FD'); } else doc.rect(x, PH - y - h, w, h, 'S');
    },
    fill(x: number, y: number, w: number, h: number, g: number) { fillGray(g); doc.rect(x, PH - y - h, w, h, 'F'); },
    line(x1: number, y1: number, x2: number, y2: number, lw = 0.6, dash?: number[], g = 0) {
      doc.setLineWidth(lw); strokeGray(g);
      if (dash) doc.setLineDashPattern(dash, 0);
      doc.line(x1, PH - y1, x2, PH - y2);
      if (dash) doc.setLineDashPattern([], 0);
      strokeGray(0);
    },
    text(x: number, y: number, s: string, size = 6, bold = true, g = 0, align: 'left' | 'center' | 'right' = 'left') {
      font(bold, size); doc.setTextColor(gray(g), gray(g), gray(g));
      doc.text(s, x, PH - y, { align });
      doc.setTextColor(0, 0, 0);
    },
    ctext(x: number, y: number, w: number, h: number, s: string, size = 6, bold = true, g = 0) {
      p.text(x + w / 2, y + h / 2 - size * 0.35, s, size, bold, g, 'center');
    },
    // Filled-in marks (pen colour)
    pen(lw = 0.9) { doc.setDrawColor(...INK); doc.setTextColor(...INK); doc.setLineWidth(lw); },
    unpen() { doc.setDrawColor(0, 0, 0); doc.setTextColor(0, 0, 0); },
    penLine(x1: number, y1: number, x2: number, y2: number, lw = 0.9) { p.pen(lw); doc.line(x1, PH - y1, x2, PH - y2); p.unpen(); },
    slash(x: number, y: number, w: number, h: number) { p.pen(1); doc.line(x + w * 0.2, PH - y - h * 0.15, x + w * 0.8, PH - y - h * 0.85); p.unpen(); },
    write(x: number, y: number, s: string, size = 8, bold = true, align: 'left' | 'center' | 'right' = 'left') {
      p.pen(); font(bold, size); doc.text(s, x, PH - y, { align }); p.unpen();
    },
    circle(x: number, y: number, r: number, made: boolean) {
      p.pen(0.8); doc.circle(x, PH - y, r, 'S');
      if (made) { doc.line(x - r * 0.7, PH - y - r * 0.7, x + r * 0.7, PH - y + r * 0.7); doc.line(x - r * 0.7, PH - y + r * 0.7, x + r * 0.7, PH - y - r * 0.7); }
      p.unpen();
    },
    /** The small arc over the top that links two free-throw circles (`y` is the arc's ends, `r` the circle radius). */
    link(x1: number, x2: number, y: number, r: number) {
      p.pen(0.7);
      const w = x2 - x1, up = r * 0.55;
      doc.lines([[w * 0.25, -up, w * 0.75, -up, w, 0]], x1, PH - y, [1, 1], 'S');
      p.unpen();
    },
    /** Write in pen at the largest size (down to `min`) that fits `maxW`, then cut it short if it still doesn't. */
    writeFit(x: number, y: number, s: string, maxW: number, size: number, min = 6, bold = true) {
      let z = size;
      font(bold, z);
      while (z > min && doc.getTextWidth(s) > maxW) { z -= 0.5; font(bold, z); }
      p.write(x, y, p.fit(s, maxW, z, bold), z, bold);
    },
    fit(s: string, maxW: number, size: number, bold = true) {
      font(bold, size);
      let out = s;
      while (out.length > 1 && doc.getTextWidth(out) > maxW) out = out.slice(0, -1);
      return out === s ? s : `${out.slice(0, -1)}…`;
    },
  };
  return p;
}

type P = ReturnType<typeof painter>;

/** The blank sheet, exactly as printed. */
function drawTemplate(p: P, L: Layout, blank = true) {
  const y = TOP, { cx, cols: COLS, periodCols: PERIOD_COLS, hs, runRows } = L;
  p.rect(X0, y - RH, LW, RH); p.text(X0 + 4, y - RH + 5, 'TEAM', 8);
  p.rect(X0, y - 3 * RH, LW, 2 * RH); p.text(X0 + 4, y - 2 * RH - 3, 'COACH', 8);
  const tw = 16, tx = X0 + LW - 2 * tw;
  ['T1', 'T2'].forEach((lab, i) => { p.rect(tx + i * tw, y - 2 * RH, tw, RH); p.text(tx + i * tw + 2, y - RH - 6, lab, 4.5, true, LBL); });
  p.rect(tx, y - 3 * RH, 2 * tw, RH); p.text(tx + 2, y - 2 * RH - 6, 'T3', 4.5, true, LBL);
  p.rect(X0, y - 4 * RH, LW, RH); p.text(X0 + 4, y - 4 * RH + 5, 'DATE', 8);

  const labw = 40;
  p.rect(GX, y - runRows * RH, labw, runRows * RH, SHADE);
  p.text(GX + labw / 2, y - runRows / 2 * RH + 2, 'RUNNING', 6.5, true, 0, 'center');
  p.text(GX + labw / 2, y - runRows / 2 * RH - 6, 'SCORE', 6.5, true, 0, 'center');
  const gw = (XR - GX - labw) / 30;
  for (let r = 0, n = 1; r < runRows; r++) for (let k = 0; k < 30; k++, n++) {
    const bx = GX + labw + k * gw, ry = y - (r + 1) * RH;
    p.rect(bx, ry, gw, RH); p.ctext(bx, ry, gw, RH, String(n), n < 100 ? 8.5 : 7.5);
  }
  if (!hs) {
    const sw = (XR - GX) / 5;
    ['1ST PER. SCORE', '2ND PER. SCORE', 'HALFTIME SCORE', '4TH PER. SCORE', 'FINAL SCORE'].forEach((lab, i) => {
      p.rect(GX + i * sw, y - 4 * RH, sw, RH); p.text(GX + i * sw + 3, y - 4 * RH + 5.5, lab, 5.5);
    });
  }
  p.rect(X0, Y5, 112, RH); p.text(X0 + 4, Y5 + 5, 'SCORER', 8);
  p.rect(X0 + 112, Y5, 112, RH); p.text(X0 + 116, Y5 + 5, 'TIMER', 8);
  if (hs) {
    ['1ST QTR SCORE', 'HALFTIME SCORE', '3RD QTR SCORE', 'FINAL SCORE'].forEach((lab, i) => {
      p.rect(GX + i * QW, Y5, QW, RH); p.text(GX + i * QW + 3, Y5 + 5.5, lab, 5.5);
    });
    p.rect(GX + 4 * QW, Y5, XR - GX - 4 * QW, RH); p.text(GX + 4 * QW + 4, Y5 + 5, 'TURNOVERS', 8);
  } else { p.rect(GX, Y5, XR - GX, RH); p.text(GX + 4, Y5 + 5, 'TURNOVERS', 8); }

  const pl = 30, bw = (XR - X0 - pl) / 10, lw = 18;
  p.rect(X0, Y6, pl, 2 * PR, SHADE);
  p.text(X0 + pl / 2, Y6 + PR + 1, 'POB', 8.5, true, 0, 'center');
  p.text(X0 + pl / 2, Y6 + PR - 8, 'team/time', 4.3, false, 0, 'center');
  for (let r = 0; r < 2; r++) for (let k = 0; k < 10; k++) {
    const bx = X0 + pl + k * bw, ry = Y5 - (r + 1) * PR;
    p.fill(bx, ry, lw, PR, 0.93); p.rect(bx, ry, bw, PR);
    p.line(bx + lw, ry + 2, bx + lw, ry + PR - 2, 0.4, [1.5, 1.5], 0.6);
    p.line(bx, ry, bx, ry + PR, 1.3);
    if (blank && r === 0 && k === 0) { p.text(bx + lw / 2, ry + 2, 'TEAM', 4.5, false, LBL, 'center'); p.text(bx + lw + (bw - lw) / 2, ry + 2, 'TIME LEFT', 4.5, false, LBL, 'center'); }
  }
  p.line(X0 + pl, Y5, XR, Y5, 1);

  const hbox = (name: string, label: string, size: number, two?: [string, string]) => {
    const [bx, w] = cx[name];
    p.rect(bx, YH, w, HH, SHADE);
    if (two) { p.text(bx + w / 2, YH + HH / 2 + 1.5, two[0], size, true, 0, 'center'); p.text(bx + w / 2, YH + HH / 2 - size - 0.5, two[1], size, true, 0, 'center'); }
    else p.ctext(bx, YH, w, HH, label, size);
  };
  hbox('POS', 'POS', 6); hbox('QTRS', '', 5.5, [hs ? 'QUARTERS' : 'PERIODS', 'PLAYED']); hbox('PLAYER', 'PLAYER', 9); hbox('NO', 'NO.', 7);
  hbox('FOULS', '', 6.5, ['PERSONAL', 'FOULS']); hbox('OT', '', 5.5, ['OVER-', 'TIME']);
  const halves: [string[], string, string[]][] = hs
    ? [[['Q1', 'Q2'], 'FIRST HALF', ['1ST QTR', '2ND QTR']], [['Q3', 'Q4'], 'SECOND HALF', ['3RD QTR', '4TH QTR']]]
    : [[['Q1', 'Q2', 'Q3'], 'FIRST HALF', ['1ST PER.', '2ND PER.', '3RD PER.']], [['Q4', 'Q5'], 'SECOND HALF', ['4TH PER.', '5TH PER.']]];
  for (const [names, big, labs] of halves) {
    const ax = cx[names[0]][0], tot = names.reduce((s, n) => s + cx[n][1], 0);
    p.rect(ax, YH + HH / 2, tot, HH / 2, SHADE); p.ctext(ax, YH + HH / 2, tot, HH / 2, big, 8.5);
    names.forEach((n, i) => { const [bx, w] = cx[n]; p.rect(bx, YH, w, HH / 2, SHADE); p.ctext(bx, YH, w, HH / 2, labs[i], 6.5); });
  }
  const sx = cx['2s'][0], t = HH / 3;
  p.rect(sx, YH + 2 * t, XR - sx, t, SHADE); p.ctext(sx, YH + 2 * t, XR - sx, t, 'SCORING SUMMARY', 6);
  p.rect(sx, YH + t, cx['2s'][1] + cx['3s'][1], t, SHADE); p.ctext(sx, YH + t, cx['2s'][1] + cx['3s'][1], t, 'FG', 6);
  ([['2s', "2's"], ['3s', "3's"]] as const).forEach(([n, l]) => { const [bx, w] = cx[n]; p.rect(bx, YH, w, t, SHADE); p.ctext(bx, YH, w, t, l, 6); });
  (['FTA', 'FTM', 'TP'] as const).forEach(n => { const [bx, w] = cx[n]; p.rect(bx, YH, w, 2 * t, SHADE); p.ctext(bx, YH, w, 2 * t, n, 6.5); });

  for (let i = 0; i < N; i++) {
    const ry = YH - (i + 1) * ROW, half = ROW / 2;
    if (i % 2 === 1) p.fill(X0, ry, W, ROW, 0.95);
    for (const [n] of COLS) { const [bx, w] = cx[n]; p.rect(bx, ry, w, ROW); }
    let [bx, w] = cx.QTRS;
    p.line(bx, ry + half, bx + w, ry + half, 0.3);
    if (hs) {
      p.line(bx + w / 2, ry, bx + w / 2, ry + ROW, 0.3);
      ['1', '2'].forEach((l, k) => p.ctext(bx + k * w / 2, ry + half, w / 2, half, l, 8.5, true, NUM));
      ['3', '4'].forEach((l, k) => p.ctext(bx + k * w / 2, ry, w / 2, half, l, 8.5, true, NUM));
    } else {
      for (let k = 1; k < 3; k++) p.line(bx + k * w / 3, ry + half, bx + k * w / 3, ry + ROW, 0.3);
      p.line(bx + w / 2, ry, bx + w / 2, ry + half, 0.3);
      ['1', '2', '3'].forEach((l, k) => p.ctext(bx + k * w / 3, ry + half, w / 3, half, l, 8.5, true, NUM));
      ['4', '5'].forEach((l, k) => p.ctext(bx + k * w / 2, ry, w / 2, half, l, 8.5, true, NUM));
    }
    [bx, w] = cx.FOULS;
    p.line(bx, ry + half, bx + w, ry + half, 0.3);
    for (let k = 1; k < 3; k++) p.line(bx + k * w / 3, ry + half, bx + k * w / 3, ry + ROW, 0.3);
    for (let k = 1; k < 4; k++) p.line(bx + k * w / 4, ry, bx + k * w / 4, ry + half, 0.3);
    ['P1', 'P2', 'P3'].forEach((l, k) => p.ctext(bx + k * w / 3, ry + half, w / 3, half, l, 8, true, NUM));
    ['P4', 'P5'].forEach((l, k) => p.ctext(bx + k * w / 4, ry, w / 4, half, l, 8, true, NUM));
    // Each technical box has just a T at the left, leaving room to write the period of the technical (Ben, 2026-12-11)
    [0, 1].forEach(k => p.text(bx + (k + 2) * w / 4 + T_INSET, ry + half / 2 - 7 * 0.35, 'T', 7, true, NUM));
    for (const n of PERIOD_COLS) { const [qx, qw] = cx[n]; p.line(qx + 3, ry + half, qx + qw - 3, ry + half, 0.35, [2, 2]); }
  }

  const fy = BOT, fh2 = FH / 2, tox = cx.PLAYER[0];
  if (hs) {
    // Time-outs, one row of boxes printed 60 60 60 30 30, then a shaded OT 60 (Ben's "B")
    p.rect(X0, fy, HS_TO_LABEL, FH, SHADE);
    p.text(X0 + HS_TO_LABEL / 2, fy + FH / 2 + 1.5, 'TIME', 6.5, true, 0, 'center');
    p.text(X0 + HS_TO_LABEL / 2, fy + FH / 2 - 6.5, 'OUTS', 6.5, true, 0, 'center');
    const start = X0 + HS_TO_LABEL, bw = (X0 + LW - start) / 6;
    ['60', '60', '60', '30', '30', 'OT 60'].forEach((lab, i) => {
      const ot = i === 5;
      p.rect(start + i * bw, fy, bw, FH, ot ? 0.85 : null);
      p.text(start + i * bw + 2.5, fy + FH - 7.5, lab, ot ? 5.5 : 6.5, true, LBL);
    });
    p.line(start + 3 * bw, fy, start + 3 * bw, fy + FH, 1.3);
    p.line(start + 5 * bw, fy, start + 5 * bw, fy + FH, 1.3);
  } else {
    p.rect(X0, fy, tox - X0, FH, SHADE);
    p.text(X0 + (tox - X0) / 2, fy + FH / 2 + 1.5, 'TIME', 7, true, 0, 'center');
    p.text(X0 + (tox - X0) / 2, fy + FH / 2 - 7, 'OUTS', 7, true, 0, 'center');
    const tow = (X0 + LW - tox) / 5;
    ['1ST', '2ND', '3RD', '4TH', '5TH (OT)'].forEach((lab, i) => {
      if (i === 4) { p.rect(tox + i * tow, fy, tow, FH, 0.85); p.rect(tox + i * tow + 0.9, fy + 0.9, tow - 1.8, FH - 1.8, null, 1.8); p.text(tox + i * tow + tow / 2, fy + FH - 8, lab, 5.5, true, 0, 'center'); }
      else { p.rect(tox + i * tow, fy, tow, FH); p.text(tox + i * tow + tow / 2, fy + FH - 7, lab, 5.5, true, 0, 'center'); }
    });
  }
  const fx = X0 + LW, otx = cx.OT[0], ty = fy + fh2;
  p.rect(fx, fy, 76, FH, SHADE);
  if (hs) {
    p.text(fx + 38, fy + FH / 2 + 3.5, 'TEAM FOULS', 6, true, 0, 'center');
    p.text(fx + 38, fy + FH / 2 - 3.5, 'by quarter, 1-5 then 6-10', 4.4, false, 0, 'center');
    p.text(fx + 38, fy + FH / 2 - 9.5, 'OT continues the 4th', 4.4, false, 0, 'center');
  } else {
    p.text(fx + 38, fy + FH / 2 + 1.5, 'TEAM FOULS', 6, true, 0, 'center');
    p.text(fx + 38, fy + FH / 2 - 6.5, '1-5, then 6-10', 4.8, false, 0, 'center');
  }
  for (const n of PERIOD_COLS.slice(0, -1)) {
    const [bx, w] = cx[n];
    for (const [yy, start] of [[ty, 1], [fy, 6]] as const) for (let k = 0; k < 5; k++) {
      const v = start + k;
      if (v === 5) { p.rect(bx + k * w / 5, yy, w / 5, fh2, 0.85); p.ctext(bx + k * w / 5, yy, w / 5, fh2, '5', 9.5, true, 0); }
      else { p.rect(bx + k * w / 5, yy, w / 5, fh2); p.ctext(bx + k * w / 5, yy, w / 5, fh2, String(v), v < 10 ? 8.5 : 7.5, true, NUM); }
    }
    p.rect(bx + 4 * w / 5 + 0.9, ty + 0.9, w / 5 - 1.8, fh2 - 1.8, null, 1.8);
    p.line(bx, fy, bx, fy + FH, 1);
  }
  p.line(otx, fy, otx, fy + FH, 1);
  p.rect(otx, ty, cx.OT[1], fh2, SHADE);
  p.text(otx + cx.OT[1] / 2, ty + fh2 / 2 + 0.8, 'TEAM', 5, true, 0, 'center');
  p.text(otx + cx.OT[1] / 2, ty + fh2 / 2 - 5, 'TOTALS', 5, true, 0, 'center');
  for (const n of ['2s', '3s', 'FTA', 'FTM', 'TP']) { const [bx, w] = cx[n]; p.rect(bx, ty, w, fh2); }
  p.rect(otx, fy, 70, fh2, SHADE); p.ctext(otx, fy, 70, fh2, 'FT PERCENT', 6);
  p.rect(otx + 70, fy, XR - otx - 70, fh2);
  p.text(XR - 4, fy + fh2 / 2 - 2, '( FTM / FTA )', 5.5, false, LBL, 'right');

  p.rect(X0, BOT, W, TOP - BOT, null, 1.3);
  p.line(X0, Y6, XR, Y6, 1.1); p.line(X0, YH, XR, YH, 1.1); p.line(X0, fy + FH, XR, fy + FH, 1.1);
}

export interface SheetOptions {
  includeNames: boolean;
  /** Our team's full name for the TEAM box, e.g. the website team's name. Defaults to the saved team or the school typed in setup. */
  teamName?: string;
}

/** What goes in a page's TEAM box: our full team name, or the opponent's school and mascot. */
export function teamLine(g: LiveGame, side: Side, opts: Pick<SheetOptions, 'teamName'> = {}): string {
  if (side === 'us') {
    const full = opts.teamName?.trim() || g.ourTeam?.name?.trim();
    if (full) return full;
  }
  const school = (side === 'us' ? g.usName : g.themName).trim();
  const mascot = (g.teamWords?.mascot?.[side] ?? '').trim();
  return [school, mascot].filter(Boolean).join(' ');
}

/** The DATE box: "Fri, Nov 20, 2026 · Home vs. Eastview" (from this page's team's side). */
export function dateLine(g: LiveGame, side: Side): string {
  const date = /^\d{4}-\d{2}-\d{2}$/.test(g.date)
    ? new Date(`${g.date}T12:00:00`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })
    : '';
  const other = (side === 'us' ? g.themName : g.usName).trim();
  const home = (g.site === 'home') === (side === 'us');
  const where = other ? (home ? `Home vs. ${other}` : `Away at ${other}`) : home ? 'Home' : 'Away';
  return [date, where].filter(Boolean).join(' · ');
}

/** One team's page filled in. */
function fillTeam(p: P, L: Layout, g: LiveGame, side: Side, opts: SheetOptions) {
  const y = TOP, { cx, periodCols: PERIOD_COLS, hs, runRows } = L;
  const team = side === 'us' ? g.usName : g.themName;
  const rules = G.rulesOfGame(g), reg = regulation(rules);
  const coach = g.coaches?.[side] ?? '';
  // A totals sheet (our side of a past game) kept player totals only: nothing by period.
  const totalsOnly = side === 'us' && G.isTotalsSheet(g);
  const kept = totalsOnly ? G.sheetKept(g) : { shooting: true, fouls: true };
  p.writeFit(X0 + 34, y - RH + 4.5, teamLine(g, side, opts), LW - 38, 10);
  if (coach) p.write(X0 + 40, y - 2 * RH - 4, p.fit(coach, LW - 80, 10), 10);
  p.writeFit(X0 + 34, y - 4 * RH + 4.5, dateLine(g, side), LW - 38, 9);
  if (g.scorer) p.write(X0 + 44, Y5 + 4.5, p.fit(g.scorer, 64, 8), 8);
  if (g.timer) p.write(X0 + 112 + 38, Y5 + 4.5, p.fit(g.timer, 70, 8), 8);

  // Coach technicals T1, T2, T3
  const coachT = totalsOnly ? 0 : g.marks.filter(m => m.kind === 'coachTech' && m.side === side).length;
  const tw = 16, tx = X0 + LW - 2 * tw;
  const tBoxes: [number, number, number][] = [[tx, y - 2 * RH, tw], [tx + tw, y - 2 * RH, tw], [tx, y - 3 * RH, 2 * tw]];
  tBoxes.slice(0, coachT).forEach(([bx, by, bw]) => p.slash(bx, by, bw, RH));

  // Running score: slash only the totals the team reached, as a scorer does:
  // a basket from 0 slashes 2, a three from 2 slashes 5, a free throw from 5 slashes 6.
  const labw = 40, gw = (XR - GX - labw) / 30;
  const total = G.score(g, side);
  for (const n of runningTotals(g, side)) {
    if (n < 1 || n > 30 * runRows) continue;
    const r = Math.floor((n - 1) / 30), k = (n - 1) % 30;
    p.slash(GX + labw + k * gw, y - (r + 1) * RH, gw, RH);
  }

  // Period score boxes: running totals after each regulation period but the last (COMSAC: the 1st, 2nd,
  // 3rd = halftime, 4th), then the final
  const pts = G.periodPoints(g, side);
  const cum = pts.reduce<number[]>((a, v) => [...a, (a.at(-1) ?? 0) + v], []);
  // Middle school: five boxes beside DATE. High school: four quarter boxes beside SCORER/TIMER.
  const sw = hs ? QW : (XR - GX) / 5, sy = hs ? Y5 + 4.5 : y - 4 * RH + 4.5;
  const played = (p0: number) => g.marks.some(m => m.period >= p0);
  Array.from({ length: reg - 1 }, (_, i) => i).forEach((pi, i) => { if (!totalsOnly && played(pi)) p.write(GX + (i + 1) * sw - 6, sy, String(cum[pi]), 9, true, 'right'); });
  p.write(GX + reg * sw - 6, sy, String(total), 9, true, 'right');

  // POB strip: one strip for the game. Entries 1-20 go on the home team's sheet;
  // the visitors' sheet holds only the spillover, entries 21-40. Each box reads
  // like "1P - 4:00", with the in-bounding team's letter in the small section.
  const pl = 30, bw = (XR - X0 - pl) / 10, lw = 18;
  const short = G.teamLetters(g);
  const entries = G.possessionEntries(g);
  pobForSheet(g, side).forEach((e, i) => {
    const r = Math.floor(i / 10), k = i % 10, bx = X0 + pl + k * bw, ry = Y5 - (r + 1) * PR;
    p.write(bx + lw / 2, ry + 5.5, short[e.side], 9, true, 'center');
    p.write(bx + lw + (bw - lw) / 2, ry + 5.5, `${periodTag(e.period, rules)} - ${e.clock}`, 8.5, true, 'center');
  });
  if (side !== homeSide(g) && entries.length > 40) {
    p.text(XR, 6, `${entries.length - 40} more possession entries not shown (the two strips hold 40).`, 6, false, LBL, 'right');
  }

  // Player rows
  // Only players here today go on the sheet.
  const here = G.present(g, side);
  const roster = here.slice(0, N);
  let tot = { fg2: 0, fg3: 0, fta: 0, ftm: 0, pts: 0 };
  roster.forEach((r, i) => {
    const ry = YH - (i + 1) * ROW, half = ROW / 2;
    const line = G.lineFor(g, side, r.jersey);
    const marks = totalsOnly ? [] : G.marksFor(g, side, r.jersey);
    if (opts.includeNames && r.name) p.write(cx.PLAYER[0] + 4, ry + ROW / 2 - 3, p.fit(r.name, cx.PLAYER[1] - 8, 9, false), 9, false);
    p.write(cx.NO[0] + cx.NO[1] / 2, ry + ROW / 2 - 3.5, r.jersey, 10, true, 'center');

    // Periods played: the first half on top (1 2 3), the rest of regulation below (4 5)
    const [qx, qw] = cx.QTRS;
    const top = rules.halftimeAfter + 1, bottom = reg - top;
    for (const per of line.playedIn) {
      if (per < top) p.slash(qx + per * qw / top, ry + half, qw / top, half);
      else if (per < reg) p.slash(qx + (per - top) * qw / bottom, ry, qw / bottom, half);
    }
    // Personal fouls P1-P5 and the two technical (T) boxes
    const [fx, fw] = cx.FOULS;
    const cells: [number, number, number][] = [[fx, ry + half, fw / 3], [fx + fw / 3, ry + half, fw / 3], [fx + 2 * fw / 3, ry + half, fw / 3], [fx, ry, fw / 4], [fx + fw / 4, ry, fw / 4]];
    cells.slice(0, line.fouls).forEach(([bx, by, bw2]) => p.slash(bx, by, bw2, half));
    // Technicals: slash the T label and write the period it came in (live games; a past game's are counts only).
    const tcells: [number, number][] = [[fx + 2 * fw / 4, ry], [fx + 3 * fw / 4, ry]];
    const techs = g.past ? [] : marks.filter(m => m.kind === 'tech');
    tcells.slice(0, line.techs).forEach(([bx, by], k) => {
      p.slash(bx + T_INSET - 0.8, by, T_LABEL, half);
      if (techs[k]) p.write(bx + fw / 4 - T_INSET, by + half / 2 - 2.2, periodTag(techs[k].period, rules), 7.5, true, 'right');
    });

    // Period columns: 2s and 3s above the line, free throws below. Every overtime shares the OT column.
    for (let col = 0; col < PERIOD_COLS.length; col++) {
      const [px, pw] = cx[PERIOD_COLS[col]];
      const here = marks.filter(m => Math.min(m.period, reg) === col);
      const fgs = here.filter((m): m is Extract<Mark, { kind: 'fg' }> => m.kind === 'fg').map(m => String(m.value));
      if (fgs.length) {
        const size = fgs.length > 6 ? 6 : 8;
        p.write(px + 3, ry + half + 2.5, p.fit(fgs.join(' '), pw - 5, size), size);
      }
      const fts = here.filter((m): m is Extract<Mark, { kind: 'ft' }> => m.kind === 'ft');
      // Free throws awarded together (a trip) are linked circles, like the NFHS symbol; trips are spaced apart.
      const trips = G.ftTrips(fts);
      const LINK = 0.5, GAP = 1.1; // in circle radii: between linked circles, between trips
      const units = fts.length * 2 + (fts.length - trips.length) * LINK + Math.max(0, trips.length - 1) * GAP;
      const rr = Math.min(3, (pw - 6) / (units || 1));
      let x = px + 4 + rr;
      trips.forEach((t, ti) => {
        if (ti) x += rr * (2 + GAP);
        t.forEach((f, k) => {
          if (k) { p.link(x + rr * 0.6, x + rr * (2 + LINK) - rr * 0.6, ry + half / 2 + rr * 0.8, rr); x += rr * (2 + LINK); }
          p.circle(x, ry + half / 2, rr, f.made);
        });
      });
    }
    // Scoring summary. A totals sheet that didn't keep shooting has just TP.
    const sum: [string, number][] = kept.shooting ? [['2s', line.fg2], ['3s', line.fg3], ['FTA', line.fta], ['FTM', line.ftm], ['TP', line.points]] : [['TP', line.points]];
    if (line.inGame || line.playedIn.length || line.points || line.fta || line.fouls) {
      for (const [n, v] of sum) p.write(cx[n][0] + cx[n][1] / 2, ry + ROW / 2 - 3.5, String(v), 9, n === 'TP', 'center');
    }
    tot = { fg2: tot.fg2 + line.fg2, fg3: tot.fg3 + line.fg3, fta: tot.fta + line.fta, ftm: tot.ftm + line.ftm, pts: tot.pts + line.points };
  });

  // Footer: time-outs (period of each), team fouls, team totals, FT percent
  const fy = BOT, fh2 = FH / 2, tox = cx.PLAYER[0];
  // Time-outs: the period on the first line ("1P") and the time left on the second ("2:41").
  // Overtime time-outs show only the time. Older games without a time show just the period.
  const writeTimeout = (m: TimeoutMark, cxm: number, nudge = 0) => {
    if (isOvertime(rules, m.period)) p.write(cxm, fy + (hs ? 6 : 8), m.clock ?? 'OT', hs ? 8.5 : 9, true, 'center');
    else if (m.clock) { p.write(cxm + nudge, fy + 13, periodTag(m.period, rules), 8.5, true, 'center'); p.write(cxm, fy + 3.5, m.clock, 8.5, true, 'center'); }
    else p.write(cxm + nudge, fy + 8, periodTag(m.period, rules), 9, true, 'center');
  };
  let extraOtTimeouts = 0;
  if (hs) {
    // Boxes 60 60 60 30 30, then the one OT box; later overtimes' time-outs are noted at the bottom.
    const start = X0 + HS_TO_LABEL, bw = (X0 + LW - start) / 6;
    G.lenTimeoutBoxes(g, side).forEach((b, i) => {
      if (!b.mark) return;
      if (i > 5) { extraOtTimeouts++; return; }
      writeTimeout(b.mark, start + i * bw + bw / 2, 4); // nudged right of the printed 60/30
    });
  } else {
    const tow = (X0 + LW - tox) / 5;
    G.timeoutBoxes(g, side).forEach((m, i) => { if (m) writeTimeout(m, tox + i * tow + tow / 2); });
  }
  // Team fouls by period. Overtime fouls reset under COMSAC (6e) and are noted below; under rules where they
  // carry over (MHSAA), they keep counting in the last regulation column.
  const lastPeriod = Math.max(reg - 1, ...g.marks.map(m => m.period));
  const carry = rules.overtime.foulsCarryOver;
  for (let per = 0; per < reg; per++) {
    const [bx, w] = cx[PERIOD_COLS[per]];
    let fouls = G.teamFouls(g, side, per);
    if (carry && per === reg - 1) for (let o = reg; o <= lastPeriod; o++) fouls += G.teamFouls(g, side, o);
    const n = Math.min(10, fouls);
    for (let k = 0; k < n; k++) p.slash(bx + (k % 5) * w / 5, k < 5 ? fy + fh2 : fy, w / 5, fh2);
  }
  const ty = fy + fh2;
  const totals: [string, number][] = kept.shooting ? [['2s', tot.fg2], ['3s', tot.fg3], ['FTA', tot.fta], ['FTM', tot.ftm], ['TP', tot.pts]] : [['TP', tot.pts]];
  for (const [n, v] of totals) p.write(cx[n][0] + cx[n][1] / 2, ty + 4.5, String(v), 9, true, 'center');
  const otx = cx.OT[0];
  if (kept.shooting) p.write(otx + 76, fy + 4.5, tot.fta ? `${tot.ftm}/${tot.fta} = ${Math.round((tot.ftm / tot.fta) * 100)}%` : '—', 9);

  if (here.length > N) p.text(XR, 14, `${here.length - N} more players not shown (the sheet has ${N} rows).`, 6, false, LBL, 'right');
  // Overtime team fouls (they start over at 0) go in the TEAM FOULS label box.
  const otFouls = carry ? 0 : G.teamFouls(g, side, reg);
  if (otFouls) p.write(X0 + LW + 38, fy + 3, `OT: ${otFouls}`, 7.5, true, 'center');
  if (extraOtTimeouts) p.text(XR, 6, `${extraOtTimeouts} more overtime time-out${extraOtTimeouts > 1 ? 's' : ''} not shown (the sheet has one OT box).`, 6, false, LBL, 'right');
  const how = totalsOnly ? `Entered from a paper scoresheet with player totals only (${[kept.shooting ? '' : 'no shooting', kept.fouls ? '' : 'no fouls', 'nothing by period'].filter(Boolean).join(', ')})`
    : g.past ? 'Entered from the paper scoresheet' : 'Filled in from live scoring';
  const other = side === 'us' ? g.themName : g.usName;
  const mine = G.score(g, side), theirs = G.score(g, side === 'us' ? 'them' : 'us');
  // A past game's opponent score is 0 until it's typed; leave the final out rather than print a wrong one.
  const final = g.past && g.past.opp.score === 0 ? '' : ` · Final: ${team || 'Us'} ${mine}, ${other || 'Opponent'} ${theirs}`;
  p.text(X0, 14, `${how} · ${team || (side === 'us' ? 'Our team' : 'Opponent')} vs. ${other}${final}`, 6, false, LBL);
}


/**
 * The extra page (Ben, 2026-12-11, "some coaches may be looking for" it): each team's running score with the
 * scorer's jersey number under every total reached, as some official books keep it. Live-scored games only (a past
 * game's running score has no scorers). A thick bar after a box marks the last total of a period, with its tag.
 */
function drawScorers(p: P, L: Layout, g: LiveGame, opts: SheetOptions) {
  const rules = G.rulesOfGame(g), max = 30 * L.runRows, labw = 40, gw = (XR - GX + LW - labw) / 30, bh = 26;
  p.text(X0, TOP - 12, 'RUNNING SCORE WITH SCORERS', 12);
  p.text(X0, TOP - 26, 'The scorer\'s jersey number is written under each total the team reached. A bar after a box ends a ' + rules.periodWord + '.', 7.5, false, LBL);
  let y = TOP - 44;
  for (const side of ['us', 'them'] as Side[]) {
    const run = G.runningScore(g, side);
    p.writeFit(X0, y - 12, `${teamLine(g, side, opts) || (side === 'us' ? 'Our team' : 'Opponent')} · ${G.score(g, side)}`, W / 2, 11);
    p.text(XR, y - 12, dateLine(g, side), 8, false, LBL, 'right');
    y -= 18;
    p.rect(X0, y - L.runRows * bh, labw, L.runRows * bh, SHADE);
    p.text(X0 + labw / 2, y - L.runRows / 2 * bh + 2, 'RUNNING', 6.5, true, 0, 'center');
    p.text(X0 + labw / 2, y - L.runRows / 2 * bh - 6, 'SCORE', 6.5, true, 0, 'center');
    const at = new Map(run.map(r => [r.total, r]));
    const ends = new Set(rules.labels.map((_, per) => run.filter(r => r.period === per).at(-1)?.total).filter((n): n is number => n !== undefined));
    for (let n = 1; n <= max; n++) {
      const r0 = Math.floor((n - 1) / 30), k = (n - 1) % 30, bx = X0 + labw + k * gw, by = y - (r0 + 1) * bh;
      p.rect(bx, by, gw, bh);
      p.line(bx + 2, by + bh / 2, bx + gw - 2, by + bh / 2, 0.3, [1.5, 1.5], 0.6);
      p.ctext(bx, by + bh / 2, gw, bh / 2, String(n), n < 100 ? 8 : 7);
      const hit = at.get(n);
      if (!hit) continue;
      p.slash(bx, by + bh / 2, gw, bh / 2);
      p.write(bx + gw / 2, by + 3.5, hit.jersey, 9, true, 'center');
      if (ends.has(n)) {
        p.penLine(bx + gw, by - 1, bx + gw, by + bh + 1, 2.2);
        p.write(bx + gw - 1.5, by + bh / 2 + 1.5, isOvertime(rules, hit.period) ? G.periodName(g, hit.period) : periodTag(hit.period, rules), 4.8, true, 'right');
      }
    }
    const over = run.filter(r => r.total > max).length;
    if (over) p.text(XR, y - L.runRows * bh - 9, `${over} more totals past ${max} not shown.`, 6, false, LBL, 'right');
    y -= L.runRows * bh + 30;
  }
  p.text(X0, 14, 'Filled in from live scoring · jersey numbers only', 6, false, LBL);
}

/** "1P" ... "5P" (periods) or "1Q" ... "4Q" (quarters), or "OT" (an overtime under the rules; COMSAC when none are given). */
export const periodTag = (p: Period, rules: RuleProfile = rulesFor()) =>
  (isOvertime(rules, p) ? 'OT' : `${p + 1}${rules.periodWord === 'quarter' ? 'Q' : 'P'}`);

/** The home team's sheet carries the first 20 POB entries. */
export const homeSide = (g: Pick<LiveGame, 'site'>): Side => (g.site === 'home' ? 'us' : 'them');

/** The POB entries drawn on a team's sheet: 1-20 on the home sheet, 21-40 on the visitors'. */
export const pobForSheet = (g: LiveGame, side: Side) => {
  const entries = G.possessionEntries(g);
  return side === homeSide(g) ? entries.slice(0, 20) : entries.slice(20, 40);
};

/** Each total a team reached, in order: the numbers a scorer slashes in the running score. */
export const runningTotals = (g: LiveGame, side: Side): number[] =>
  side === 'us' && G.isTotalsSheet(g) ? [] : g.past && side === 'us' ? g.past.running : G.runningScore(g, side).map(r => r.total);

/** Build the two-page PDF (our team, then the opponent). */
export async function scoresheetPdf(g: LiveGame, opts: SheetOptions): Promise<JsPDF> {
  const L = layoutFor(G.rulesOfGame(g));
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'letter' });
  doc.setProperties({ title: `Scoresheets ${g.date} ${g.usName} vs ${g.themName}` });
  const p = painter(doc);
  // A past game has only our page: the opponent was entered as team totals.
  (g.past ? ['us'] as Side[] : ['us', 'them'] as Side[]).forEach((side, i) => {
    if (i > 0) doc.addPage('letter', 'landscape');
    drawTemplate(p, L, false);
    fillTeam(p, L, g, side, opts);
  });
  // A live game also gets the running score with each total's scorer.
  if (!g.past) { doc.addPage('letter', 'landscape'); drawScorers(p, L, g, opts); }
  return doc;
}

export const sheetFileName = (g: LiveGame) =>
  `scoresheets-${g.date}-${(g.usName || 'us').replace(/[^a-z0-9]+/gi, '-')}-vs-${(g.themName || 'them').replace(/[^a-z0-9]+/gi, '-')}.pdf`.toLowerCase();

/** Load the PDF library ahead of time so the export also works after going offline. */
export const warmUpPdf = () => { import('jspdf').catch(() => undefined); };
