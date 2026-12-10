import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addEvent, boxScore, diffs, points, replay, replayOf, resolution, shotValue, type NewEvent, type TrackGame } from '../src/tracker/track.ts';
import { applyHost, bookItems, hostState, hostTimeouts, parseTrackRecord, trackRecord } from '../src/tracker/link.ts';
import * as G from '../src/live/game.ts';

const ROSTER = ['3', '5', '10', '11', '12', '15', '21'];
const game = (): TrackGame => ({ id: 't1', created: 0, date: '2026-12-10', us: 'Hawks', them: 'Eagles', roster: ROSTER, events: [], seq: 1, rot: 0, shots: 'period', court: 'gym' });
/** Plays events one second apart (unless a time is given). */
function play(evs: (NewEvent | [NewEvent, number])[], g = game()) {
  let t = 1000;
  for (const x of evs) { const [e, at] = Array.isArray(x) ? x : [x, t += 1000]; t = at; g = addEvent(g, e, at); }
  return g;
}
const st = (g: TrackGame, stops: number[] = []) => replay(replayOf(g), stops);
const tip: NewEvent[] = [{ t: 'jump', j: '3' }, { t: 'tipWon', j: '5' }];

test('2 or 3 from where the shot was tapped (NFHS 19\'9")', () => {
  assert.equal(shotValue(250, 100), 2);
  assert.equal(shotValue(250, 260), 3);
  assert.equal(shotValue(30, 20), 3);   // corner
  assert.equal(shotValue(200, 20), 2);
});

test('passes, a made basket with an assist, then their ball', () => {
  const s = st(play([...tip, { t: 'pass', j: '10' }, { t: 'shot', x: 250, y: 100, v: 2 }, { t: 'make' }]));
  assert.equal(points(s, 'us'), 2);
  assert.equal(s.phase, 'theirs');
  const row = boxScore(s, ROSTER).find(r => r.j === '10')!;
  assert.deepEqual([row.fgm, row.fga, row.pts], [1, 1, 2]);
  assert.equal(boxScore(s, ROSTER).find(r => r.j === '5')!.ast, 1);
  assert.equal(s.arrow, 'them'); // we won the opening tip
});

test('miss and offensive rebound; their rebound gives them the ball', () => {
  let s = st(play([...tip, { t: 'shot', x: 250, y: 300, v: 3 }, { t: 'miss', reb: '11' }]));
  assert.equal(s.handler, '11');
  assert.equal(s.m['11'].oreb, 1);
  s = st(play([...tip, { t: 'shot', x: 250, y: 300, v: 3 }, { t: 'miss', reb: 'opp' }]));
  assert.equal(s.phase, 'theirs');
});

test('their foul on a shot: and-one, or free throws for the shot value', () => {
  let s = st(play([...tip, { t: 'shot', x: 250, y: 300, v: 3 }, { t: 'shotFoul' }, { t: 'make' }]));
  assert.deepEqual(s.pending, { kind: 'ft', j: '5', total: 1, n: 1 });
  s = st(play([...tip, { t: 'shot', x: 250, y: 300, v: 3 }, { t: 'shotFoul' }, { t: 'miss' }, { t: 'ftMiss' }, { t: 'make' }, { t: 'make' }]));
  assert.equal(points(s, 'us'), 2);
  assert.equal(s.phase, 'theirs');
  const r = boxScore(s, ROSTER).find(x => x.j === '5')!;
  assert.deepEqual([r.fga, r.fta, r.ftm], [0, 3, 2]); // a fouled miss is not a field-goal attempt
  assert.equal(s.tf.them[1], 1);
});

test('turnovers, a charge adds our player\'s foul, their turnover gives us an inbound', () => {
  const s = st(play([...tip, { t: 'to', k: 'charge' }, { t: 'oppTO', k: 'travel' }]));
  assert.equal(s.m['5'].to, 1);
  assert.equal(s.m['5'].pf, 1);
  assert.equal(s.tf.us[1], 1);
  assert.equal(s.phase, 'needIn');
});

test('our block leaves the ball loose: our player or their ball or out of bounds', () => {
  const pre: NewEvent[] = [...tip, { t: 'to', k: 'travel' }, { t: 'def', j: '12', k: 'block' }];
  assert.equal(st(play(pre)).phase, 'dblock');
  let s = st(play([...pre, { t: 'dbRec', j: '11' }]));
  assert.equal(s.handler, '11'); assert.equal(s.m['11'].dreb, 1); assert.equal(s.m['12'].blk, 1);
  s = st(play([...pre, { t: 'dbTheirs' }])); assert.equal(s.phase, 'theirs');
  s = st(play([...pre, { t: 'dbOut', to: 'us' }])); assert.equal(s.phase, 'needIn');
});

test('held ball: plus on defense, minus on offense, possession and the arrow', () => {
  let s = st(play([...tip, { t: 'held', side: 'o', by: '5', to: 'them' }]));
  assert.equal(s.m['5'].hbL, 1); assert.equal(s.phase, 'theirs'); assert.equal(s.arrow, 'us');
  s = st(play([...tip, { t: 'to', k: 'travel' }, { t: 'held', side: 'd', by: '10', to: 'us' }]));
  assert.equal(s.m['10'].hbF, 1); assert.equal(s.phase, 'needIn'); assert.equal(s.arrow, 'them');
});

test('their score of 2 or 3 goes to our inbound from the far endline', () => {
  const s = st(play([{ t: 'jump', j: '3' }, { t: 'oppTip' }, { t: 'opp', pts: 2 }]));
  assert.equal(points(s, 'them'), 2);
  assert.equal(s.needSpot, 'end');
});

