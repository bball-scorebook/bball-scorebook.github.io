import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  LEAGUE_RULES, checkSub, commentLine, nextDelay, subText, matchOverAfter, nextFirstServe, playSet, setsWon, sides,
  type Match, type MatchEvent, type VbSet,
} from '../src/volleyball/match.ts';
import { analyzeMatch, pct, seasonStats } from '../src/volleyball/stats.ts';

const lineup = () => ({ home: ['3', '7', '10', '12', '1', '5'], away: ['2', '6', '9', '11', '13', '21'] });
const set = (events: MatchEvent[], first: 'home' | 'away' = 'home', done = false): VbSet =>
  ({ lineup: lineup(), first, events, notes: [], started: true, done });
const match = (sets: VbSet[], done = false): Match =>
  ({ our: 'home', names: { home: 'Owls', away: 'Foxes' }, rules: { ...LEAGUE_RULES }, sets, done });
const H = { t: 'rally', winner: 'home', kind: 'n' } as const;
const A = { t: 'rally', winner: 'away', kind: 'n' } as const;
const many = (e: MatchEvent, n: number) => Array.from({ length: n }, () => e);

// Hand-worked: Owls #3 serves (point, ace, missed serve); Foxes #2 serves (point, loses);
// Owls #7 serves (point); Owls sub #8 for #10 (position III); Foxes win the next rally.
const worked = (): Match => match([set([
  H, { t: 'rally', winner: 'home', kind: 'ace' }, { t: 'rally', winner: 'away', kind: 'serr' },
  A, H, H, { t: 'sub', team: 'home', pos: 2, inN: '8' }, A,
])]);

test('sheet marks: points on serve, sideout circled in the next server row, loss marks', () => {
  const d = playSet(worked(), 0);
  assert.deepEqual(d.score, { home: 4, away: 3 });
  assert.deepEqual(d.rows.home[0].map(x => x.k === 'pt' ? `${x.n}${x.ace ? 'A' : ''}` : x.k === 'loss' ? (x.serr ? '-X' : '-|') : x.k), ['1', '2A', '-X']);
  assert.deepEqual(d.rows.away[0].map(x => x.k === 'pt' ? (x.so ? `(${x.n})` : `${x.n}`) : x.k === 'loss' ? '-|' : x.k), ['(1)', '2', '-|']);
  assert.deepEqual(d.rows.home[1].map(x => x.k === 'pt' ? (x.so ? `(${x.n})` : `${x.n}`) : x.k === 'loss' ? '-|' : x.k), ['(3)', '4', 'S', '-|']);
  assert.deepEqual(d.points.away.map(p => p.so), [true, false, true]);
  assert.equal(d.serving, 'away');
});

test('stats from the hand-worked rallies', () => {
  const s = analyzeMatch(worked());
  const p3 = s.players.home['3'], p7 = s.players.home['7'];
  assert.deepEqual([p3.srv, p3.srv - p3.err, p3.err, p3.ace, p3.won, p3.run, p3.pm], [3, 2, 1, 1, 2, 2, 1]);
  assert.deepEqual([p7.srv, p7.won, p7.run, p7.pm], [2, 1, 1, 1]);
  assert.equal(s.players.home['10'].pm, 2);
  assert.equal(s.players.home['8'].pm, -1);
  assert.deepEqual([s.players.home['8'].ins, s.players.home['8'].forW, s.players.home['10'].byW], [1, ['10'], ['8']]);
  const t = s.team.home;
  assert.equal(pct(t.psW, t.psN), '60%');
  assert.equal(pct(t.soW, t.soN), '50%');
  assert.deepEqual(t.rot.slice(0, 2), [{ w: 2, l: 1 }, { w: 2, l: 2 }]);
  assert.equal(t.run, 2);
  assert.equal(pct(s.team.away.soW, s.team.away.soN), '40%');
});

