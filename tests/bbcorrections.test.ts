import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addEvent, boxScore, replay, type NewEvent, type TrackGame } from '../src/tracker/track.ts';
import { trackRecord } from '../src/tracker/link.ts';
import { bookScoring, correctRecord, QUICK_MS } from '../src/tracker/corrections.ts';

// Starters 3 5 10 11 12; bench 15 21.
const ROSTER = ['3', '5', '10', '11', '12', '15', '21'];
const blank = (): TrackGame => ({ id: 't1', created: 0, date: '2026-12-10', us: 'Hawks', them: 'Eagles', roster: ROSTER, events: [], seq: 1, rot: 0, shots: 'period', court: 'gym' });
/** Events with times in seconds. */
const play = (evs: [number, NewEvent][]) => trackRecord(evs.reduce((g, [s, e]) => addEvent(g, e, s * 1000), blank()));
type M = { side: string; period: number; kind: string; jersey?: string; value?: number; made?: boolean };
const fg = (jersey: string, value: number, period = 0, side = 'us'): M => ({ side, period, kind: 'fg', jersey, value });
const box = (rec: ReturnType<typeof play>) => {
  const st = replay({ events: rec.events, roster: rec.roster, us: rec.us, them: rec.them });
  return { st, rows: Object.fromEntries(boxScore(st, rec.roster).map(r => [r.j, r])) };
};

test('the scoresheet as items: field goals and made free throws, both teams, periods from 1', () => {
  const b = bookScoring([fg('5', 2), { side: 'us', period: 1, kind: 'ft', jersey: '3', made: true }, { side: 'us', period: 1, kind: 'ft', jersey: '3', made: false }, fg('22', 3, 2, 'them'), { side: 'us', period: 0, kind: 'foul', jersey: '5' }]);
  assert.deepEqual(b.map(x => `${x.team}${x.per}#${x.j}:${x.pts}`), ['us1#5:2', 'us2#3:1', 'them3#22:3']);
});

test('agrees with the scoresheet: no corrections, taps unchanged', () => {
  const rec = play([[1, { t: 'tipWon', j: '5' }], [3, { t: 'shot', x: 250, y: 120, v: 2 }], [4, { t: 'make' }], [6, { t: 'opp', pts: 3 }]]);
  const { rec: out, notes } = correctRecord(rec, bookScoring([fg('5', 2), fg('22', 3, 0, 'them')]));
  assert.equal(notes.length, 0);
  assert.deepEqual(out.events, rec.events);
});

