// Volleyball stats mined from the rally log. Pure (see AGENTS.md); tested in tests/volleyball.test.ts.
// Serving, playing time, +/- and team phase stats only: kills, digs, blocks and passing are not
// recorded by the scorer (a sister app may add them later, Ben 2026-12-04).

import { SIDES, other, playSet, type Match, type SetState, type Side } from './match.ts';

export interface TeamStats {
  mp: number; mw: number; ml: number; sw: number; sl: number; pf: number; pa: number;
  soW: number; soN: number; // sideout: rallies won when receiving / receiving rallies
  psW: number; psN: number; // point scoring: rallies won when serving / serving rallies
  srv: number; ace: number; err: number;
  rot: { w: number; l: number }[]; // by our next/current server I-VI
  run: number; come: number; to: number; subs: number;
}

export interface PlayerStats {
  n: string; mp: number; sp: number; ss: number;
  srv: number; won: number; ace: number; err: number; run: number; terms: number;
  pm: number; pp: number; ins: number; outs: number; forW: string[]; byW: string[]; pos: Set<number>; cards: number;
}

export const newTeamStats = (): TeamStats => ({ mp: 0, mw: 0, ml: 0, sw: 0, sl: 0, pf: 0, pa: 0, soW: 0, soN: 0, psW: 0, psN: 0,
  srv: 0, ace: 0, err: 0, rot: Array.from({ length: 6 }, () => ({ w: 0, l: 0 })), run: 0, come: 0, to: 0, subs: 0 });
export const newPlayerStats = (n: string): PlayerStats => ({ n, mp: 0, sp: 0, ss: 0, srv: 0, won: 0, ace: 0, err: 0, run: 0, terms: 0,
  pm: 0, pp: 0, ins: 0, outs: 0, forW: [], byW: [], pos: new Set(), cards: 0 });

export interface MatchStats {
  team: Record<Side, TeamStats>;
  players: Record<Side, Record<string, PlayerStats>>;
  sets: { i: number; d: SetState; done: boolean }[];
}

export function analyzeMatch(m: Match): MatchStats {
  const R: MatchStats = { team: { home: newTeamStats(), away: newTeamStats() }, players: { home: {}, away: {} }, sets: [] };
  const P = (t: Side, n: string) => R.players[t][n] ?? (R.players[t][n] = newPlayerStats(n));
  m.sets.forEach((s, i) => {
    if (!s.started || !s.events.length) return;
    const d = playSet(m, i);
    R.sets.push({ i, d, done: s.done });
    const run = { home: 0, away: 0 }, behind = { home: 0, away: 0 };
    const termWon = new Map<string, number>();
    for (const t of SIDES) {
      const tt = R.team[t];
      tt.pf += d.score[t]; tt.pa += d.score[other(t)]; tt.to += d.timeouts[t].length; tt.subs += d.subs[t];
      if (s.done) { if (d.winner === t) tt.sw++; else tt.sl++; }
      const played = new Set(s.lineup[t]);
      d.players[t].forEach((col, p) => col.forEach(x => { played.add(x.num); P(t, x.num).pos.add(p); }));
      played.forEach(n => P(t, n).sp++);
      s.lineup[t].forEach(n => P(t, n).ss++);
    }
    for (const x of d.subLog) {
      const a = P(x.team, x.inN), b = P(x.team, x.out);
      a.ins++; a.forW.push(x.out); b.outs++; b.byW.push(x.inN);
    }
    for (const e of s.events) if (e.t === 'pen' && e.player && e.player !== 'coach') P(e.team, e.player).cards++;
    for (const r of d.rallies) {
      for (const t of SIDES) {
        const tt = R.team[t], won = r.w === t;
        if (!r.pen && r.kind !== 'rot') {
          if (r.srv === t) { tt.psN++; if (won) tt.psW++; } else { tt.soN++; if (won) tt.soW++; }
        }
        tt.rot[r.rot[t]][won ? 'w' : 'l']++;
        for (const n of r.on[t]) { const p = P(t, n); p.pp++; p.pm += won ? 1 : -1; }
        run[t] = won ? run[t] + 1 : 0;
        tt.run = Math.max(tt.run, run[t]);
        const after = { mine: r.sb[t] + (won ? 1 : 0), theirs: r.sb[other(t)] + (won ? 0 : 1) };
        behind[t] = Math.max(behind[t], after.theirs - after.mine);
      }
      if (!r.pen && r.kind !== 'rot') {
        const p = P(r.srv, r.num), tt = R.team[r.srv];
        p.srv++; tt.srv++;
        if (r.w === r.srv) p.won++;
        if (r.kind === 'ace') { p.ace++; tt.ace++; }
        if (r.kind === 'serr') { p.err++; tt.err++; }
        const key = `${r.srv}|${r.term}`;
        if (!termWon.has(key)) { termWon.set(key, 0); p.terms++; }
        if (r.w === r.srv) { const w = termWon.get(key)! + 1; termWon.set(key, w); p.run = Math.max(p.run, w); }
      }
    }
    if (s.done && d.winner) R.team[d.winner].come = Math.max(R.team[d.winner].come, behind[d.winner]);
  });
  if (R.sets.length) {
    for (const t of SIDES) { R.team[t].mp = 1; for (const p of Object.values(R.players[t])) if (p.sp) p.mp = 1; }
    if (m.done) {
      const w: Side = R.team.home.sw > R.team.away.sw ? 'home' : 'away';
      R.team[w].mw = 1; R.team[other(w)].ml = 1;
    }
  }
  return R;
}

export interface SeasonStats { us: TeamStats; them: TeamStats; players: Record<string, PlayerStats>; matches: { m: Match; s: MatchStats }[] }

/** Season totals for our team across matches (opponents combined into one team total). */
export function seasonStats(matches: Match[]): SeasonStats {
  const us = newTeamStats(), them = newTeamStats(), players: Record<string, PlayerStats> = {}, out: SeasonStats['matches'] = [];
  for (const m of matches) {
    const s = analyzeMatch(m);
    if (!s.sets.length) continue;
    out.push({ m, s });
    addTeam(us, s.team[m.our]); addTeam(them, s.team[other(m.our)]);
    for (const p of Object.values(s.players[m.our])) {
      const q = players[p.n] ?? (players[p.n] = newPlayerStats(p.n));
      for (const k of ['mp', 'sp', 'ss', 'srv', 'won', 'ace', 'err', 'terms', 'pm', 'pp', 'ins', 'outs', 'cards'] as const) q[k] += p[k];
      q.run = Math.max(q.run, p.run);
      q.forW.push(...p.forW); q.byW.push(...p.byW); p.pos.forEach(x => q.pos.add(x));
    }
  }
  return { us, them, players, matches: out };
}

function addTeam(a: TeamStats, b: TeamStats) {
  for (const k of ['mp', 'mw', 'ml', 'sw', 'sl', 'pf', 'pa', 'soW', 'soN', 'psW', 'psN', 'srv', 'ace', 'err', 'to', 'subs'] as const) a[k] += b[k];
  a.run = Math.max(a.run, b.run); a.come = Math.max(a.come, b.come);
  b.rot.forEach((r, j) => { a.rot[j].w += r.w; a.rot[j].l += r.l; });
}

export const pct = (a: number, b: number) => (b ? `${Math.round((100 * a) / b)}%` : '—');