test('sets end at 25 by two, or at the cap; the last set goes to 15, capped at 18', () => {
  const alt = (n: number) => Array.from({ length: n }, (_, k) => (k % 2 ? A : H));
  assert.equal(playSet(match([set([...many(H, 24), ...many(A, 24), H])]), 0).over, false); // 25-24
  assert.equal(playSet(match([set([...alt(54), H])]), 0).over, true); // 28-27 at the cap
  const m3 = match([set([], 'home', true), set([], 'away', true), set([...many(H, 15)])]);
  assert.equal(playSet(m3, 2).over, true);
  assert.equal(playSet(match([set(alt(30)), set([]), set(alt(34).concat(H))]), 2).over, true); // 18-17
});

test('all three sets are played; set 3 serve: team behind after 2-0, coin toss at 1-1', () => {
  const win = (t: 'home' | 'away', first: 'home' | 'away') => set(many(t === 'home' ? H : A, 25), first, true);
  const twoNil = match([win('home', 'home'), win('home', 'away')]);
  assert.equal(matchOverAfter(twoNil, 1), false);
  assert.equal(nextFirstServe(twoNil, 1), 'away');
  const tied = match([win('home', 'home'), win('away', 'away')]);
  assert.equal(nextFirstServe(tied, 1), null);
  assert.equal(nextFirstServe(match([win('home', 'home')]), 0), 'away'); // sets alternate
  assert.deepEqual(setsWon(tied), { home: 1, away: 1 });
});

test('sub colours: first different player red, the next blue, the starter back is black', () => {
  const d = playSet(match([set([
    { t: 'sub', team: 'home', pos: 1, inN: '8' }, { t: 'sub', team: 'home', pos: 1, inN: '14' },
    { t: 'sub', team: 'home', pos: 1, inN: '7' }, { t: 'sub', team: 'home', pos: 1, inN: '11' },
  ])]), 0);
  assert.deepEqual(d.players.home[1].map(x => `${x.num}:${x.col}`), ['7:', '8:red', '14:blue', '7:', '11:green']);
});

test('a sub is red only while serving: the sideout point in the sub\'s row is black', () => {
  // away serves first; home's position II (#7) is replaced by #29, then home wins the sideout that puts #29 up to serve
  const m = match([set([
    { t: 'rally', winner: 'away', kind: 'n' },
    { t: 'rally', winner: 'home', kind: 'n' }, // home sideout: #3 (I) serves
    { t: 'rally', winner: 'away', kind: 'n' }, // away sideout
    { t: 'sub', team: 'home', pos: 1, inN: '29' },
    { t: 'rally', winner: 'home', kind: 'n' }, // home sideout: circled point in #29's row, black
    { t: 'rally', winner: 'home', kind: 'n' }, // #29 serves and scores: red
    { t: 'rally', winner: 'away', kind: 'n' }, // #29 loses the rally: red loss mark
  ], 'away')]);
  const row = playSet(m, 0).rows.home[1].filter(x => x.k !== 'S' && x.k !== 'SX').map(x => `${x.k === 'pt' ? (x.so ? 'so' : 'pt') : x.k}:${'col' in x ? x.col : ''}`);
  assert.deepEqual(row, ['so:', 'pt:red', 'loss:red']);
});

test('comments carry the score, left team first, in time order', () => {
  const m = worked();
  m.sets[0].events.splice(2, 0, { t: 'pen', team: 'away', code: 'Y', player: '9' });
  m.sets[0].notes.push({ txt: 'Scoreboard reset', at: 5, sc: { home: 3, away: 1 } });
  assert.deepEqual(sides(m), ['away', 'home']);
  assert.equal(commentLine(m, 0), 'Y #9 Foxes (0-2); Scoreboard reset (1-3)');
});

test('sub checks block impossible subs and warn on rules', () => {
  const m = worked();
  assert.ok(checkSub(m, 0, 'home', 0, '7').block);
  assert.ok(checkSub(m, 0, 'home', 0, 'x').block);
  assert.match(checkSub(m, 0, 'home', 0, '10').illegal.join(), /already played position III/);
  assert.deepEqual(checkSub(m, 0, 'home', 0, '44').illegal, []);
});

