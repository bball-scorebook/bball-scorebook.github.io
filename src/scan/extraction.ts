import { TEAM_FOUL_BOXES, type PeriodLine, type PlayerLine, type TeamTotals } from '../stats/types.ts';
import { linePoints } from '../stats/season.ts';
import type { PageScan } from '../../supabase/functions/_shared/pageScan.ts';
import { OLDER_PERIOD_KEYS, type OlderPageScan } from '../../supabase/functions/_shared/olderPageScan.ts';

/**
 * Turning a scanned page into a draft game for the scorekeeper to review.
 * The scan shape itself lives in supabase/functions/_shared/pageScan.ts so the
 * scan function can bundle it.
 */
export { PAGE_SCAN_SCHEMA, SCAN_INSTRUCTIONS, parsePageScan, MAX_TEAM_FOULS } from '../../supabase/functions/_shared/pageScan.ts';
export type { PageScan, ScannedPlayer } from '../../supabase/functions/_shared/pageScan.ts';
export { OLDER_PAGE_SCAN_SCHEMA, OLDER_SCAN_INSTRUCTIONS, parseOlderPageScan } from '../../supabase/functions/_shared/olderPageScan.ts';
export type { OlderPageScan, OlderScannedPlayer } from '../../supabase/functions/_shared/olderPageScan.ts';

/** Which paper book a photo came from. */
export type BookLayout = 'current' | 'older';
/** What the scan function sends back, tagged with the book it read. */
export type ScanResult = { layout: 'current'; scan: PageScan } | { layout: 'older'; scan: OlderPageScan };

// ------------------------------------------------------------------ to a draft

export interface DraftSide {
  score: number;
  players: PlayerLine[];
  totals: TeamTotals;
  periods?: PeriodLine;
}

const z = (v: number | null | undefined) => (typeof v === 'number' && Number.isInteger(v) && v >= 0 ? v : 0);

/**
 * Turn one page's scan into one team's draft numbers plus plain-language notes
 * about anything unread or inconsistent. Nothing is silently "fixed": unread
 * values become 0 and are listed in the notes for the scorekeeper to check.
 */
