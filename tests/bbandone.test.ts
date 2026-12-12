import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addEvent, replay, type NewEvent, type TrackGame } from '../src/tracker/track.ts';
import { trackRecord } from '../src/tracker/link.ts';
import { analyzeGame } from '../src/tracker/analysis.ts';

// Their and-one in the tracker (Ben, 2026-12-12): our foul right after their basket gives them 1 free throw.

const ROSTER = ['3', '5', '10', '11', '12', '15', '21'];
const blank = (): TrackGame => ({ id: 't1', created: 0, date: '2027-01-08', us: 'Norup', them: 'Eastview', roster: ROSTER, events: [], seq: 1, rot: 0, shots: 'period', court: 'gym' });
const game = (evs: NewEvent[]) => evs.reduce((g, e, i) => addEvent(g, e, (i + 1) * 1000), blank());
const run = (evs: NewEvent[]) => { const g = game(evs); return replay({ events: g.events, roster: g.roster, us: g.us, them: g.them }); };
const theirBasket: NewEvent[] = [{ t: 'jump', j: '3' }, { t: 'oppTip' }, { t: 'opp', pts: 2 }];

test('their basket opens the and-one: Our foul then gives them 1 shot', () => {
  const st = run([...theirBasket, { t: 'weFoul', j: '12' }]);
  assert.equal(st.phase, 'theirs');
  assert.equal(st.theirFT, 1);
  assert.equal(st.tf.us[1], 1);
  assert.equal(st.m['12'].pf, 1);
});

test('the and-one made: +1, then our inbound', () => {
  const st = run([...theirBasket, { t: 'weFoul', j: '12' }, { t: 'opp', pts: 1 }]);
  assert.equal(st.phase, 'needIn');
  assert.equal(st.theirFT, 0);
  assert.equal(st.opp.reduce((a, o) => a + o.pts, 0), 3);
});

test('the and-one missed: our rebound takes the ball; a sub in between still counts', () => {
  const st = run([...theirBasket, { t: 'sub', in: '15', out: '12' }, { t: 'weFoul', j: '10' }, { t: 'def', j: '5', k: 'reb' }]);
  assert.equal(st.phase, 'ours');
  assert.equal(st.handler, '5');
  assert.equal(st.theirFT, 0);
  assert.equal(st.m['5'].dreb, 1);
});

test('an ordinary foul on defense is not an and-one', () => {
  const st = run([{ t: 'jump', j: '3' }, { t: 'oppTip' }, { t: 'weFoul', j: '12' }]);
  assert.equal(st.theirFT, 0);
  assert.equal(st.phase, 'theirs');
  const late = run([...theirBasket, { t: 'inbound', j: '3', spot: 'base' }, { t: 'weFoul', j: '12' }]);
  assert.equal(late.theirFT, 0);
  assert.equal(late.phase, 'ours');
});

test('coach stats: their and-one is one scoring possession of 3, with no empty one of ours', () => {
  const g = game([...theirBasket, { t: 'weFoul', j: '12' }, { t: 'opp', pts: 1 }, { t: 'inbound', j: '3', spot: 'base' }, { t: 'pass', j: '5' }]);
  const a = analyzeGame(trackRecord(g));
  const theirs = a.possessions.filter(p => p.team === 'them');
  const ours = a.possessions.filter(p => p.team === 'us');
  assert.equal(theirs.length, 1);
  assert.equal(theirs[0].pts, 3);
  assert.equal(theirs[0].end, 'score');
  assert.equal(ours.length, 1);
});