test('illegal subs: the 19th sub, a disqualified player; delay cards per set', () => {
  const m = worked();
  m.sets[0].events.push({ t: 'pen', team: 'home', code: 'DQ', player: '44' });
  assert.match(checkSub(m, 0, 'home', 0, '44').illegal.join(), /disqualified in set 1/);
  m.rules = { ...m.rules, subs: playSet(m, 0).subs.home };
  assert.match(checkSub(m, 0, 'home', 0, '45').illegal.join(), /limit is/);
  assert.equal(nextDelay(m, 0, 'home'), 'DY');
  m.sets[0].events.push({ t: 'pen', team: 'home', code: 'DY', player: '' });
  assert.equal(nextDelay(m, 0, 'home'), 'DR');
  assert.equal(nextDelay(m, 0, 'away'), 'DY');
  assert.equal(subText(m, 0, 'home', 0, '45'), '#45 for #3 at I');
});

test('season totals add matches for our team and combine opponents', () => {
  const m1 = worked(), m2 = worked();
  const s = seasonStats([m1, m2]);
  assert.equal(s.players['3'].srv, 6);
  assert.equal(s.players['3'].mp, 2);
  assert.equal(s.us.pf, 8);
  assert.equal(s.them.pf, 6);
});

test('sample volleyball team: three finished league matches, all three sets played', async () => {
  const { SAMPLE_VB_TEAM } = await import('../src/volleyball/sample.ts');
  const ms = SAMPLE_VB_TEAM.seasons[0].matches;
  assert.equal(ms.length, 3);
  for (const r of ms) {
    assert.equal(r.match.sets.length, 3);
    assert.ok(r.match.sets.every((s, i) => s.done && playSet(r.match, i).over));
    assert.equal(r.match.names[r.match.our], 'Sample Owls');
  }
  assert.equal(seasonStats(ms.map(r => r.match)).matches.length, 3);
});

test('the scoresheet PDF draws every set: two per page', async () => {
  const { SAMPLE_VB_TEAM } = await import('../src/volleyball/sample.ts');
  const { vbScoresheetPdf, vbSheetFileName } = await import('../src/export/vbSheetPdf.ts');
  const r = SAMPLE_VB_TEAM.seasons[0].matches[0];
  const doc = await vbScoresheetPdf(r.match, { date: r.date, site: 'Gym', start: '6:00 PM', end: '7:00 PM', scorer: 'B. Scorer' });
  assert.equal(doc.getNumberOfPages(), 2);
  assert.equal(vbSheetFileName(r.match, r.date), '2026-09-10 Riverside at Sample Owls volleyball.pdf');
});

test('a serve out of order gives the point and serve to the other team, with a comment, not a serve stat', async () => {
  const { firstTurnForPosition, scheduledServer } = await import('../src/volleyball/match.ts');
  const m = match([set([H, A, { t: 'rally', winner: 'home', kind: 'rot', served: '9' }])]);
  const d = playSet(m, 0);
  assert.deepEqual(d.score, { home: 2, away: 1 });
  assert.equal(d.serving, 'home');
  assert.equal(d.faults[0].should, '2');
  assert.match(commentLine(m, 0), /Served out of order: #9 served for #2, Foxes; point to Owls \(1-1\)/);
  assert.equal(analyzeMatch(m).players.away['2'].srv, 0);
  assert.deepEqual(scheduledServer(d), { team: 'home', pos: 1, num: '7' });
  assert.equal(firstTurnForPosition(d, 'home'), true);
  const m2 = match([set([...Array.from({ length: 12 }, (_, k) => (k % 2 ? H : A))])]); // full rotation both ways
  assert.equal(firstTurnForPosition(playSet(m2, 0), playSet(m2, 0).serving), false);
});
