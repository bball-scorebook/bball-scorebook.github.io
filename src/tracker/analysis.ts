// What the coaches see from the action tracker (Ben, 2026-12-10): possessions, minutes, plus/minus, lineups, where
// points came from, efficiency, shot zones — all worked out from the taps already recorded, no new taps.
// Pure: no React, browser or network code. Players are jersey numbers only.
import { rulesFor, trackPeriodMinutes, type RuleProfile } from '../rules/profiles.ts';
import { boxScore, jsort, replay, type Phase, type Shot, type Team, type TrackRecord, type TrackState } from './track.ts';

/** Minutes in a period (1 = the first) under the game's rules (COMSAC when none are given: periods 1-3 4:00, 4-5 6:00, overtime 3:00). */
export const periodMinutes = (per: number, rules: RuleProfile = rulesFor()) => trackPeriodMinutes(rules, per);

/** A transition basket: made within this long after a live-ball gain (rebound, steal, loose ball). */
export const TRANSITION_MS = 6000;

/** How a possession started. */
export type Start = 'tip' | 'their_to' | 'our_to' | 'dreb' | 'loose' | 'after_score' | 'held' | 'period' | 'out' | 'other';
export interface Possession {
  team: Team; per: number; start: Start; startAt?: number; endAt?: number;
  /** Our five on the floor when it started (sorted). */
  five: string[];
  pts: number;
  /** Points scored after an offensive rebound in this possession (second-chance). */
  second: number;
  /** Points from a basket made within TRANSITION_MS of a live-ball gain. */
  fast: number;
  orebs: number;
  /** How it ended for the team that had it. */
  end?: 'score' | 'miss' | 'to' | 'period' | 'held' | 'other';
}

export type Zone = 'paint' | 'mid' | 'corner3' | 'arc3';
export const ZONES: [Zone, string][] = [['paint', 'Paint'], ['mid', 'Mid-range'], ['corner3', 'Corner 3'], ['arc3', 'Above-the-break 3']];
/** Court units: 10 = 1 ft, basket at (250, 52.5); the lane is 12 ft wide and 19 ft deep. */
export function zoneOf(s: Pick<Shot, 'x' | 'y' | 'v'>): Zone | null {
  if (s.x == null || s.y == null) return null;
  if (s.v === 3) return s.y <= 140 ? 'corner3' : 'arc3';
  return s.x >= 190 && s.x <= 310 && s.y <= 190 ? 'paint' : 'mid';
}

export interface PlayerAdv {
  j: string;
  /** Minutes on the floor, estimated: share of each period's tapped time × the period's length. */
  min: number | null;
  pm: number;
  touches: number; holdMs: number;
}
export interface LineupRow { five: string[]; ms: number; pf: number; pa: number; possFor: number; possAgainst: number }
export interface TeamAdv {
  possUs: number; possThem: number; ptsUs: number; ptsThem: number;
  /** Our points from possessions that started with their turnover, and theirs from ours. */
  offTO: Record<Team, number>;
  second: Record<Team, number>; fast: Record<Team, number>; paint: number;
  tos: number; orebs: number; theirDreb: number;
}
export interface GameAnalysis {
  possessions: Possession[]; players: Record<string, PlayerAdv>; lineups: LineupRow[]; team: TeamAdv;
  shots: Shot[];
  /** Their scoring in the tracker's order, with the jersey from the scorebook where it lines up. */
  theirScoring: { per: number; pts: number; j: string | null; start: Start }[];
  /** The tracker's final state (box score etc. come from it). */
  st: TrackState;
}

/** The scorebook's opponent scoring marks, in order (from the saved sheet's marks). */
export interface BookScore { per: number; pts: number; j: string | null }

const ballTeam = (ph: Phase): Team | null => (ph === 'ours' || ph === 'loose' || ph === 'shot' || ph === 'ft' || ph === 'needIn') ? 'us' : ph === 'theirs' ? 'them' : null;

