import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  blockIndex, freeBalls, killIndex, missKind, passGrade, replaySet, serveAce,
  type Contact, type TrackPoint, type TrackSet,
} from '../src/volleyball/track.ts';
import { hitPct, rating, trackStats } from '../src/volleyball/trackStats.ts';

const ON = ['4', '10', '7', '12', '2', '15']; // court positions I-VI
const us = (num: string, hit: Contact['hit'], extra: Partial<Contact> = {}): Contact => ({ team: 'us', num, hit, ...extra });
const op = (hit: Contact['hit'], extra: Partial<Contact> = {}): Contact => ({ team: 'them', hit, ...extra });
const pt = (srv: 'us' | 'them', rally: Contact[], end: TrackPoint['end'], win: 'us' | 'them', extra: Partial<TrackPoint> = {}): TrackPoint =>
  ({ t: 'pt', srv, on: ON, rot: 0, rally, end, win, sc: { us: 0, them: 0 }, ...extra });
const stats = (pts: TrackPoint[], gradePerfect = false) =>
  trackStats([{ gradePerfect, sets: [{ lineup: ON, first: 'us', events: pts, done: false }] }]);

test('replay: a team receiving first rotates before its first serve; subs change the court', () => {
  const s: TrackSet = { lineup: ['1', '2', '3', '4', '5', '6'], first: 'them', events: [], done: false };
  assert.deepEqual(replaySet(s).on, ['6', '1', '2', '3', '4', '5']);
  assert.equal(replaySet(s).rot, 5);
  s.events.push(pt('them', [op('serve')], 'serr', 'us', { sc: { us: 1, them: 0 } }));
  const a = replaySet(s);
  assert.deepEqual([a.on[0], a.rot, a.serving], ['1', 0, 'us']);
  s.events.push({ t: 'sub', pos: 0, inN: '9' }, pt('us', [us('9', 'serve')], 'ace', 'us', { sc: { us: 2, them: 0 } }));
  const b = replaySet(s);
  assert.deepEqual([b.on[0], b.serving, b.score.us, b.rot], ['9', 'us', 2, 0]);
});

test('kill, assist, dig and a good pass; the opponent only touched it', () => {
  // They serve; #10 passes (perfect), #7 sets, #12 spikes; they touch it and it goes out.
  const k = pt('them', [op('serve'), us('10', 'bump', { perfect: true }), us('7', 'set'), us('12', 'attack', { how: 'spike' }), op('touch')], 'dead', 'us', { at: 'oob:0' });
  assert.equal(killIndex(k), 3);
  assert.deepEqual(passGrade(k), { team: 'us', num: '10', grade: 3 });
  // We serve; they attack; #2 digs; #10 digs straight to... #7 sets, #4 tips, lands in.
  const d = pt('us', [us('4', 'serve'), op('bump'), op('set'), op('attack', { how: 'spike' }), us('2', 'bump'), us('7', 'set'), us('4', 'attack', { how: 'tip' })], 'land', 'us',
    { land: { side: 'them', fromNet: 1, fromTop: 4 } });
  const s = stats([k, d], true);
  assert.deepEqual([s.players['12'].k, s.players['12'].ta, s.players['7'].a, s.players['2'].d, s.players['4'].k], [1, 1, 2, 1, 1]);
  assert.equal(s.players['10'].perf, 1);
  assert.equal(rating(s.players['10']), '3.00');
  assert.equal(s.line.them.ta, 1);
  assert.equal(s.team.us.fbK, 1); // the first-ball kill after their serve
  assert.equal(s.team.us.trK, 1); // the tip came in transition
});

test('aces: an uncontrolled touch charges the receiver; an untouched ace charges who should have taken it', () => {
  const touched = pt('them', [op('serve'), us('2', 'touch'), us('15', 'touch')], 'dead', 'them', { at: 'oob:5' });
  assert.deepEqual(serveAce(touched), { ace: true, re: '2' });
  const floor = pt('them', [op('serve')], 'ace', 'them', { re: '15', land: { side: 'us', fromNet: 7, fromTop: 8 } });
  const between = pt('them', [op('serve')], 'ace', 'them', { re: 'team' });
  const passed = pt('them', [op('serve'), us('2', 'bump'), us('7', 'set')], 'dead', 'them', { at: 'oob:6' }); // a controlled pass: no ace
  assert.equal(serveAce(passed).ace, false);
  assert.deepEqual(passGrade(passed), { team: 'us', num: '2', grade: 1 });
  const s = stats([touched, floor, between, passed]);
  assert.deepEqual([s.players['2'].re, s.players['15'].re, s.line.us.re, s.line.them.sa], [1, 1, 3, 3]);
  assert.equal(s.players['15'].r, 1); // the second toucher is not charged
  assert.equal(rating(s.players['2']), '–'); // grading was off
});

test('ball-handling errors: on serve receive it is a reception error, otherwise a BHE', () => {
  const rcv = pt('them', [op('serve')], 'bhe', 'them', { by: 'us', num: '10', bhe: 'held' });
  const set = pt('them', [op('serve'), us('2', 'bump')], 'bhe', 'them', { by: 'us', num: '7', bhe: 'double' });
  const theirs = pt('us', [us('4', 'serve'), op('bump')], 'bhe', 'us', { by: 'them', bhe: 'held' });
  const s = stats([rcv, set, theirs]);
  assert.deepEqual([s.players['10'].re, s.players['10'].bhe, s.players['7'].bhe, s.line.them.bhe, s.line.them.sa], [1, 0, 1, 1, 1]);
});

