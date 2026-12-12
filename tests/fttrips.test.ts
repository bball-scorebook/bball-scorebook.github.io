import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as G from '../src/live/game.ts';
import type { LiveGame } from '../src/live/game.ts';
import { addEvent, type NewEvent, type TrackGame } from '../src/tracker/track.ts';
import { trackRecord } from '../src/tracker/link.ts';

// Free-throw trips (Ben, 2026-12-12): linked circles, how many guessed from the clicks and the tracker.

const start = (): LiveGame => {
  let g = G.newGame('t', new Date('2027-01-08T18:00:00'));
  g = { ...g, usName: 'Norup', themName: 'Eastview' };
  g = G.setRoster(g, 'us', [{ jersey: '5', name: '' }, { jersey: '12', name: '' }]);
  return G.setRoster(g, 'them', [{ jersey: '10', name: '' }]);
};
/** Does `f` at time `t` (seconds), stamping new marks like the live page does. */
const at = (g: LiveGame, t: number, f: (g: LiveGame) => LiveGame) => G.stampMarks(g, f(g), t * 1000);
const click = (g: LiveGame, t: number, side: G.Side, j: string) => {
  let r: ReturnType<typeof G.clickFreeThrowArea> | undefined;
  const out = at(g, t, x => (r = G.clickFreeThrowArea(x, side, j, t * 1000)).g);
  return { g: out, r: r! };
};
const trips = (g: LiveGame, side: G.Side, j: string) =>
  G.ftTrips(g.marks.filter(m => m.side === side && m.kind === 'ft' && m.jersey === j)).map(t => t.length);

test('a free throw with no basket just before it is a 2-shot trip', () => {
  const { g, r } = click(start(), 100, 'us', '12');
  assert.equal(r.guess?.why, 'usual');
  assert.deepEqual(trips(g, 'us', '12'), [2]);
  assert.equal(G.lineFor(g, 'us', '12').fta, 2);
  assert.equal(G.lineFor(g, 'us', '12').ftm, 0);
});

test('right after the same player scores: 1 shot (and-one); after the window or after another score: 2', () => {
  let g = at(start(), 100, x => G.addFieldGoal(x, 'us', '12'));
  let c = click(g, 112, 'us', '12');
  assert.equal(c.r.guess?.why, 'and-one');
  assert.equal(c.r.guess?.ago, 12_000);
  assert.deepEqual(trips(c.g, 'us', '12'), [1]);

  c = click(g, 131, 'us', '12'); // past 30 s
  assert.deepEqual(trips(c.g, 'us', '12'), [2]);

  g = at(g, 105, x => G.addFieldGoal(x, 'them', '10')); // they scored since
  c = click(g, 110, 'us', '12');
  assert.deepEqual(trips(c.g, 'us', '12'), [2]);

  c = click(at(start(), 100, x => G.addFieldGoal(x, 'us', '5')), 105, 'us', '12'); // someone else scored
  assert.deepEqual(trips(c.g, 'us', '12'), [2]);

  const short = G.clickFreeThrowArea(at(start(), 100, x => G.addFieldGoal(x, 'us', '12')), 'us', '12', 105_000, { andOneMs: 3000, extendMs: 2000 });
  assert.equal(short.guess?.shots, 2); // a 3 s window
});

test('a quick second click adds a linked circle (2 → 3, or 1 → 2), up to 3; a slow one starts a new trip', () => {
  let { g } = click(start(), 100, 'us', '12');
  ({ g } = click(g, 101.5, 'us', '12'));
  assert.deepEqual(trips(g, 'us', '12'), [3]);
  ({ g } = click(g, 102, 'us', '12')); // full: a new trip
  assert.deepEqual(trips(g, 'us', '12'), [3, 2]);

  g = at(start(), 100, x => G.addFieldGoal(x, 'us', '12'));
  ({ g } = click(g, 110, 'us', '12'));
  ({ g } = click(g, 111, 'us', '12'));
  assert.deepEqual(trips(g, 'us', '12'), [2]);

  ({ g } = click(start(), 100, 'us', '12'));
  ({ g } = click(g, 103, 'us', '12')); // too late
  assert.deepEqual(trips(g, 'us', '12'), [2, 2]);
});