export function analyzeGame(rec: TrackRecord, bookThem: BookScore[] = [], rules: RuleProfile = rulesFor()): GameAnalysis {
  const poss: Possession[] = [];
  let cur: Possession | null = null, liveGainAt: number | null = null, sawOreb = false;
  const pm: Record<string, number> = {};
  const onMs: Record<string, number> = {}, perMs: Record<number, number> = {}, onPerMs: Record<string, Record<number, number>> = {};
  const lineups = new Map<string, LineupRow>();
  const lineup = (five: string[]) => { const k = five.join(' '); let r = lineups.get(k); if (!r) lineups.set(k, r = { five, ms: 0, pf: 0, pa: 0, possFor: 0, possAgainst: 0 }); return r; };
  const madeFive = new Map<number, string[]>();
  const theirScoring: GameAnalysis['theirScoring'] = [];
  let lastAt: number | null = null, lastPhase: Phase = 'pregame', lastActive: string[] = [], lastPer = 1;
  const end = (how: Possession['end'], at?: number) => { if (cur) { cur.end ??= how; if (at) cur.endAt = at; } cur = null; };

  const st = replay({ events: rec.events, roster: rec.roster, us: rec.us, them: rec.them, rules }, [], ({ e, before, st: s }) => {
    // Time on the floor: the stretch since the last tap goes to the five who were on then (periods with play only).
    if (e.at && lastAt && lastPhase !== 'pregame') {
      const dt = Math.min(e.at - lastAt, 60000);
      perMs[lastPer] = (perMs[lastPer] ?? 0) + dt;
      for (const j of lastActive) { onMs[j] = (onMs[j] ?? 0) + dt; (onPerMs[j] ??= {})[lastPer] = (onPerMs[j][lastPer] ?? 0) + dt; }
      lineup([...lastActive].sort(jsort)).ms += dt;
    }
    if (e.at) lastAt = e.at;
    const five = [...s.active].sort(jsort);
    // Scoring: plus/minus for the five on the floor; possession points.
    if (e.t === 'make') {
      // The basket just made: the newest made item that has no five yet.
      const item = [...s.shots, ...s.fts].filter(x => x.made && !x.added && !madeFive.has(x.id)).at(-1);
      if (item) {
        madeFive.set(item.id, before.active.length ? [...before.active] : five);
        if (cur?.team === 'us') {
          cur.pts += item.v;
          if (sawOreb) cur.second += item.v;
          if (item.v > 1 && liveGainAt && e.at && e.at - liveGainAt <= TRANSITION_MS) cur.fast += item.v;
        }
      }
    }
    if (e.t === 'opp') {
      for (const j of before.active) pm[j] = (pm[j] ?? 0) - e.pts;
      lineup([...before.active].sort(jsort)).pa += e.pts;
      if (cur?.team !== 'them') { end('other', e.at); cur = { team: 'them', per: before.period, start: 'other', startAt: e.at, five: [...before.active].sort(jsort), pts: 0, second: 0, fast: 0, orebs: 0 }; poss.push(cur); lineup(cur.five).possAgainst++; }
      cur.pts += e.pts;
      theirScoring.push({ per: before.period, pts: e.pts, j: null, start: cur.start });
    }
    if (e.t === 'miss' && e.reb && /^\d/.test(e.reb)) { sawOreb = true; if (cur) cur.orebs++; }
    if (e.t === 'end') { end('period', e.at); liveGainAt = null; }
    // Their and-one (our foul right after their basket): the free throw is part of the possession they just scored on.
    // Drop the empty possession of ours that their basket opened, and reopen theirs.
    if (e.t === 'weFoul' && s.theirFT > 0 && cur?.team === 'us' && cur.pts === 0 && poss.at(-2)?.team === 'them') {
      poss.pop(); lineup(cur.five).possFor--;
      cur = poss.at(-1)!; delete cur.end; delete cur.endAt;
    }
    // Possession changes: when the team with the ball changes (a loose ball after a block belongs to nobody yet).
    const now = ballTeam(s.phase);
    if (now && (!cur || cur.team !== now)) {
      const endHow: Possession['end'] = e.t === 'make' || e.t === 'opp' || e.t === 'ftRim' ? 'score' : e.t === 'to' ? 'to' : e.t === 'held' ? 'held' : e.t === 'miss' || e.t === 'dbRec' ? 'miss' : 'other';
      if (cur) end(endHow, e.at);
      const start: Start =
        e.t === 'tipWon' || e.t === 'oppTip' ? 'tip'
        : e.t === 'to' ? 'our_to'
        : e.t === 'oppTO' || (e.t === 'def' && (e.k === 'steal' || e.k === 'charge')) ? 'their_to'
        : (e.t === 'def' && e.k === 'reb') || e.t === 'dbRec' || (e.t === 'miss' && e.reb === 'opp') ? 'dreb'
        : e.t === 'def' && e.k === 'loose' ? 'loose'
        : e.t === 'opp' || (e.t === 'make' && now === 'them') || e.t === 'ftRim' || e.t === 'ftFoot' ? 'after_score'
        : e.t === 'held' ? 'held'
        : e.t === 'oppBall' || (e.t === 'inbound' && before.phase === 'pregame') ? 'period'
        : e.t === 'dbOut' || (e.t === 'miss' && (e.reb === 'out' || e.reb === 'outUs')) ? 'out'
        : 'other';
      cur = { team: now, per: s.period, start, startAt: e.at, five, pts: 0, second: 0, fast: 0, orebs: 0 };
      poss.push(cur);
      if (now === 'us') lineup(five).possFor++; else lineup(five).possAgainst++;
      sawOreb = false;
      // A live-ball gain (not an inbound): our rebound, steal, loose ball, or the ball after a block.
      liveGainAt = now === 'us' && (start === 'dreb' || start === 'loose' || (start === 'their_to' && e.t === 'def' && e.k === 'steal')) ? e.at ?? null : null;
    }
    // (No team with the ball, e.g. loose after a block: the possession goes on until someone has it.)
    lastPhase = s.phase; lastActive = [...s.active]; lastPer = s.period;
  });
  end('period');

  // Plus/minus for our baskets uses their final values (after the end-of-period fixes); removed baskets don't count.
  for (const x of [...st.shots, ...st.fts]) {
    if (!x.made || x.void) continue;
    const five = madeFive.get(x.id);
    if (!five) continue;
    for (const j of five) pm[j] = (pm[j] ?? 0) + x.v;
    lineup([...five].sort(jsort)).pf += x.v;
  }

  // Their jerseys, lined up in order with the scorebook's scoring marks of the same value in the same period.
  const used = new Set<number>();
  for (const s of theirScoring) {
    const i = bookThem.findIndex((b, k) => !used.has(k) && b.per === s.per && b.pts === s.pts);
    if (i >= 0) { used.add(i); s.j = bookThem[i].j; }
  }

  const hasTime = Object.values(perMs).some(v => v > 0);
  const players: Record<string, PlayerAdv> = {};
  for (const j of rec.roster) {
    const min = hasTime ? Object.entries(onPerMs[j] ?? {}).reduce((a, [p, ms]) => a + (perMs[+p] ? ms / perMs[+p] * periodMinutes(+p, rules) : 0), 0) : null;
    players[j] = { j, min: min == null ? null : Math.round(min * 10) / 10, pm: pm[j] ?? 0, touches: st.time.touch[j] ?? 0, holdMs: st.time.hold[j] ?? 0 };
  }
  const us = poss.filter(p => p.team === 'us'), them = poss.filter(p => p.team === 'them');
  const sum = (ps: Possession[], f: (p: Possession) => number) => ps.reduce((a, p) => a + f(p), 0);
  const paint = st.shots.filter(s => s.made && !s.void && zoneOf(s) === 'paint').reduce((a, s) => a + s.v, 0);
  const team: TeamAdv = {
    possUs: us.length, possThem: them.length, ptsUs: sum(us, p => p.pts), ptsThem: sum(them, p => p.pts),
    offTO: { us: sum(us.filter(p => p.start === 'their_to'), p => p.pts), them: sum(them.filter(p => p.start === 'our_to'), p => p.pts) },
    second: { us: sum(us, p => p.second), them: 0 }, fast: { us: sum(us, p => p.fast), them: 0 }, paint,
    tos: Object.values(st.m).reduce((a, m) => a + m.to, 0),
    orebs: Object.values(st.m).reduce((a, m) => a + m.oreb, 0),
    theirDreb: rec.events.filter(e => e.t === 'miss' && e.reb === 'opp').length,
  };
  return { possessions: poss, players, lineups: [...lineups.values()].filter(l => l.five.length === 5), team, shots: st.shots.filter(s => !s.void), theirScoring, st };
}