export function sideFromScan(scan: PageScan, who: 'Our team' | 'Opponent'): { side: DraftSide; notes: string[] } {
  const notes: string[] = scan.warnings.map(w => `${who}: ${w}`);
  const players: PlayerLine[] = [];
  for (const p of scan.players) {
    const jersey = (p.jersey ?? '').replace(/\D/g, '');
    if (!jersey) { notes.push(`${who}: a player row with no readable jersey number was skipped.`); continue; }
    const unread = (['periodsPlayed', 'personalFouls', 'technicals', 'fg2', 'fg3', 'fta', 'ftm'] as const).filter(k => p[k] === null && k !== 'technicals');
    if (unread.length && unread.length < 7) notes.push(`${who} #${jersey}: could not read ${unread.join(', ')}; set to 0.`);
    const line: PlayerLine = {
      jersey, periods: Math.min(5, z(p.periodsPlayed)), fouls: z(p.personalFouls), techs: z(p.technicals),
      fg2: z(p.fg2), fg3: z(p.fg3), fta: z(p.fta), ftm: z(p.ftm),
    };
    if (p.writtenPoints !== null && p.writtenPoints !== linePoints(line)) {
      notes.push(`${who} #${jersey}: TP is written as ${p.writtenPoints}, but 2's, 3's and FTM make ${linePoints(line)}.`);
    }
    players.push(line);
  }

  const b = scan.periodScoreBoxes;
  const boxes = [b.first, b.second, b.halftime, b.fourth, b.final];
  const lineSum = players.reduce((s, l) => s + linePoints(l), 0);
  const score = b.final ?? scan.runningScore ?? scan.teamTotals.points ?? lineSum;
  if (b.final === null) notes.push(`${who}: FINAL SCORE box not read; using ${score}.`);
  if (scan.runningScore !== null && b.final !== null && scan.runningScore !== b.final) {
    notes.push(`${who}: running score reaches ${scan.runningScore}, but FINAL SCORE says ${b.final}.`);
  }

  let periods: PeriodLine | undefined;
  if (boxes.every(v => v !== null)) {
    const cum = boxes as number[];
    // The 5th period figure includes any overtime, since the sheet has no overtime score box.
    const points = cum.map((v, i) => v - (i === 0 ? 0 : cum[i - 1]));
    if (points.some(v => v < 0)) notes.push(`${who}: period score boxes go down at some point (${cum.join(', ')}); one is probably misread.`);
    periods = { points, teamFouls: [0, 1, 2, 3, 4].map(i => Math.min(TEAM_FOUL_BOXES, z(scan.teamFoulsByPeriod[i]))) };
  } else {
    notes.push(`${who}: not every period score box was read, so period numbers were left out.`);
  }

  const totals: TeamTotals = {
    fg2: players.reduce((s, l) => s + l.fg2, 0), fg3: players.reduce((s, l) => s + l.fg3, 0),
    fta: players.reduce((s, l) => s + l.fta, 0), ftm: players.reduce((s, l) => s + l.ftm, 0),
    fouls: players.reduce((s, l) => s + l.fouls, 0), techs: players.reduce((s, l) => s + l.techs, 0),
  };
  const t = scan.teamTotals;
  for (const k of ['fg2', 'fg3', 'fta', 'ftm'] as const) {
    if (t[k] !== null && t[k] !== totals[k]) notes.push(`${who}: TEAM TOTALS ${k.toUpperCase()} is written as ${t[k]}, but the player rows add up to ${totals[k]}.`);
  }
  return { side: { score, players, totals, ...(periods ? { periods } : {}) }, notes };
}

// ------------------------------------------------------------------ older 4-quarter book

const PERIOD_LABEL: Record<typeof OLDER_PERIOD_KEYS[number], string> = { p1: 'P1', p2: 'P2', p3: 'P3', p4: 'P4', p5: 'P5', ot: 'OT' };

/**
 * The older book: points come from the marks in the period columns (2, 3,
 * filled dot = made free throw, circled X = missed), not the scoring summary,
 * which is usually blank there. Periods played = strokes through the QUARTERS
 * PLAYED boxes (the 2Q box holds periods 2 and 3). Nothing is silently fixed:
 * unread cells become 0 and are listed, and every written total that disagrees
 * with the marks is noted.
 */