test('no more circles once a shot of the trip is marked made, or after anything else is scored', () => {
  let { g } = click(start(), 100, 'us', '12');
  const first = g.marks.find(m => m.kind === 'ft')!.id;
  g = G.cycleFreeThrow(g, first);
  assert.equal(G.extendableTrip(g, 'us', '12', 101_000), null);

  ({ g } = click(start(), 100, 'us', '12'));
  g = at(g, 100.5, x => G.addFieldGoal(x, 'them', '10'));
  assert.equal(G.extendableTrip(g, 'us', '12', 101_000), null);
});

test('removing a circle shrinks its trip; old single free throws stay single', () => {
  let { g } = click(start(), 100, 'us', '12');
  g = G.addFreeThrow(g, 'us', '12');
  const [a] = g.marks.filter(m => m.kind === 'ft');
  g = G.cycleFreeThrow(G.cycleFreeThrow(g, a.id), a.id);
  assert.deepEqual(trips(g, 'us', '12'), [1, 1]);
});

test('trips survive the saved sheet record', () => {
  const { g } = click(start(), 100, 'us', '12');
  const back = G.parseSheetRecord(JSON.parse(JSON.stringify(G.toSheetRecord(g))))!;
  assert.deepEqual(G.ftTrips(back.marks).map(t => t.length), [2]);
});

// ---- linked to the tracker

const ROSTER = ['3', '5', '10', '11', '12', '15', '21'];
const blank = (): TrackGame => ({ id: 't1', created: 0, date: '2027-01-08', us: 'Norup', them: 'Eastview', roster: ROSTER, events: [], seq: 1, rot: 0, shots: 'period', court: 'gym' });
const record = (evs: NewEvent[]) => trackRecord(evs.reduce((g, e, i) => addEvent(g, e, (i + 1) * 1000), blank()));
const tip: NewEvent[] = [{ t: 'jump', j: '3' }, { t: 'tipWon', j: '5' }];

test('tracker trips: and-one = 1, missed 3 = 3, missed 2 = 2', () => {
  const rec = record([
    ...tip, { t: 'shot', x: 250, y: 300, v: 3 }, { t: 'shotFoul' }, { t: 'miss' }, { t: 'make' }, { t: 'make' }, { t: 'make' },
    { t: 'oppBall' }, { t: 'opp', pts: 2 }, { t: 'inbound', j: '3', spot: 'base' }, { t: 'pass', j: '5' },
    { t: 'shot', x: 250, y: 100, v: 2 }, { t: 'shotFoul' }, { t: 'make' }, { t: 'make' },
  ]);
  assert.deepEqual(G.trackerTrips(rec, '5'), [3, 1]);
  assert.deepEqual(G.trackerTrips(rec, '12'), []);
});

test('linked: our trip takes the tracker\'s count for that player, in order; theirs and untracked ones guess', () => {
  const rec = record([...tip, { t: 'shot', x: 250, y: 300, v: 3 }, { t: 'shotFoul' }, { t: 'miss' }]);
  let g: LiveGame = { ...start(), track: rec };
  let c = click(g, 100, 'us', '5');
  assert.equal(c.r.guess?.why, 'tracker');
  assert.deepEqual(trips(c.g, 'us', '5'), [3]);
  g = c.g;
  c = click(g, 200, 'us', '5'); // the tracker has no second trip yet: guess
  assert.equal(c.r.guess?.why, 'usual');
  c = click({ ...start(), track: rec }, 100, 'them', '10');
  assert.equal(c.r.guess?.why, 'usual');
});