/* ------------------------------------------------------------------ rates */

export const pct = (a: number, b: number) => (b ? a / b : null);
/** Effective FG%: a 3 counts one and a half makes. */
export const efg = (fgm: number, tpm: number, fga: number) => pct(fgm + 0.5 * tpm, fga);
/** True shooting %: points per shooting chance (free throws count 0.44 of a chance). */
export const ts = (pts: number, fga: number, fta: number) => pct(pts, 2 * (fga + 0.44 * fta));

/* ------------------------------------------------------------------ a season */

export interface SeasonPlayer {
  j: string; games: number; min: number; minGames: number; pm: number; touches: number; holdMs: number;
  pts: number; fgm: number; fga: number; tpm: number; tpa: number; ftm: number; fta: number;
  or: number; dr: number; ast: number; stl: number; dfl: number; blk: number; chg: number; to: number; hbF: number; hbL: number; ps: number;
  zones: Record<Zone, { m: number; a: number }>;
}
export interface SeasonTracker {
  games: number; players: SeasonPlayer[]; lineups: LineupRow[]; team: TeamAdv; shots: (Shot & { game: string })[];
}
const blankZones = (): Record<Zone, { m: number; a: number }> => ({ paint: { m: 0, a: 0 }, mid: { m: 0, a: 0 }, corner3: { m: 0, a: 0 }, arc3: { m: 0, a: 0 } });

