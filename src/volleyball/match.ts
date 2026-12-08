// Volleyball match model: rally scoring, built from the scorer's button presses.
// Pure: no React, browser, network or database code. Ported from the prototype
// artifact "Volleyball Live Scorebook" (2026-12-04). Players are jersey numbers only.

import { trackRecord, type TrackRecord } from './track.ts';

export type Side = 'home' | 'away';
export const SIDES: readonly Side[] = ['home', 'away'];
export const other = (t: Side): Side => (t === 'home' ? 'away' : 'home');
export const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI'] as const;

export type PenaltyCode = 'Y' | 'R' | 'DQ' | 'DY' | 'DR' | 'IR';
export const PENALTIES: Record<PenaltyCode, { label: string; point: boolean; code: string }> = {
  Y: { label: 'Yellow card', point: false, code: 'Y' },
  R: { label: 'Red card', point: true, code: 'R' },
  DQ: { label: 'Disqualification', point: true, code: 'DQ' },
  DY: { label: 'Delay: warning', point: false, code: 'Delay Y' },
  DR: { label: 'Delay: penalty', point: true, code: 'Delay R' },
  IR: { label: 'Improper request', point: false, code: 'IR' },
};

export type MatchEvent =
  | { t: 'rally'; winner: Side; kind: 'n' | 'ace' | 'serr' | 'rot'; served?: string } // rot: served out of order, point to the other team
  | { t: 'to'; team: Side }
  | { t: 'sub'; team: Side; pos: number; inN: string }
  | { t: 'pen'; team: Side; code: PenaltyCode; player: string }; // player: jersey, 'coach' or ''

/** A typed comment, stamped with the score (and event count) when it was entered. */
export interface Note { txt: string; at: number; sc: Record<Side, number> }

export interface VbSet {
  lineup: Record<Side, string[]>; // six jerseys in serving order I-VI
  first: Side | null;
  toss?: { winner: Side; choice: 'serve' | 'receive' | null };
  events: MatchEvent[];
  notes: Note[];
  started: boolean;
  done: boolean;
}

export interface Rules {
  bestOf: number; // number of sets (3 or 5); with `all` every set is played
  all: boolean;
  pts: number; capPts: number; // 0 = no cap
  dec: number; capDec: number;
  tos: number; subs: number;
}

/** COMSAC middle school (Ben, 2026-12-04): all 3 sets, 25/25/15, win by 2, capped at 28/28/18. */
export const LEAGUE_RULES: Rules = { bestOf: 3, all: true, pts: 25, capPts: 28, dec: 15, capDec: 18, tos: 2, subs: 18 };

export interface Match {
  our: Side;
  names: Record<Side, string>;
  swap?: boolean;
  /** Button colours per team, laptop only (not saved to the website). */
  colors?: Record<Side, string>;
  rules: Rules;
  sets: VbSet[];
  done: boolean;
  /** The action tracker's rallies, sent over the link (Ben, 2026-12-08); saved with the match. */
  track?: TrackRecord;
}

export const isJersey = (n: string) => /^\d{1,2}$/.test(n);
export const sides = (m: Pick<Match, 'our' | 'swap'>): [Side, Side] => {
  const r = m.our, l = other(r);
  return m.swap ? [r, l] : [l, r]; // our team on the right unless swapped (Ben)
};
export const deciding = (m: Match, i: number) => m.rules.bestOf > 1 && i === m.rules.bestOf - 1;
export const target = (m: Match, i: number) => (deciding(m, i) ? m.rules.dec : m.rules.pts);
export const cap = (m: Match, i: number) => (deciding(m, i) ? m.rules.capDec : m.rules.capPts) || 0;
export const needed = (m: Match) => Math.ceil(m.rules.bestOf / 2);

/** Sub colours per serving position: 1st different player red, 2nd blue, 3rd+ green (Ben). */
export const SUB_COLORS = ['red', 'blue', 'green'] as const;
export type SubColor = (typeof SUB_COLORS)[number] | '';

export type SheetMark =
  | { k: 'pt'; n: number; ace: boolean; so: boolean; pen: boolean; ei: number; col: SubColor }
  | { k: 'loss'; pen: boolean; serr: boolean; ei: number; col: SubColor }
  | { k: 'T' | 'TX'; ei: number; col: SubColor }
  | { k: 'S' | 'SX'; inN: string; out: string; ei: number }; // S/SX always black (Ben)

