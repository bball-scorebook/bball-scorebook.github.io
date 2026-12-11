// Invented action-tracker records for the sample teams' games, so the sample coach page can show the tracker's
// stats (sample data, labeled as such on the page). Deterministic: the same game gives the same taps every time.
// Our baskets and free throws match each game's player lines, and their points match each period's score.
import { addEvent, replay, type NewEvent, type TEvent, type TrackGame, type TrackRecord } from '../tracker/track.ts';
import { trackRecord } from '../tracker/link.ts';
import type { Game } from '../stats/types.ts';

type Item = { j: string; kind: 'fg'; v: 2 | 3; and1?: boolean; and1Made?: boolean } | { j: string; kind: 'ft'; made: boolean[] };
const SPOT_2 = [[250, 110], [215, 150], [290, 80], [240, 170], [120, 210], [380, 220], [170, 260], [330, 280], [90, 120], [410, 110]];
const SPOT_3 = [[30, 40], [470, 60], [250, 300], [120, 280], [380, 270], [60, 200], [440, 210]];

/**
 * `slips` (a game that has a filled-in sample scoresheet): our scoring follows the sheet period by period, and a few
 * typical tracking mistakes are made on purpose, so the sample coach page shows the automatic corrections at work.
 */
export function sampleTrack(game: Game, us: string, slips = false): TrackRecord {
  let seed = [...game.id + game.date].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 2147483647, 7) || 7;
  const r = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const pick = <T,>(xs: readonly T[]) => xs[Math.floor(r() * xs.length)];
  /** A spot near one of the usual ones, kept on the right side of the 3-point line. */
  const spot = (v: 2 | 3): [number, number] => {
    for (;;) {
      const [bx, by] = pick(v === 3 ? SPOT_3 : SPOT_2), x = Math.round(bx + (r() - 0.5) * 50), y = Math.max(5, Math.round(by + (r() - 0.5) * 50));
      if (x > 5 && x < 495 && y < 400 && ((y <= 52.5 ? (x < 52.5 || x > 447.5) : Math.hypot(x - 250, y - 52.5) > 197.5) ? 3 : 2) === v) return [x, y];
    }
  };
  const lines = game.players.filter(p => p.periods > 0 || p.fg2 || p.fg3 || p.fta);
  // Who plays which period: the players with the most periods still owed go first (starters' order breaks ties).
  const owed = new Map(lines.map(p => [p.jersey, Math.max(1, Math.min(5, p.periods || 1))]));
  const fives: string[][] = [];
  for (let k = 0; k < 5; k++) {
    const five = [...lines].sort((a, b) => (owed.get(b.jersey)! - owed.get(a.jersey)!) || lines.indexOf(a) - lines.indexOf(b)).slice(0, 5).map(p => p.jersey);
    five.forEach(j => owed.set(j, owed.get(j)! - 1));
    fives.push(five);
  }
  // Everyone who scored plays at least one period: swap them in for someone who plays elsewhere too, or didn't score.
  const scores = (j: string) => lines.some(p => p.jersey === j && (p.fg2 || p.fg3 || p.fta));
  const periodsOf = (j: string) => fives.filter(f => f.includes(j)).length;
  for (const p of lines) {
    if (!scores(p.jersey) || periodsOf(p.jersey) > 0) continue;
    const spot = fives.flatMap((f, k) => f.map((j, i) => ({ k, i, j }))).sort((a, b) => (Number(scores(a.j)) - Number(scores(b.j))) || (periodsOf(b.j) - periodsOf(a.j)))[0];
    fives[spot.k][spot.i] = p.jersey;
  }
  // Our scoring, each item placed in a period its player is on the floor.
  const items: Item[][] = [[], [], [], [], []];
  const marks = slips ? (game.sheet?.marks ?? []).filter(m => m.side === 'us' && m.period < 5) : [];
  if (marks.length) {
    // Period by period from the scoresheet: the scorers of a period are on the floor in it.
    for (const m of marks) {
      const k = m.period, j = 'jersey' in m ? m.jersey : '';
      if (m.kind === 'fg') items[k].push({ j, kind: 'fg', v: m.value === 3 ? 3 : 2 });
      else if (m.kind === 'ft') {
        const last = items[k].at(-1);
        if (last?.kind === 'ft' && last.j === j && last.made.length < 2) last.made.push(!!m.made); else items[k].push({ j, kind: 'ft', made: [!!m.made] });
      }
    }
    items.forEach((its, k) => {
      for (const j of new Set(its.map(i => i.j))) {
        if (fives[k].includes(j)) continue;
        const i = fives[k].findIndex(x => !its.some(it => it.j === x));
        if (i >= 0) fives[k][i] = j;
      }
    });
  }
  const place = (it: Item) => { const ks = fives.map((f, k) => (f.includes(it.j) ? k : -1)).filter(k => k >= 0); items[ks.length ? pick(ks) : 0].push(it); };
  for (const p of marks.length ? [] : lines) {
    for (let i = 0; i < p.fg2; i++) place({ j: p.jersey, kind: 'fg', v: 2 });
    for (let i = 0; i < p.fg3; i++) place({ j: p.jersey, kind: 'fg', v: 3 });
    const fts = Array.from({ length: p.fta }, (_, i) => i < p.ftm);
    for (let i = fts.length - 1; i > 0; i--) { const k = Math.floor(r() * (i + 1)); [fts[i], fts[k]] = [fts[k], fts[i]]; }
    while (fts.length >= 2) place({ j: p.jersey, kind: 'ft', made: fts.splice(0, 2) });
    if (fts.length) place({ j: p.jersey, kind: 'ft', made: fts.splice(0, 1) });
  }
  const oppPer = game.oppPeriods?.points.slice(0, 5) ?? [0, 0, 0, 0, game.oppScore];
  // With a scoresheet: their baskets in the sheet's order, so their jerseys line up.
  const oppSeq: number[][] = [[], [], [], [], []];
  if (marks.length) for (const m of game.sheet?.marks ?? []) if (m.side === 'them' && m.period < 5) { const v = m.kind === 'fg' ? m.value : m.kind === 'ft' && m.made ? 1 : 0; if (v) oppSeq[m.period].push(v); }

  let g: TrackGame = { id: `sample-${game.id}`, created: 0, date: game.date, us, them: game.opponent, roster: [...fives[0], ...lines.map(p => p.jersey).filter(j => !fives[0].includes(j))], events: [], seq: 1, rot: 0, shots: 'period', court: 'gym' };
  let t = Date.parse(`${game.date}T18:00:00`);
  let active = [...fives[0]];
  /** Who has the ball when our possession starts without an inbound (rebound, steal, tip). */
  let next = '';
  const go = (e: NewEvent, dt = 1.5 + r() * 2) => { t += Math.round(dt * 1000); g = addEvent(g, e, t); };
  for (let k = 0; k < 5; k++) {
    // Subs before the period starts.
    const want = fives[k];
    for (const j of want) if (!active.includes(j)) { const out = active.find(a => !want.includes(a))!; go({ t: 'sub', in: j, out }, 5); active = active.map(a => (a === out ? j : a)); }
    const ours = [...items[k]];
    for (let i = ours.length - 1; i > 0; i--) { const x = Math.floor(r() * (i + 1)); [ours[i], ours[x]] = [ours[x], ours[i]]; }
    let theirPts = oppPer[k] ?? 0;
    // How the period starts.
    let ball: 'us' | 'them';
    if (k === 0) { go({ t: 'jump', j: active[4] }, 10); if (r() < 0.55) { go({ t: 'tipWon', j: active[0] }); next = active[0]; ball = 'us'; } else { go({ t: 'oppTip' }); ball = 'them'; } }
    else if (k % 2) { go({ t: 'inbound', j: active[1], spot: 'sL3' }, 60); go({ t: 'pass', j: active[0] }); next = active[0]; ball = 'us'; }
    else { go({ t: 'oppBall' }, 60); ball = 'them'; }
    let after: 'tip' | 'score' | 'dreb' | 'to' | 'none' = 'tip';
    let guard = 0;
    const minPoss = k < 3 ? 9 : 13;
    let poss = 0;
    while ((ours.length || theirPts > 0 || poss < minPoss) && guard++ < 200) {
      poss++;
      if (ball === 'us') {
        let holder: string;
        if (after === 'score') { holder = pick(active); go({ t: 'inbound', j: holder, spot: 'end' }, 3); const to = pick(active.filter(j => j !== holder)); go({ t: 'pass', j: to }); holder = to; }
        else if (after === 'to') { holder = pick(active); go({ t: 'inbound', j: holder, spot: pick(['sL1', 'sR2', 'sL2'] as const) }, 4); const to = pick(active.filter(j => j !== holder)); go({ t: 'pass', j: to }); holder = to; }
        else holder = next && active.includes(next) ? next : active[0];
        const passes = Math.floor(r() * 4);
        const it = ours.length && (r() < 0.5 || poss > minPoss) ? ours.find(x => active.includes(x.j)) ?? null : null;
        for (let i = 0; i < passes; i++) { const to = pick(active.filter(j => j !== holder)); go({ t: 'pass', j: to }); holder = to; }
        if (it && holder !== it.j) { go({ t: 'pass', j: it.j }); holder = it.j; }
        if (it) {
          ours.splice(ours.indexOf(it), 1);
          if (it.kind === 'fg') {
            const [x, y] = spot(it.v);
            go({ t: 'shot', x, y, v: it.v });
            go({ t: 'make' }, 1);
          } else {
            go({ t: 'fouled', k: 'shoot', n: it.made.length }, 1);
            it.made.forEach((m, i) => { const last = i === it.made.length - 1; go(m ? { t: 'make' } : last ? { t: 'miss', reb: 'opp' } : { t: 'ftMiss' }, 8); });
          }
          ball = 'them'; after = 'score';
        } else if (r() < 0.25) {
          if (r() < 0.1) { go({ t: 'held', side: 'o', by: holder, to: 'them' }); ball = 'them'; after = 'to'; continue; }
          go({ t: 'to', k: pick(['control', 'travel', 'oob', 'dribble', 'pass', 'pass', 'double'] as const) }); ball = 'them'; after = 'to';
        } else {
          const v: 2 | 3 = r() < 0.38 ? 3 : 2, [x, y] = spot(v);
          go({ t: 'shot', x, y, v });
          if (r() < 0.3) { const reb = pick(active); go({ t: 'miss', reb }, 1); next = reb; after = 'none'; ball = 'us'; poss--; continue; }
          go({ t: 'miss', reb: 'opp' }, 1); ball = 'them'; after = 'dreb';
        }
      } else {
        // Their possession: they score (what's left of this period's points), miss, or turn it over.
        const wantScore = theirPts > 0 && (r() < 0.45 || poss > minPoss);
        if (wantScore) {
          const seq = oppSeq[k];
          const v = seq.length ? seq.shift()! : theirPts >= 3 && r() < 0.2 ? 3 : theirPts >= 2 && r() < 0.8 ? 2 : 1;
          if (v === 1) { go({ t: 'weFoul', j: pick(active) }, 6); go({ t: 'opp', pts: 1 }, 8); theirPts -= 1; if (theirPts > 0 && (marks.length ? seq[0] === 1 && !!seq.shift() : r() < 0.6)) { go({ t: 'opp', pts: 1 }, 8); theirPts -= 1; } const ib = pick(active); go({ t: 'inbound', j: ib, spot: 'end' }, 3); const to = pick(active.filter(j => j !== ib)); go({ t: 'pass', j: to }); next = to; ball = 'us'; after = 'none'; continue; }
          go({ t: 'opp', pts: v }, 6 + r() * 8); theirPts -= v; ball = 'us'; after = 'score';
        } else if (r() < 0.25) {
          if (r() < 0.1) { go({ t: 'def', j: pick(active), k: 'charge' }, 6); ball = 'us'; after = 'to'; }
          else if (r() < 0.1) { go({ t: 'held', side: 'd', by: pick(active), to: 'us' }, 6); ball = 'us'; after = 'to'; }
          else if (r() < 0.6) { next = pick(active); go({ t: 'def', j: next, k: 'steal' }, 5 + r() * 6); ball = 'us'; after = 'none'; }
          else { go({ t: 'oppTO', k: pick(['travel', 'double', 'three', 'back'] as const) }, 6 + r() * 6); ball = 'us'; after = 'to'; }
        } else {
          if (r() < 0.2) go({ t: 'def', j: pick(active), k: 'defl' }, 4);
          if (r() < 0.12) { go({ t: 'def', j: pick(active), k: 'block' }, 5); next = pick(active); go({ t: 'dbRec', j: next }, 1); }
          else { next = pick(active); go({ t: 'def', j: next, k: 'reb' }, 6 + r() * 8); }
          ball = 'us'; after = 'none';
        }
      }
    }
    go({ t: 'end' }, 3);
  }
  return slips ? makeSlips(trackRecord(g), r) : trackRecord(g);
}