/** Adds up the tracked games of a season. `games` = each game's id and analysis. */
export function seasonTracker(games: { id: string; a: GameAnalysis }[]): SeasonTracker {
  const P = new Map<string, SeasonPlayer>();
  const L = new Map<string, LineupRow>();
  const team: TeamAdv = { possUs: 0, possThem: 0, ptsUs: 0, ptsThem: 0, offTO: { us: 0, them: 0 }, second: { us: 0, them: 0 }, fast: { us: 0, them: 0 }, paint: 0, tos: 0, orebs: 0, theirDreb: 0 };
  const shots: (Shot & { game: string })[] = [];
  for (const { id, a } of games) {
    const box = boxScore(a.st, Object.keys(a.players));
    for (const b of box) {
      const adv = a.players[b.j];
      const playedGame = b.fga || b.fta || b.ps || b.or || b.dr || b.stl || b.to || b.pf || b.dfl || b.blk || b.chg || adv.touches || (adv.min ?? 0) > 0;
      if (!playedGame) continue;
      let p = P.get(b.j);
      if (!p) P.set(b.j, p = { j: b.j, games: 0, min: 0, minGames: 0, pm: 0, touches: 0, holdMs: 0, pts: 0, fgm: 0, fga: 0, tpm: 0, tpa: 0, ftm: 0, fta: 0, or: 0, dr: 0, ast: 0, stl: 0, dfl: 0, blk: 0, chg: 0, to: 0, hbF: 0, hbL: 0, ps: 0, zones: blankZones() });
      p.games++;
      if (adv.min != null) { p.min += adv.min; p.minGames++; }
      p.pm += adv.pm; p.touches += adv.touches; p.holdMs += adv.holdMs;
      for (const k of ['pts', 'fgm', 'fga', 'tpm', 'tpa', 'ftm', 'fta', 'or', 'dr', 'ast', 'stl', 'dfl', 'blk', 'chg', 'to', 'hbF', 'hbL', 'ps'] as const) p[k] += b[k];
    }
    for (const s of a.shots) {
      shots.push({ ...s, game: id });
      const z = zoneOf(s), p = P.get(s.j);
      if (z && p && !(s.fouled && !s.made)) { p.zones[z].a++; if (s.made) p.zones[z].m++; }
    }
    for (const l of a.lineups) {
      const k = l.five.join(' '); const r = L.get(k) ?? { five: l.five, ms: 0, pf: 0, pa: 0, possFor: 0, possAgainst: 0 };
      r.ms += l.ms; r.pf += l.pf; r.pa += l.pa; r.possFor += l.possFor; r.possAgainst += l.possAgainst; L.set(k, r);
    }
    const t = a.team;
    team.possUs += t.possUs; team.possThem += t.possThem; team.ptsUs += t.ptsUs; team.ptsThem += t.ptsThem;
    team.offTO.us += t.offTO.us; team.offTO.them += t.offTO.them; team.second.us += t.second.us; team.fast.us += t.fast.us;
    team.paint += t.paint; team.tos += t.tos; team.orebs += t.orebs; team.theirDreb += t.theirDreb;
  }
  return { games: games.length, players: [...P.values()].sort((a, b) => jsort(a.j, b.j)), lineups: [...L.values()].sort((a, b) => b.ms - a.ms), team, shots };
}

/** The scorebook's opponent scoring from a saved sheet's marks (period 0-5 → 1-6), in click order. */
export function bookThemScoring(marks: readonly { side: string; period: number; kind: string; jersey?: string; value?: number; made?: boolean }[]): BookScore[] {
  return marks.flatMap(m => {
    if (m.side !== 'them') return [];
    const pts = m.kind === 'fg' ? m.value ?? 0 : m.kind === 'ft' && m.made ? 1 : 0;
    return pts ? [{ per: m.period + 1, pts, j: m.jersey ?? null }] : [];
  });
}