export interface Rally {
  srv: Side; pos: number; num: string; w: Side; kind: 'n' | 'ace' | 'serr' | 'rot' | 'pen'; pen: boolean; term: number;
  rot: Record<Side, number>; on: Record<Side, string[]>; sb: Record<Side, number>;
}

export interface SetState {
  score: Record<Side, number>;
  serving: Side;
  ridx: Record<Side, number>;
  rows: Record<Side, SheetMark[][]>;
  points: Record<Side, { so: boolean; ei: number }[]>;
  timeouts: Record<Side, { score: Record<Side, number>; ei: number }[]>;
  subs: Record<Side, number>;
  players: Record<Side, { num: string; col: SubColor; at: Record<Side, number> | null }[][]>;
  played: Record<Side, Record<string, number>>;
  penalties: { ei: number; team: Side; code: PenaltyCode; player: string; score: Record<Side, number> }[];
  faults: { ei: number; team: Side; should: string; served: string; score: Record<Side, number> }[]; // out-of-order serves
  terms: number; // service terms started so far (the first serve counts as term 0)
  rallies: Rally[];
  subLog: { team: Side; pos: number; inN: string; out: string; score: Record<Side, number> }[];
  over: boolean;
  winner: Side | null;
}

/** Replays one set's events into everything the sheet and the stats need. */
export function playSet(m: Match, i: number): SetState {
  const s = m.sets[i];
  if (!s.first) throw new Error(`set ${i + 1} has no first server`);
  const d: SetState = {
    score: { home: 0, away: 0 }, serving: s.first, ridx: { home: 0, away: 0 },
    rows: { home: ROMAN.map(() => []), away: ROMAN.map(() => []) },
    points: { home: [], away: [] }, timeouts: { home: [], away: [] }, subs: { home: 0, away: 0 },
    players: { home: s.lineup.home.map(n => [{ num: n, col: '', at: null }]), away: s.lineup.away.map(n => [{ num: n, col: '', at: null }]) },
    played: { home: {}, away: {} }, penalties: [], faults: [], terms: 0, rallies: [], subLog: [], over: false, winner: null,
  };
  const posSubs: Record<Side, string[][]> = { home: ROMAN.map(() => []), away: ROMAN.map(() => []) };
  for (const t of SIDES) s.lineup[t].forEach((n, p) => { d.played[t][n] = p; });
  const court = (t: Side) => d.players[t].map(c => c[c.length - 1].num);
  const occ = (t: Side, p: number) => { const c = d.players[t][p]; return c[c.length - 1].col; };
  let term = 0;
  s.events.forEach((e, ei) => {
    if (e.t === 'pen') {
      d.penalties.push({ ei, team: e.team, code: e.code, player: e.player, score: { ...d.score } });
      if (!PENALTIES[e.code].point) return;
    }
    if (e.t === 'rally' || e.t === 'pen') {
      const w = e.t === 'rally' ? e.winner : other(e.team), pen = e.t === 'pen', srv = d.serving;
      if (e.t === 'rally' && e.kind === 'rot') d.faults.push({ ei, team: srv, should: court(srv)[d.ridx[srv]], served: e.served ?? '', score: { ...d.score } });
      d.rallies.push({ srv, pos: d.ridx[srv], num: court(srv)[d.ridx[srv]], w, kind: e.t === 'pen' ? 'pen' : e.kind, pen, term,
        rot: { ...d.ridx }, on: { home: court('home'), away: court('away') }, sb: { ...d.score } });
      if (w === srv) {
        d.score[w]++;
        d.rows[w][d.ridx[w]].push({ k: 'pt', n: d.score[w], ace: e.t === 'rally' && e.kind === 'ace', so: false, pen, ei, col: occ(w, d.ridx[w]) });
        d.points[w].push({ so: false, ei });
      } else {
        d.rows[srv][d.ridx[srv]].push({ k: 'loss', pen, serr: e.t === 'rally' && e.kind === 'serr', ei, col: occ(srv, d.ridx[srv]) });
        d.ridx[srv] = (d.ridx[srv] + 1) % 6;
        d.score[w]++;
        d.rows[w][d.ridx[w]].push({ k: 'pt', n: d.score[w], ace: false, so: true, pen, ei, col: '' }); // sideout point: the next server hasn't served yet, so black (Ben)
        d.points[w].push({ so: true, ei });
        d.serving = w; term++; d.terms = term;
      }
    } else if (e.t === 'to') {
      d.timeouts[e.team].push({ score: { ...d.score }, ei });
      d.rows[d.serving][d.ridx[d.serving]].push({ k: e.team === d.serving ? 'T' : 'TX', ei, col: occ(d.serving, d.ridx[d.serving]) });
    } else {
      const col = d.players[e.team][e.pos], out = col[col.length - 1].num;
      let c: SubColor = '';
      if (e.inN !== col[0].num) {
        const ps = posSubs[e.team][e.pos];
        let k = ps.indexOf(e.inN);
        if (k < 0) { ps.push(e.inN); k = ps.length - 1; }
        c = SUB_COLORS[Math.min(k, SUB_COLORS.length - 1)];
      }
      col.push({ num: e.inN, col: c, at: { ...d.score } });
      if (!(e.inN in d.played[e.team])) d.played[e.team][e.inN] = e.pos;
      d.subs[e.team]++;
      d.subLog.push({ team: e.team, pos: e.pos, inN: e.inN, out, score: { ...d.score } });
      d.rows[d.serving][d.ridx[d.serving]].push({ k: e.team === d.serving ? 'S' : 'SX', inN: e.inN, out, ei });
    }
  });
  const a = d.score.home, b = d.score.away, cp = cap(m, i);
  d.over = (Math.max(a, b) >= target(m, i) && Math.abs(a - b) >= 2) || (cp > 0 && Math.max(a, b) >= cp);
  d.winner = d.over ? (a > b ? 'home' : 'away') : null;
  return d;
}