export function sideFromOlderScan(scan: OlderPageScan, who: 'Our team' | 'Opponent'): { side: DraftSide; notes: string[] } {
  const notes: string[] = scan.warnings.map(w => `${who}: ${w}`);
  if (!scan.secondQuarterSplit) notes.push(`${who}: no line splits the 2ND QTR column, so all of its marks were put in period 2. Check periods 2 and 3.`);
  const periodPoints = OLDER_PERIOD_KEYS.map(() => 0);
  const players: PlayerLine[] = [];
  for (const p of scan.players) {
    const jersey = (p.jersey ?? '').replace(/\D/g, '');
    if (!jersey) { notes.push(`${who}: a player row with no readable jersey number was skipped.`); continue; }
    const unread: string[] = [];
    let fg2 = 0, fg3 = 0, ftm = 0, fta = 0;
    OLDER_PERIOD_KEYS.forEach((k, i) => {
      const c = p.periods[k];
      if (c.twos === null || c.threes === null || c.ftMade === null || c.ftMissed === null) unread.push(PERIOD_LABEL[k]);
      const t = z(c.twos), th = z(c.threes), m = z(c.ftMade), x = z(c.ftMissed);
      fg2 += t; fg3 += th; ftm += m; fta += m + x;
      periodPoints[i] += t * 2 + th * 3 + m;
    });
    if (unread.length) notes.push(`${who} #${jersey}: could not read every mark in ${unread.join(', ')}; unread marks set to 0.`);
    if (p.personalFouls === null) notes.push(`${who} #${jersey}: could not read personal fouls; set to 0.`);
    const q = p.quartersPlayed;
    if (q.q1 === null || q.q2 === null || q.q3 === null || q.q4 === null) notes.push(`${who} #${jersey}: could not read every QUARTERS PLAYED box; periods played counts only the strokes read.`);
    const periodsPlayed = z(q.q1) + z(q.q2) + z(q.q3) + z(q.q4);
    const line: PlayerLine = { jersey, periods: Math.min(5, periodsPlayed), fouls: z(p.personalFouls), techs: z(p.technicals), fg2, fg3, fta, ftm };
    if (p.writtenPoints !== null && p.writtenPoints !== linePoints(line)) {
      notes.push(`${who} #${jersey}: TP is written as ${p.writtenPoints}, but the marks in the period columns make ${linePoints(line)}.`);
    }
    const s = p.summary;
    const fromMarks = { fg2, fg3, fta, ftm };
    for (const k of ['fg2', 'fg3', 'fta', 'ftm'] as const) {
      if (s[k] !== null && s[k] !== fromMarks[k]) notes.push(`${who} #${jersey}: the scoring summary says ${k.toUpperCase()} ${s[k]}, but the period marks make ${fromMarks[k]}.`);
    }
    players.push(line);
  }

  const lineSum = players.reduce((s, l) => s + linePoints(l), 0);
  const score = scan.finalScore ?? scan.runningScore ?? scan.teamTotalPoints ?? lineSum;
  if (scan.finalScore === null) notes.push(`${who}: FINAL SCORE box not read; using ${score}.`);
  if (scan.runningScore !== null && scan.finalScore !== null && scan.runningScore !== scan.finalScore) {
    notes.push(`${who}: running score reaches ${scan.runningScore}, but FINAL SCORE says ${scan.finalScore}.`);
  }
  if (scan.teamTotalPoints !== null && scan.teamTotalPoints !== lineSum) {
    notes.push(`${who}: TEAM TOTALS TP is written as ${scan.teamTotalPoints}, but the period marks make ${lineSum}.`);
  }

  const teamFouls = scan.teamFoulsByPeriod.slice(0, 5).map((v, i) => Math.min(i < 4 ? 5 : TEAM_FOUL_BOXES, z(v)));
  if (scan.teamFoulsByPeriod[4] === null) notes.push(`${who}: no 5th-period team-foul tally found at the bottom of the page; set to 0.`);
  scan.teamFoulsByPeriod.slice(0, 4).forEach((v, i) => { if (v === null) notes.push(`${who}: team fouls for period ${i + 1} not read; set to 0.`); });
  // Overtime appears only when the OVERTIME column has marks; its team fouls aren't on this sheet, so 0.
  const overtime = periodPoints[5] > 0;
  const periods: PeriodLine = { points: overtime ? periodPoints : periodPoints.slice(0, 5), teamFouls: overtime ? [...teamFouls, 0] : teamFouls };

  const totals: TeamTotals = {
    fg2: players.reduce((s, l) => s + l.fg2, 0), fg3: players.reduce((s, l) => s + l.fg3, 0),
    fta: players.reduce((s, l) => s + l.fta, 0), ftm: players.reduce((s, l) => s + l.ftm, 0),
    fouls: players.reduce((s, l) => s + l.fouls, 0), techs: players.reduce((s, l) => s + l.techs, 0),
  };
  return { side: { score, players, totals, periods }, notes };
}

/** Either book's scan, as one team's draft numbers plus notes. */
export function sideFromResult(result: ScanResult, who: 'Our team' | 'Opponent'): { side: DraftSide; notes: string[] } {
  return result.layout === 'older' ? sideFromOlderScan(result.scan, who) : sideFromScan(result.scan, who);
}
