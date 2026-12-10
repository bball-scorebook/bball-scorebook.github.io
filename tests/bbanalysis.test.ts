import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addEvent, type NewEvent, type TrackGame } from '../src/tracker/track.ts';
import { trackRecord } from '../src/tracker/link.ts';
import { analyzeGame, bookThemScoring, efg, seasonTracker, ts, zoneOf } from '../src/tracker/analysis.ts';

const ROSTER = ['3', '5', '10', '11', '12', '15', '21'];
const blank = (): TrackGame => ({ id: 't1', created: 0, date: '2026-12-10', us: 'Hawks', them: 'Eagles', roster: ROSTER, events: [], seq: 1, rot: 0, shots: 'period', court: 'gym' });
/** Events with times in seconds. */
const play = (evs: [number, NewEvent][]) => trackRecord(evs.reduce((g, [s, e]) => addEvent(g, e, s * 1000), blank()));

// P1 (8 s of play, then the period ends):
//  0  tip to #5 (us)              4  #5 drives, scores 2 in the paint (assist none)
//  5  their ball after our score  6  #10 steal → our ball (their turnover, live)
//  8  #10 makes a 3 (2 s after the steal: transition, off a turnover)
//  9  their ball; 11 they score 2; 12 our inbound #12, 13 pass to #3
// 14  #3 misses a 3, #11 offensive rebound; 15 #11 makes a 2 (second chance)
// 16  their ball; 17 sub #15 for #3 (dead ball); 18 we travel? no: their ball — they turn it over: travel → our inbound
// 20  end of P1
const game = play([
  [0, { t: 'jump', j: '3' }], [1, { t: 'tipWon', j: '5' }], [3, { t: 'shot', x: 250, y: 120, v: 2 }], [4, { t: 'make' }],
  [6, { t: 'def', j: '10', k: 'steal' }], [7, { t: 'shot', x: 30, y: 30, v: 3 }], [8, { t: 'make' }],
  [11, { t: 'opp', pts: 2 }], [12, { t: 'inbound', j: '12', spot: 'end' }], [13, { t: 'pass', j: '3' }],
  [14, { t: 'shot', x: 250, y: 300, v: 3 }], [14.5, { t: 'miss', reb: '11' }], [15, { t: 'shot', x: 260, y: 90, v: 2 }], [15.5, { t: 'make' }],
  [17, { t: 'sub', in: '15', out: '3' }], [18, { t: 'oppTO', k: 'travel' }], [19, { t: 'inbound', j: '15', spot: 'sL1' }], [19.5, { t: 'to', k: 'travel' }],
  [20, { t: 'end' }],
]);

test('shot zones from the tapped spot', () => {
  assert.equal(zoneOf({ x: 250, y: 120, v: 2 }), 'paint');
  assert.equal(zoneOf({ x: 120, y: 200, v: 2 }), 'mid');
  assert.equal(zoneOf({ x: 30, y: 30, v: 3 }), 'corner3');
  assert.equal(zoneOf({ x: 250, y: 300, v: 3 }), 'arc3');
});

test('possessions: who had the ball, how each started, where the points came from', () => {
  const a = analyzeGame(game);
  assert.deepEqual(a.possessions.map(p => `${p.team}:${p.start}:${p.pts}`), [
    'us:tip:2', 'them:after_score:0', 'us:their_to:3', 'them:after_score:2', 'us:after_score:2', 'them:after_score:0', 'us:their_to:0', 'them:our_to:0',
  ]);
  const t = a.team;
  assert.deepEqual([t.possUs, t.possThem, t.ptsUs, t.ptsThem], [4, 4, 7, 2]);
  assert.equal(t.offTO.us, 3);      // the 3 after the steal
  assert.equal(t.fast.us, 3);       // made 2 s after a live steal
  assert.equal(t.second.us, 2);     // after #11's offensive rebound
  assert.equal(t.paint, 4);         // #5's and #11's 2s
  assert.equal(t.orebs, 1);
  assert.equal(t.tos, 1);
});

test('plus/minus and lineups use the five on the floor', () => {
  const a = analyzeGame(game);
  // Starters 3 5 10 11 12 were on for everything until the sub: +7 −2.
  for (const j of ['3', '5', '10', '11', '12']) assert.equal(a.players[j].pm, 5, `#${j}`);
  assert.equal(a.players['15'].pm, 0);
  const start = a.lineups.find(l => l.five.join(' ') === '3 5 10 11 12')!;
  assert.deepEqual([start.pf, start.pa], [7, 2]);
});

test('minutes: share of the period on the floor × its length (P1 = 4:00)', () => {
  const a = analyzeGame(game);
  // P1 ran 20 s of taps; #3 was on for 17 s of it, #15 for the last 3 s.
  assert.equal(a.players['3'].min, Math.round(17 / 20 * 4 * 10) / 10);
  assert.equal(a.players['15'].min, Math.round(3 / 20 * 4 * 10) / 10);
  assert.equal(a.players['5'].min, 4);
});

test('their scoring gets a jersey number from the scorebook, in order', () => {
  const marks = [{ side: 'them', period: 0, kind: 'fg', jersey: '23', value: 2 }, { side: 'us', period: 0, kind: 'fg', jersey: '5', value: 2 }];
  const a = analyzeGame(game, bookThemScoring(marks));
  assert.deepEqual(a.theirScoring, [{ per: 1, pts: 2, j: '23', start: 'after_score' }]);
});

test('rates and a season total', () => {
  assert.equal(efg(2, 1, 4), 0.625);
  assert.equal(Math.round(ts(10, 4, 2)! * 1000), Math.round(10 / (2 * (4 + 0.88)) * 1000));
  const s = seasonTracker([{ id: 'g1', a: analyzeGame(game) }, { id: 'g2', a: analyzeGame(game) }]);
  const p10 = s.players.find(p => p.j === '10')!;
  assert.deepEqual([p10.games, p10.pts, p10.stl, p10.zones.corner3.m, p10.zones.corner3.a], [2, 6, 2, 2, 2]);
  assert.equal(s.team.ptsUs, 14);
  assert.equal(s.lineups[0].five.join(' '), '3 5 10 11 12');
});