/**
 * Typical tracking mistakes, made on purpose (sample data only): a quick catch tapped on the wrong player, a pass
 * nobody tapped, and a 3 tapped inside the line.
 */
function makeSlips(rec: TrackRecord, r: () => number): TrackRecord {
  const ev = [...rec.events];
  const made = ev.flatMap((e, i) => (e.t === 'shot' && ev[i + 1]?.t === 'make' && ev[i - 1]?.t === 'pass' ? [i] : []));
  const pickShot = () => made.splice(Math.floor(r() * made.length), 1)[0];
  // 1. Wrong number on a quick catch: the pass goes to another player on the floor.
  const a = pickShot();
  if (a != null) {
    const pass = ev[a - 1] as Extract<TEvent, { t: 'pass' }>;
    const st = replay({ ...rec, events: ev.slice(0, a - 1) });
    const other = st.active.find(j => j !== pass.j && j !== st.handler);
    if (other) ev[a - 1] = { ...pass, j: other };
  }
  // 2. A pass that wasn't tapped: the passer "shoots".
  const b = pickShot();
  if (b != null) ev[b - 1] = { ...ev[b - 1], t: 'keep', key: 'sample-slip' } as TEvent;
  // 3. A 3 tapped as a 2.
  const c = ev.findIndex((e, i) => e.t === 'shot' && e.v === 3 && ev[i + 1]?.t === 'make' && r() < 0.5);
  if (c >= 0) ev[c] = { ...ev[c], x: 250, y: 200, v: 2 } as TEvent;
  return { ...rec, events: ev.filter(e => !(e.t === 'keep' && e.key === 'sample-slip')) };
}