test('blocks: solo and assisted block points; a blocked attack is an attack error', () => {
  const solo = pt('them', [op('serve'), us('2', 'bump'), op('attack', { how: 'spike' }), us('7', 'block')], 'land', 'us', { land: { side: 'them', fromNet: 1, fromTop: 2 } });
  const dbl = pt('them', [op('serve'), op('attack', { how: 'spike' }), us('12', 'block', { with: ['7'] }), op('touch')], 'dead', 'us', { at: 'oob:1' });
  assert.equal(blockIndex(dbl), 2);
  const kept = pt('us', [us('4', 'serve'), op('attack', { how: 'spike' }), us('7', 'block'), us('2', 'bump'), us('10', 'set')], 'dead', 'them', { at: 'oob:5' });
  const s = stats([solo, dbl, kept]);
  assert.deepEqual([s.players['7'].bs, s.players['7'].ba, s.players['12'].ba, s.players['7'].blk], [1, 1, 1, 3]);
  assert.equal(s.line.them.e, 2);
  assert.equal(hitPct(s.line.them), '-.667');
  assert.equal(s.players['2'].d, 1); // played up after our own block touch
});

test('attack errors, free balls, sideout and rotation counts, serve misses', () => {
  const out = pt('us', [us('4', 'serve'), op('bump'), op('set'), op('bump'), us('2', 'bump'), us('7', 'set'), us('12', 'attack', { how: 'spike' })], 'dead', 'them', { at: 'oob:1', rot: 2 });
  assert.deepEqual(freeBalls(out), [3]);
  assert.equal(killIndex(out), -1);
  const miss = pt('us', [], 'serr', 'them', { at: 'net:1', rot: 3 });
  const so = pt('them', [op('serve')], 'serr', 'us', { at: 'oob:4', rot: 3 });
  const s = stats([out, miss, so]);
  assert.deepEqual([s.players['12'].e, s.players['4'].srv, s.players['4'].se, s.line.them.se], [1, 2, 1, 1]);
  assert.deepEqual([s.team.us.psN, s.team.us.psW, s.team.us.soN, s.team.us.soW], [2, 0, 1, 1]);
  assert.deepEqual(s.team.us.rot[2], { srvW: 0, srvL: 1, rcvW: 0, rcvL: 0 });
  assert.deepEqual(s.team.us.rot[3], { srvW: 0, srvL: 1, rcvW: 1, rcvL: 0 });
  assert.equal(s.team.them.free, 1);
  assert.deepEqual([missKind('oob:1', 'us'), missKind('oob:4', 'them'), missKind('oob:7', 'us'), missKind('net:1', 'us'), missKind('other', 'us')],
    ['Long', 'Long', 'Wide', 'Net', 'Other fault']);
});

test('link: the scorebook state gives our six by court position, server and rotation; the tracker follows its sets', async () => {
  const { linkState, applyHostState } = await import('../src/volleyball/link.ts');
  const { LEAGUE_RULES } = await import('../src/volleyball/match.ts');
  const L = ['1', '2', '3', '4', '5', '6'];
  const m = { our: 'away' as const, names: { home: 'Berkley', away: 'Norup' }, rules: LEAGUE_RULES, done: false,
    sets: [{ lineup: { home: ['11', '12', '13', '14', '15', '16'], away: L }, first: 'home' as 'home' | 'away', events: [] as { t: 'rally'; winner: 'home' | 'away'; kind: 'n' }[], notes: [], started: true, done: false }] };
  const v = { id: 'x', date: '2026-12-08', roster: [...L, '9'], match: m };
  let s = linkState(v);
  assert.deepEqual([s.ours, s.cur?.serving, s.cur?.rot, s.cur?.on], ['Norup', 'them', 5, ['6', '1', '2', '3', '4', '5']]); // receiving: card I waits in II
  m.sets[0].events.push({ t: 'rally', winner: 'away', kind: 'n' }); // sideout
  s = linkState(v);
  assert.deepEqual([s.cur?.serving, s.cur?.rot, s.cur?.on[0], s.cur?.score], ['us', 0, '1', { us: 1, them: 0 }]);
  const t0 = { id: 't', created: 0, date: '', ours: '', opp: '', roster: [], gradePerfect: false, sets: [], link: 'ABCDEF' };
  const t1 = applyHostState(t0, s)!;
  assert.deepEqual([t1.ours, t1.opp, t1.liveId, t1.sets.length, t1.sets[0].first, t1.roster.includes('9')], ['Norup', 'Berkley', 'x', 1, 'them', true]);
  assert.equal(applyHostState(t1, s), null);
  m.sets[0].done = true;
  m.sets.push({ lineup: { home: ['11', '12', '13', '14', '15', '16'], away: L }, first: 'away', events: [], notes: [], started: true, done: false });
  const t2 = applyHostState(t1, linkState(v))!;
  assert.deepEqual([t2.sets.length, t2.sets[0].done, t2.sets[1].first, t2.sets[1].flip], [2, true, 'us', undefined]);
});