test('sub swaps an active player and a bench player', () => {
  const s = st(play([{ t: 'sub', in: '15', out: '3' }]));
  assert.deepEqual(s.active, ['15', '5', '10', '11', '12']);
  assert.deepEqual(s.bench, ['3', '21']);
});

test('time with the ball: holding time per player, and nothing during a time-out', () => {
  const g = play([[tip[0], 1000], [tip[1], 2000], [{ t: 'pass', j: '10' }, 5000], [{ t: 'to', k: 'travel' }, 7000], [{ t: 'opp', pts: 2 }, 17000]]);
  let s = st(g);
  assert.equal(s.time.hold['5'], 3000);
  assert.equal(s.time.hold['10'], 2000);
  assert.equal(s.time.us, 5000);
  assert.equal(s.time.them, 10000);
  assert.equal(s.time.touch['5'], 1);
  assert.equal(s.time.longest['10'], 2000);
  s = st(g, [9000]); // a time-out 2 s into their possession
  assert.equal(s.time.them, 2000);
});

test('end-of-period check pairs baskets and explains differences', () => {
  const g = play([...tip, { t: 'shot', x: 250, y: 300, v: 3 }, { t: 'make' }, { t: 'opp', pts: 2 }, { t: 'inbound', j: '12', spot: 'end' }, { t: 'pass', j: '3' }, { t: 'shot', x: 250, y: 100, v: 2 }, { t: 'make' }]);
  const s = st(g);
  const threeId = s.shots[0].id;
  // Scorebook: #5 got a 2 (not a 3), #11 got the other 2 (not #3), plus a free throw for #10; them 4.
  const book = [
    { id: 'm1', per: 1, team: 'us' as const, j: '5', pts: 2 }, { id: 'm2', per: 1, team: 'us' as const, j: '11', pts: 2 },
    { id: 'm3', per: 1, team: 'us' as const, j: '10', pts: 1 }, { id: 'm4', per: 1, team: 'them' as const, j: '23', pts: 4 },
  ];
  const d = diffs(s, book);
  assert.deepEqual(d.map(x => x.type), ['value', 'shooter', 'bookOnly', 'opp']);
  // Fixing the value and keeping the rest leaves nothing.
  let g2 = addEvent(g, resolution(d[0], 'fix'), 99000);
  const s2 = st(g2);
  assert.equal(s2.shots.find(x => x.id === threeId)!.v, 2);
  for (const x of diffs(s2, book)) g2 = addEvent(g2, resolution(x, x.type === 'opp' ? 'fix' : 'keep'), 99001);
  assert.deepEqual(diffs(st(g2), book), []);
  assert.equal(points(st(g2), 'them'), 4);
});

test('scorebook state: jersey numbers only, points and time-outs for the tracker', () => {
  let lg = G.newGame('g1', new Date(2026, 11, 10));
  lg = { ...lg, usName: 'Hawks', themName: 'Eagles', rosters: { us: [{ jersey: '5', name: 'Sam' }, { jersey: '10', name: 'Lee' }, { jersey: '3', name: 'Al', absent: true }], them: [{ jersey: '23', name: 'Pat' }] } };
  const before = lg;
  lg = G.addFieldGoal(lg, 'us', '5');
  lg = G.addTimeout(lg, 'them', '2:41');
  lg = G.stampMarks(before, lg, 5000);
  const h = hostState(lg, 6000);
  assert.deepEqual(h.roster.us, ['5', '10']);
  assert.ok(!JSON.stringify(h).includes('Sam'), 'no player names');
  assert.deepEqual(bookItems(h), [{ id: `m${lg.marks.find(m => m.kind === 'fg')!.id}`, per: 1, team: 'us', j: '5', pts: 2 }]);
  const to = hostTimeouts(h, 1000);
  assert.equal(to.length, 1);
  assert.deepEqual([to[0].team, to[0].clock, to[0].at, to[0].n], ['them', '2:41', 4000, 1]);
  // Submitting keeps the click times and the tracker's record (numbers only), and they read back.
  const rec = G.toSheetRecord({ ...lg, track: { v: 1, id: 't1', date: lg.date, us: 'Hawks', them: 'Eagles', roster: ['5', '10'], events: [{ t: 'jump', id: 1, at: 5100, j: '5' }] } });
  assert.ok(rec.marks.every(m => m.at === 5000));
  const back = G.parseSheetRecord(JSON.parse(JSON.stringify(rec)))!;
  assert.equal(back.marks[0].at, 5000);
  assert.equal(back.track?.events.length, 1);
});

test('tracker takes names and roster from the scorebook; roster order is kept once play starts', () => {
  const h = hostState({ ...G.newGame('g1', new Date(2026, 11, 10)), usName: 'Hawks', themName: 'Eagles', rosters: { us: ['12', '4', '30', '7', '9', '22'].map(jersey => ({ jersey, name: '' })), them: [] } }, 1000);
  const blankGame = { ...game(), us: '', them: '', roster: [] as string[] };
  let t = applyHost(blankGame, h, 400);
  assert.deepEqual(t.roster, ['4', '7', '9', '12', '22', '30']);
  assert.equal(t.offset, 600);
  assert.equal(t.them, 'Eagles');
  t = addEvent(t, { t: 'jump', j: '4' }, 2000);
  t = applyHost(t, { ...h, roster: { us: ['1', ...h.roster.us], them: [] } }, 500);
  assert.deepEqual(t.roster, ['4', '7', '9', '12', '22', '30', '1']);
  const rec = parseTrackRecord(JSON.parse(JSON.stringify(trackRecord(t))));
  assert.equal(rec?.events.length, 1);
  assert.equal(parseTrackRecord({ v: 1, id: 'x' }), null);
});