test('wrong number tapped on a quick catch: the right player gets the touch, the passer keeps the assist', () => {
  // #5 passes to "#3" at 2 s, who shoots at 3 s and scores; the scoresheet has #10.
  const rec = play([[1, { t: 'tipWon', j: '5' }], [2, { t: 'pass', j: '3' }], [3, { t: 'shot', x: 250, y: 120, v: 2 }], [4, { t: 'make' }]]);
  const { rec: out, notes } = correctRecord(rec, bookScoring([fg('10', 2)]));
  assert.deepEqual(notes.map(n => n.kind), ['catch']);
  assert.match(notes[0].text, /#10 gets that touch; the assist stays with #5/);
  const { rows, st } = box(out);
  assert.equal(rows['10'].pts, 2); assert.equal(rows['3'].pts, 0); assert.equal(rows['5'].ast, 1);
  assert.equal(st.time.hold['3'] ?? 0, 0);
  assert.equal(st.time.hold['10'], 1000);
  assert.equal(rec.events.find(e => e.t === 'pass' && e.j === '3') != null, true, 'the original taps are not changed');
});

test('held it a while: a pass that was not tapped is added halfway, time split, assist credited', () => {
  // #5 has it from the tip at 1 s until "his" shot at 9 s; the scoresheet has #12.
  const rec = play([[1, { t: 'tipWon', j: '5' }], [9, { t: 'shot', x: 250, y: 120, v: 2 }], [10, { t: 'make' }]]);
  assert.ok(8000 > QUICK_MS);
  const { rec: out, notes } = correctRecord(rec, bookScoring([fg('12', 2)]));
  assert.deepEqual(notes.map(n => n.kind), ['pass']);
  const { rows, st } = box(out);
  assert.equal(rows['12'].pts, 2); assert.equal(rows['5'].pts, 0); assert.equal(rows['5'].ast, 1);
  assert.equal(st.time.hold['5'], 4000); assert.equal(st.time.hold['12'], 4000);
});

test('a quick "pass" back to the scorer is dropped: he never gave it up', () => {
  const rec = play([[1, { t: 'tipWon', j: '5' }], [2, { t: 'pass', j: '3' }], [3, { t: 'shot', x: 250, y: 120, v: 2 }], [4, { t: 'make' }]]);
  const { rec: out } = correctRecord(rec, bookScoring([fg('5', 2)]));
  const { rows } = box(out);
  assert.equal(rows['5'].pts, 2); assert.equal(rows['5'].ast, 0); assert.equal(rows['5'].ps, 0);
});

test('the scorer was not on the floor in the tracker: a missed sub is flagged', () => {
  const rec = play([[1, { t: 'tipWon', j: '5' }], [9, { t: 'shot', x: 250, y: 120, v: 2 }], [10, { t: 'make' }]]);
  const { notes } = correctRecord(rec, bookScoring([fg('21', 2)]));
  assert.equal(notes[0].noSub, true);
  assert.match(notes[0].text, /#21 wasn't on the floor in the tracker/);
});

test('value, removed, added and their points all follow the scoresheet', () => {
  const rec = play([
    [1, { t: 'tipWon', j: '5' }], [3, { t: 'shot', x: 250, y: 120, v: 2 }], [4, { t: 'make' }],  // the scoresheet says 3
    [6, { t: 'opp', pts: 2 }], [7, { t: 'inbound', j: '12', spot: 'end' }], [8, { t: 'pass', j: '11' }], [9, { t: 'shot', x: 260, y: 90, v: 2 }], [10, { t: 'make' }], // #11's 2: not in the scoresheet
    [12, { t: 'end' }],
  ]);
  const { rec: out, notes } = correctRecord(rec, bookScoring([fg('5', 3), fg('22', 3, 0, 'them'), { side: 'us', period: 0, kind: 'ft', jersey: '10', made: true }]));
  assert.deepEqual(notes.map(n => n.kind).sort(), ['added', 'opp', 'removed', 'value']);
  const { rows, st } = box(out);
  assert.equal(rows['5'].pts, 3); assert.equal(rows['11'].pts, 0); assert.equal(rows['10'].pts, 1);
  assert.equal(st.opp.reduce((a, o) => a + o.pts, 0), 3);
});

test('a basket with both the shooter and the value wrong is the same basket, moved and revalued', () => {
  const rec = play([[1, { t: 'tipWon', j: '5' }], [9, { t: 'shot', x: 250, y: 200, v: 2 }], [10, { t: 'make' }]]);
  const { rec: out, notes } = correctRecord(rec, bookScoring([fg('12', 3)]));
  assert.deepEqual(notes.map(n => n.kind).sort(), ['pass', 'value']);
  const { rows } = box(out);
  assert.equal(rows['12'].pts, 3); assert.equal(rows['12'].fga, 1); assert.equal(rows['5'].ast, 1);
});

test('fixes and keeps made during the game are worked out again against the final scoresheet', () => {
  const rec = play([[1, { t: 'tipWon', j: '5' }], [3, { t: 'shot', x: 250, y: 120, v: 2 }], [4, { t: 'make' }], [5, { t: 'keep', key: 'v2-m0' }], [6, { t: 'end' }]]);
  const { rec: out, notes } = correctRecord(rec, bookScoring([fg('5', 3)]));
  assert.equal(notes.length, 1);
  assert.equal(out.events.some(e => e.t === 'keep'), false);
  assert.equal(box(out).rows['5'].pts, 3);
});

test('sample game with a scoresheet: its deliberate slips are all corrected back to the sheet', async () => {
  const { SAMPLE_TEAMS } = await import('../src/data/sample.ts');
  const { diffs } = await import('../src/tracker/track.ts');
  const g = SAMPLE_TEAMS[0].seasons[0].games.find(x => x.sheet && x.track)!;
  const book = bookScoring(g.sheet!.marks);
  const { rec, notes } = correctRecord(g.track!, book);
  assert.ok(notes.length >= 2 && notes.length <= 4, `${notes.length} corrections`);
  const st = replay({ events: rec.events, roster: rec.roster, us: rec.us, them: rec.them });
  assert.deepEqual(diffs(st, book), []);
  for (const p of g.players) {
    const row = boxScore(st, rec.roster).find(r => r.j === p.jersey);
    assert.equal(row?.pts ?? 0, p.fg2 * 2 + p.fg3 * 3 + p.ftm, `#${p.jersey}`);
  }
});