export const onCourt = (d: SetState, t: Side) => d.players[t].map(c => c[c.length - 1].num);

export function setsWon(m: Match): Record<Side, number> {
  const w = { home: 0, away: 0 };
  m.sets.forEach((s, i) => { if (s.done) { const win = playSet(m, i).winner; if (win) w[win]++; } });
  return w;
}

/** Whether the match is over after set i ends. */
export function matchOverAfter(m: Match, i: number): boolean {
  const w = setsWon(m);
  return (!m.rules.all && (w.home >= needed(m) || w.away >= needed(m))) || i + 1 >= m.rules.bestOf;
}

/**
 * Who serves first in the next set, or null when a coin toss decides.
 * Sets alternate; in the deciding set a tie means a toss, otherwise the team
 * that is behind (lost sets 1 and 2 in the league format) serves first (Ben).
 */
export function nextFirstServe(m: Match, finished: number): Side | null {
  const next = finished + 1;
  if (deciding(m, next)) {
    const w = setsWon(m);
    if (w.home === w.away) return null;
    return w.home < w.away ? 'home' : 'away';
  }
  const f = m.sets[finished].first;
  return f ? other(f) : null;
}

/** Comment line for one set: penalty notes and typed notes in time order, scores left team first. */
export function commentLine(m: Match, i: number): string {
  const d = playSet(m, i), [L, R] = sides(m), s = m.sets[i];
  const items: { pos: number; txt: string }[] = d.penalties.map(p => {
    const who = p.player ? (p.player === 'coach' ? ' Coach' : ` #${p.player}`) : '';
    return { pos: p.ei, txt: `${PENALTIES[p.code].code}${who} ${m.names[p.team]} (${p.score[L]}-${p.score[R]})` };
  });
  d.faults.forEach(f => items.push({ pos: f.ei, txt: `Served out of order: ${f.served ? `#${f.served}` : 'a teammate'} served for #${f.should}, ${m.names[f.team]}; point to ${m.names[other(f.team)]} (${f.score[L]}-${f.score[R]})` }));
  s.notes.forEach((n, j) => items.push({ pos: n.at - 0.5 + j * 1e-3, txt: `${n.txt} (${n.sc[L]}-${n.sc[R]})` }));
  return items.sort((a, b) => a.pos - b.pos).map(x => x.txt).join('; ');
}

/**
 * Problems with a substitution before it is recorded. `block`: impossible (not a jersey, already on the court).
 * `illegal`: against the rules (NFHS): the 19th sub, a player entering a different serving position than the one
 * they played earlier in the set, or a player disqualified earlier in the match. The scorer still decides, because
 * the referee may allow it.
 */
export function checkSub(m: Match, i: number, team: Side, pos: number, inN: string): { block?: string; illegal: string[]; why: string[] } {
  const d = playSet(m, i), court = onCourt(d, team), illegal: string[] = [], why: string[] = [];
  if (!isJersey(inN)) return { block: 'Use the uniform number (1 or 2 digits).', illegal, why };
  const at = court.indexOf(inN);
  if (at === pos) return { block: `#${inN} is already in position ${ROMAN[at]}.`, illegal, why };
  if (at >= 0) return { block: `#${inN} is on the court in position ${ROMAN[at]}.`, illegal, why };
  if (d.subs[team] >= m.rules.subs) {
    illegal.push(`This would be substitution ${d.subs[team] + 1}; the limit is ${m.rules.subs} per set.`);
    why.push(`sub ${d.subs[team] + 1} of ${m.rules.subs}`);
  }
  const pp = d.played[team][inN];
  if (pp != null && pp !== pos) {
    illegal.push(`#${inN} already played position ${ROMAN[pp]} this set, so #${inN} can only come back in at ${ROMAN[pp]}.`);
    why.push(`#${inN} played ${ROMAN[pp]}`);
  }
  const dq = m.sets.slice(0, i + 1).findIndex(s => s.events.some(e => e.t === 'pen' && e.team === team && e.code === 'DQ' && e.player === inN));
  if (dq >= 0) { illegal.push(`#${inN} was disqualified in set ${dq + 1}.`); why.push(`#${inN} disqualified`); }
  return { illegal, why };
}

/** The unnecessary-delay card a team gets now: a warning for its first delay in this set, a penalty (point) after that. */
export function nextDelay(m: Match, i: number, team: Side): 'DY' | 'DR' {
  return m.sets[i].events.some(e => e.t === 'pen' && e.team === team && (e.code === 'DY' || e.code === 'DR')) ? 'DR' : 'DY';
}

/** Short description of a substitution for comments: "#8 for #7 at IV". */
export function subText(m: Match, i: number, team: Side, pos: number, inN: string): string {
  return `#${inN} for #${onCourt(playSet(m, i), team)[pos]} at ${ROMAN[pos]}`;
}

/** The record saved to scorebook.vb_matches (only the keys the database allows). */
export function matchRecord(m: Match, meta: { start?: string; end?: string; scorer?: string; site?: string }) {
  return {
    version: 1, our: m.our, names: { home: m.names.home.slice(0, 80), away: m.names.away.slice(0, 80) }, swap: !!m.swap,
    rules: { ...m.rules },
    ...(meta.start ? { start: meta.start.slice(0, 60) } : {}), ...(meta.end ? { end: meta.end.slice(0, 60) } : {}),
    ...(meta.scorer ? { scorer: meta.scorer.slice(0, 60) } : {}), ...(meta.site ? { site: meta.site.slice(0, 60) } : {}),
    sets: m.sets.filter(s => s.started).map(s => ({
      lineup: { home: [...s.lineup.home], away: [...s.lineup.away] }, first: s.first,
      ...(s.toss ? { toss: { winner: s.toss.winner, choice: s.toss.choice } } : {}),
      events: s.events.map(e => ({ ...e })), notes: s.notes.map(n => ({ txt: n.txt.slice(0, 200), at: n.at, sc: { home: n.sc.home, away: n.sc.away } })),
      started: s.started, done: s.done,
    })),
    ...(m.track ? { track: trackRecord({ gradePerfect: m.track.graded, sets: m.track.sets }) } : {}),
  };
}

/** Whether the current server's position is serving for the first time this set (so a wrong lineup could still be a recording error). */
export function firstTurnForPosition(d: SetState, team: Side): boolean {
  const pos = d.ridx[team];
  return !d.rallies.some(r => r.srv === team && r.pos === pos && r.term !== d.terms);
}

/** Who should serve now: the serving team, its position and uniform number. */
export function scheduledServer(d: SetState): { team: Side; pos: number; num: string } {
  return { team: d.serving, pos: d.ridx[d.serving], num: onCourt(d, d.serving)[d.ridx[d.serving]] };
}
