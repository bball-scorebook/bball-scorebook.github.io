// Box score and team stats from the action tracker's rallies (NCAA/NFHS-style definitions, agreed with
// Ben 2026-12-08). Pure (see AGENTS.md); tested in tests/track.test.ts.

import {
  blockIndex, firstBallAttack, freeBalls, isBhe, killIndex, otherTeam, passGrade, serveAce,
  type Team, type TrackMatch, type TrackPoint,
} from './track.ts';

export interface Line {
  ta: number; k: number; e: number; // attacks, kills, attack errors
  a: number; // assists
  sa: number; se: number; srv: number; // aces, serve errors, serves
  r: number; re: number; g1: number; good: number; perf: number; gsum: number; gn: number; // receptions, errors, grade 1, good (2+), perfect, graded sum/count
  d: number; // digs
  bs: number; ba: number; blk: number; // solo blocks, block assists, block touches
  bhe: number;
}
export const newLine = (): Line => ({ ta: 0, k: 0, e: 0, a: 0, sa: 0, se: 0, srv: 0, r: 0, re: 0, g1: 0, good: 0, perf: 0, gsum: 0, gn: 0, d: 0, bs: 0, ba: 0, blk: 0, bhe: 0 });
const add = (t: Line, s: Line) => { for (const k of Object.keys(t) as (keyof Line)[]) t[k] += s[k]; };

/** Hitting percentage, (K - E) / TA, written like .250 or -.100. */
export function hitPct(l: Pick<Line, 'k' | 'e' | 'ta'>): string {
  if (!l.ta) return '–';
  const v = (l.k - l.e) / l.ta;
  return (v < 0 ? '-' : '') + Math.abs(v).toFixed(3).replace(/^0/, '');
}

export interface TeamTotals {
  pts: number; soW: number; soN: number; psW: number; psN: number;
  fbN: number; fbK: number; trK: number; // first-ball attacks and kills, transition kills
  free: number; // free balls sent over
  ref: number; // referee calls against (overlap, four hits, back row, other)
  rot: { srvW: number; srvL: number; rcvW: number; rcvL: number }[]; // ours by rotation I-VI
}
const newTotals = (): TeamTotals => ({ pts: 0, soW: 0, soN: 0, psW: 0, psN: 0, fbN: 0, fbK: 0, trK: 0, free: 0, ref: 0,
  rot: Array.from({ length: 6 }, () => ({ srvW: 0, srvL: 0, rcvW: 0, rcvL: 0 })) });

export interface TrackStats {
  /** Our players by jersey number. */
  players: Record<string, Line>;
  /** Team lines; `us` includes reception errors charged to the team (between two players). */
  line: Record<Team, Line>;
  team: Record<Team, TeamTotals>;
  /** Matches counted, and how many had PERFECT grading on (pass ratings use only those). */
  matches: number;
  graded: number;
}

/** Stats for one or more tracked matches. Pass ratings (0-3) only count matches with PERFECT grading on. */
export function trackStats(matches: Pick<TrackMatch, 'gradePerfect' | 'sets'>[]): TrackStats {
  const R: TrackStats = { players: {}, line: { us: newLine(), them: newLine() }, team: { us: newTotals(), them: newTotals() }, matches: matches.length, graded: 0 };
  for (const m of matches) {
    if (m.gradePerfect) R.graded++;
    for (const s of m.sets) for (const e of s.events) if (e.t === 'pt') point(R, e, m.gradePerfect);
  }
  const sum = newLine();
  Object.values(R.players).forEach(l => add(sum, l));
  // Team-only entries (a reception error between two players) were added to line.us directly.
  add(R.line.us, sum);
  return R;
}

function point(R: TrackStats, p: TrackPoint, graded: boolean) {
  const P = (n: string) => R.players[n] ?? (R.players[n] = newLine());
  const L = (t: Team, n?: string): Line => (t === 'us' ? (n && n !== 'team' ? P(n) : R.line.us) : R.line.them);
  const r = p.rally, rcv = otherTeam(p.srv);
  // Serve
  const server = p.srv === 'us' ? p.on[0] : undefined, sl = L(p.srv, server);
  // No serve was made on a penalty point or most referee calls; an out-of-turn serve is the scheduled server's error,
  // and the serving team overlapping is a team serve error.
  const served = p.end !== 'ref' || p.ref === 'order' || (p.ref === 'overlap' ? p.by !== p.srv : p.rally.some(c => c.hit === 'serve'));
  if (served) sl.srv++;
  if (p.end === 'serr' || (p.end === 'ref' && p.ref === 'order')) sl.se++;
  if (p.end === 'ref' && p.ref === 'overlap' && p.by === p.srv) L(p.srv, 'team').se++;
  if (p.end === 'ref' && p.by && p.ref !== 'penalty' && p.ref !== 'order') R.team[p.by].ref++;
  const ace = serveAce(p);
  if (ace.ace) sl.sa++;
  // Reception
  const g = passGrade(p);
  if (g) {
    const rl = L(g.team, g.num);
    rl.r++;
    if (g.grade === 0) rl.re++; else if (g.grade === 1) rl.g1++; else rl.good++;
    if (g.grade === 3) rl.perf++;
    if (graded && g.team === 'us') { rl.gsum += g.grade; rl.gn++; }
  }
  // Attacks, kills, errors, assists
  const ki = killIndex(p), bi = blockIndex(p);
  r.forEach((c, j) => {
    if (c.hit === 'attack') {
      const l = L(c.team, c.num);
      l.ta++;
      const lost = p.win !== c.team;
      const last = j === r.length - 1 && (p.end === 'dead' || p.end === 'land');
      const stuffed = bi === j + 1 && r[j + 1].team !== c.team;
      if (lost && (last || stuffed)) l.e++;
    }
    if (c.hit === 'block') { L(c.team, c.num).blk++; c.with?.forEach(n => L(c.team, n).blk++); }
    // Dig: first contact after the other team's attack (past our own block touch), not a block, kept in play
    if (c.hit !== 'block') {
      let q = j - 1;
      while (q >= 0 && r[q].team === c.team && r[q].hit === 'block') q--;
      if (q >= 0 && r[q].team !== c.team && r[q].hit === 'attack' && (j < r.length - 1 || p.win === c.team)) L(c.team, c.num).d++;
    }
  });
  if (ki >= 0) {
    const kc = r[ki];
    L(kc.team, kc.num).k++;
    const pv = r[ki - 1];
    if (pv && pv.team === kc.team && pv.hit !== 'block' && pv.hit !== 'serve' && (kc.team !== 'us' || pv.num !== kc.num)) L(pv.team, pv.num).a++;
  }
  if (bi >= 0) {
    const bc = r[bi];
    if (bc.with?.length) { L(bc.team, bc.num).ba++; bc.with.forEach(n => L(bc.team, n).ba++); }
    else L(bc.team, bc.num).bs++;
  }
  if (isBhe(p) && p.by) L(p.by, p.num).bhe++;
  // Team totals
  for (const t of ['us', 'them'] as Team[]) {
    const T = R.team[t], won = p.win === t;
    if (won) T.pts++;
    if (p.srv === t) { T.psN++; if (won) T.psW++; } else { T.soN++; if (won) T.soW++; }
    T.free += freeBalls(p).filter(j => r[j].team === t).length;
  }
  const fb = firstBallAttack(p), F = R.team[rcv];
  if (fb >= 0) { F.fbN++; if (fb === ki) F.fbK++; }
  if (ki >= 0 && ki !== fb) R.team[r[ki].team].trK++;
  const rot = R.team.us.rot[p.rot];
  if (p.srv === 'us') { if (p.win === 'us') rot.srvW++; else rot.srvL++; }
  else if (p.win === 'us') rot.rcvW++; else rot.rcvL++;
}

/** Percent with no decimals, or '–' when nothing to count. */
export const pctOf = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : '–');
/** Average pass rating, two decimals. */
export const rating = (l: Pick<Line, 'gsum' | 'gn'>) => (l.gn ? (l.gsum / l.gn).toFixed(2) : '–');
