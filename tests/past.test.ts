import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as G from '../src/live/game.ts';
import { runningTotals } from '../src/export/sheetPdf.ts';
import { checkGame } from '../src/stats/validate.ts';
import { draftToGame } from '../src/scan/draft.ts';

type What = 2 | 3 | 'made' | 'missed';

/** Ben's older-book page (Norup 31), entered out of order on purpose. */
function norup(): G.LiveGame {
  let g = G.newPastGame('p', new Date('2026-12-02T18:00:00'));
  g = { ...g, date: '2026-11-20', usName: 'Norup', themName: 'Eastview' };
  g = G.setRoster(g, 'us', ['2', '3', '4', '14', '20', '23', '32', '35', '43', '50'].map(jersey => ({ jersey, name: '' })));
  const marks: [string, G.Period, What][] = [
    ['14', 4, 3], ['2', 2, 2], ['4', 2, 2], ['14', 0, 2], ['14', 3, 2], ['14', 3, 'made'], ['14', 3, 'missed'],
    ['20', 2, 2], ['23', 1, 2], ['23', 1, 2], ['23', 1, 2], ['23', 2, 'missed'], ['23', 2, 'made'],
    ['32', 3, 2], ['32', 4, 2], ['35', 4, 2], ['43', 3, 2], ['50', 4, 2],
  ];
  for (const [j, p, w] of marks) g = G.addPastMark(g, 'us', j, p, w);
  const played: [string, G.Period[]][] = [
    ['2', [2]], ['3', [0, 2]], ['4', [2]], ['14', [0, 3, 4]], ['20', [2]], ['23', [1, 2, 3, 4]],
    ['32', [3, 4]], ['35', [4]], ['43', [3]], ['50', [4]],
  ];
  for (const [j, ps] of played) for (const p of ps) g = G.togglePlayedIn(g, 'us', j, p);
  g = G.setFoulCount(g, 'us', '3', 'foul', 3);
  g = G.setFoulCount(g, 'us', '23', 'foul', 3);
  g = G.setFoulCount(g, 'us', '14', 'foul', 1);
  for (const [p, n] of [[0, 3], [1, 2], [2, 1], [3, 1], [4, 0]] as const) g = G.setPastTeamFouls(g, p, n);
  for (const n of [2, 4, 6, 8, 9, 11, 13, 16, 17, 19, 21, 24, 26, 28, 31]) g = G.toggleRunning(g, n);
  return G.setPastOpponent(g, { score: 20, totals: null });
}

test('past game: marks in any order give the sheet totals and points by period', () => {
  const g = norup();
  assert.equal(G.score(g, 'us'), 31);
  assert.equal(G.score(g, 'them'), 20, 'opponent is the typed final score');
  const d = G.toDraft(g);
  assert.deepEqual(d.ourPeriods?.points, [2, 6, 7, 7, 9]);
  assert.deepEqual(d.ourPeriods?.teamFouls, [3, 2, 1, 1, 0], 'team fouls as kept on paper, not from player fouls');
  assert.equal(d.oppPeriods, null);
  assert.equal(d.oppTotals, null);
  const p23 = d.players.find(l => l.jersey === '23')!;
  assert.deepEqual(p23, { jersey: '23', periods: 4, fouls: 3, techs: 0, fg2: 3, fg3: 0, fta: 2, ftm: 1 });
  assert.deepEqual(G.pastChecks(g), []);
  const game = { id: 'x', ...draftToGame(d) };
  assert.deepEqual(checkGame(game).filter(i => i.level === 'error'), []);
});

test('past game: the running score is its own record, drawn as entered', () => {
  const g = norup();
  assert.deepEqual(runningTotals(g, 'us'), [2, 4, 6, 8, 9, 11, 13, 16, 17, 19, 21, 24, 26, 28, 31]);
  assert.deepEqual(G.toggleRunning(g, 9).past!.running.includes(9), false, 'clicking a slashed number un-slashes it');
});

test('past game: checks flag disagreements and never change anything', () => {
  let g = norup();
  g = G.toggleRunning(g, 31);                         // running now ends at 28
  g = G.toggleRunning(g, 13); g = G.toggleRunning(g, 11);  // 9 -> 16 jump
  g = G.setPastTeamFouls(g, 4, 2);                    // 9 team fouls vs 7 player fouls
  g = G.togglePlayedIn(g, 'us', '50', 4);             // #50 scored in the 5th but not marked
  g = G.addPastMark(g, 'us', '10', 0, 2);             // not on the roster (e.g. removed after entering marks)
  const texts = G.pastChecks(g).map(c => c.text).join('\n');
  assert.match(texts, /running score ends at 28, but the player marks add up to 33/);
  assert.match(texts, /#10 isn't on the roster, but their points still count/);
  assert.match(texts, /jumps from 9 to 16/);
  assert.match(texts, /Team fouls add up to 9, but the players have 7 fouls/);
  assert.match(texts, /#50 has marks but no periods played/);
  assert.equal(G.score(g, 'us'), 33, 'nothing was fixed');
});

test('past game: fouls are counts without a period; technicals count toward team fouls in the check', () => {
  let g = norup();
  g = G.setFoulCount(g, 'us', '3', 'foul', 5);
  g = G.setFoulCount(g, 'us', '3', 'foul', 2);
  assert.equal(G.lineFor(g, 'us', '3').fouls, 2);
  g = G.setFoulCount(g, 'us', '3', 'foul', 9);
  assert.equal(G.lineFor(g, 'us', '3').fouls, 5, 'capped at 5');
  g = G.setFoulCount(g, 'us', '3', 'foul', 3);
  g = G.setFoulCount(g, 'us', '4', 'tech', 1);
  assert.match(G.pastChecks(g).map(c => c.text).join('\n'), /players have 8 fouls \(personal and technical\)/);
});

test('past game: remove last undoes the newest mark in that box only', () => {
  let g = norup();
  g = G.removeLastPastMark(g, 'us', '14', 3);
  assert.deepEqual(G.lineFor(g, 'us', '14'), { ...G.lineFor(norup(), 'us', '14'), fta: 1, ftPct: 1 }, 'the missed free throw (entered last) is gone');
});

test('past game: saved record keeps running score and team fouls; numbers only', () => {
  const g = norup();
  const r = G.toSheetRecord(g);
  assert.deepEqual(r.past, { running: g.past!.running, teamFouls: [3, 2, 1, 1, 0, 0] });
  assert.deepEqual(r.rosters.them, []);
  const parsed = G.parseSheetRecord(JSON.parse(JSON.stringify({ ...r, past: { running: [5, 2, 2, 'x', -1], teamFouls: [1, 'two', 3], scorer: 'Ben' } })))!;
  assert.deepEqual(parsed.past, { running: [2, 5], teamFouls: [1, 3, 0, 0, 0, 0] }, 'cleaned: whole numbers only');
  const back = G.fromSheetRecord(G.parseSheetRecord(JSON.parse(JSON.stringify(r)))!, { id: 'x', date: g.date, site: g.site });
  assert.deepEqual(runningTotals(back, 'us'), g.past!.running);
  assert.equal(G.teamFouls(back, 'us', 0), 3);
  assert.equal(G.score(back, 'us'), 31);
  const names = { ...g, rosters: { ...g.rosters, us: g.rosters.us.map(x => ({ ...x, name: 'Someone' })) } };
  assert.doesNotMatch(JSON.stringify(G.toSheetRecord(names)), /Someone/);
});

test('live games are unchanged: team fouls still come from player fouls', () => {
  let g = G.newGame('l', new Date('2026-12-02T18:00:00'));
  g = G.setRoster(g, 'us', [{ jersey: '5', name: '' }]);
  g = G.addFoul(g, 'us', '5');
  assert.equal(G.teamFouls(g, 'us', 0), 1);
  assert.equal(G.toDraft(g).oppPeriods?.points.length, 5);
});

test('coach technicals count as team fouls: live bonus and past-game check (NFHS)', () => {
  let live = G.newGame('l', new Date('2026-12-02T18:00:00'));
  live = G.setRoster(live, 'us', [{ jersey: '5', name: '' }, { jersey: '7', name: '' }]);
  for (let i = 0; i < 4; i++) live = G.addFoul(live, 'us', i % 2 ? '5' : '7');
  assert.equal(G.inBonusAgainst(live, 'us'), false);
  live = G.addCoachTech(live, 'us');
  assert.equal(G.teamFouls(live, 'us', 0), 5);
  assert.equal(G.inBonusAgainst(live, 'us'), true, 'the coach technical is the 5th team foul');
  assert.equal(G.toDraft(live).ourPeriods?.teamFouls[0], 5);

  let g = norup();
  g = G.setPastTeamFouls(g, 4, 1);                    // the paper shows one more team foul...
  assert.match(G.pastChecks(g).map(c => c.text).join('\n'), /Team fouls add up to 8, but the players have 7 fouls/);
  g = G.setCoachTechCount(g, 'us', 1);                // ...because of a coach technical
  assert.deepEqual(G.pastChecks(g), []);
  g = G.setCoachTechCount(g, 'us', 9);
  assert.equal(g.marks.filter(m => m.kind === 'coachTech').length, 3, 'capped at T1-T3');
  assert.match(G.pastChecks(g).map(c => c.text).join('\n'), /plus 3 coach technicals = 10/);
});

test('scoresheet check: technicals count toward the team-foul comparison', () => {
  const d = G.toDraft(G.setFoulCount(norup(), 'us', '4', 'tech', 1));
  const game = { id: 'x', ...draftToGame({ ...d, ourPeriods: { ...d.ourPeriods!, teamFouls: [3, 2, 1, 1, 1] } }) };
  assert.deepEqual(checkGame(game).filter(i => /Team-foul boxes/.test(i.message)), [], '8 team fouls = 7 personal + 1 technical');
});

test('player-totals past game: kept stats only, no periods, and a record that rebuilds the same page', () => {
  let g = G.newPastGame('pt', new Date('2026-12-02T18:00:00'));
  g = { ...g, date: '2026-11-25', site: 'away', usName: 'Norup', themName: 'Eastview' };
  g = G.setRoster(g, 'us', ['2', '14', '23', '50'].map(jersey => ({ jersey, name: 'Name stays here' })));
  g = G.addPastMark(g, 'us', '14', 0, 2); // typed in full mode first: kept on the laptop, not submitted
  g = G.setPastMode(g, 'totals');
  assert.deepEqual(G.sheetKept(g), { shooting: false, fouls: false }, 'nothing beyond points until ticked');
  g = G.setPastKept(g, { shooting: true, fouls: true });
  g = G.setPastTotal(g, '14', 'fg2', 4);
  g = G.setPastTotal(g, '14', 'fg3', 1);
  g = G.setPastTotal(g, '14', 'fta', 3);
  g = G.setPastTotal(g, '14', 'ftm', 2);
  g = G.setPastTotal(g, '14', 'fouls', 3);
  g = G.setPastTotal(g, '23', 'fg2', 2);
  g = G.setPastTotal(g, '23', 'techs', 1);
  g = G.setPastTotal(g, '23', 'fouls', 9); // clamped to 5
  g = G.setPastPlayed(g, '50', false);
  g = G.setPastOpponent(g, { score: 16, totals: null });
  assert.equal(G.score(g, 'us'), 13 + 4);
  assert.ok(G.pastChecks(g).some(c => c.text.includes('full sheet')), 'flags the unused full-sheet marks');
  assert.ok(G.pastChecks(g).some(c => c.text.includes('#23')), 'flags 5 fouls');
  const d = G.toDraft(g);
  const both = { shooting: true, fouls: true };
  assert.deepEqual(d.players, [
    { jersey: '2', periods: 0, fouls: 0, techs: 0, fg2: 0, fg3: 0, fta: 0, ftm: 0, kept: both },
    { jersey: '14', periods: 0, fouls: 3, techs: 0, fg2: 4, fg3: 1, fta: 3, ftm: 2, kept: both },
    { jersey: '23', periods: 0, fouls: 5, techs: 1, fg2: 2, fg3: 0, fta: 0, ftm: 0, kept: both },
  ], 'everyone played except #50; no points key when shooting is kept');
  assert.equal(d.ourPeriods, null);
  assert.equal(d.oppPeriods, null);
  assert.equal(d.ourScore, 17);
  assert.deepEqual(checkGame({ id: 'x', ...draftToGame(d) }).filter(i => i.level === 'error'), []);
  // Saved record: jersey numbers and the kept totals only, no marks.
  const rec = d.sheet!;
  assert.deepEqual(rec.marks, []);
  assert.deepEqual(rec.past?.totals?.kept, both);
  assert.deepEqual(rec.past?.totals?.players.map(p => p.jersey), ['2', '14', '23']);
  assert.ok(!JSON.stringify(rec).includes('Name stays here'));
  const back = G.fromSheetRecord(G.parseSheetRecord(JSON.parse(JSON.stringify(rec)))!, { id: 'x', date: g.date, site: g.site, oppScore: 16 });
  assert.ok(G.isTotalsSheet(back));
  assert.equal(G.score(back, 'us'), 17);
  assert.equal(G.score(back, 'them'), 16);
  assert.equal(G.lineFor(back, 'us', '14').points, 13);
  assert.equal(G.lineFor(back, 'us', '14').fouls, 3);
  assert.equal(G.lineFor(back, 'us', '2').inGame, true);
  assert.equal(G.lineFor(back, 'us', '50').inGame, undefined);

  // Unticking shooting: points are typed instead; the typed 2s stay on the laptop but aren't sent.
  let p = G.setPastKept(g, { shooting: false, fouls: true });
  p = G.setPastTotal(p, '14', 'points', 13);
  const dp = G.toDraft(p);
  assert.deepEqual(dp.players.find(l => l.jersey === '14'), { jersey: '14', periods: 0, fouls: 3, techs: 0, fg2: 0, fg3: 0, fta: 0, ftm: 0, points: 13, kept: { shooting: false, fouls: true } });
  assert.equal(dp.ourScore, 13);
  assert.deepEqual(dp.sheet?.past?.totals?.players.find(x => x.jersey === '14'), { jersey: '14', points: 13, fouls: 3, techs: 0 });
  assert.equal(G.score(G.setPastKept(p, both), 'us'), 17, 'ticking it again brings the typed 2s back');
  // Switching back to the full sheet brings the marks back.
  assert.equal(G.score(G.setPastMode(g, 'full'), 'us'), 2);
});

test('older points-only games become player totals that kept nothing else', () => {
  // A laptop game saved before player totals existed.
  const old = { ...G.newPastGame('old', new Date('2026-12-02T18:00:00')), rosters: { us: [{ jersey: '3', name: '' }, { jersey: '4', name: '' }], them: [] } };
  const saved = { ...old, past: { ...old.past!, mode: 'points', points: { 3: 8 } } } as unknown as G.LiveGame;
  const g = G.upgradePast(saved);
  assert.ok(G.isTotalsSheet(g));
  assert.deepEqual(G.sheetKept(g), { shooting: false, fouls: false });
  assert.equal(G.score(g, 'us'), 8);
  assert.equal(G.lineFor(g, 'us', '4').inGame, undefined, 'no entry meant didn\'t play');
  // A website record saved before player totals existed.
  const rec = G.parseSheetRecord({ version: 1, usName: 'A', themName: 'B', rosters: { us: [{ jersey: '3' }, { jersey: '4' }], them: [] }, marks: [],
    past: { running: [], teamFouls: [], points: [{ jersey: '3', points: 8 }, { jersey: 'x', points: 1 }] } })!;
  assert.deepEqual(rec.past?.totals, { kept: { shooting: false, fouls: false }, players: [{ jersey: '3', points: 8 }] });
  const back = G.fromSheetRecord(rec, { id: 'r', date: '2026-11-01', site: 'home' });
  assert.equal(G.score(back, 'us'), 8);
  // Junk in a totals record is dropped or zeroed.
  const junk = G.parseSheetRecord({ ...rec, past: { running: [], teamFouls: [], totals: { kept: { shooting: 'yes', fouls: true }, players: [{ jersey: '3', points: 8, fouls: 'two', name: 'Maya' }] } } })!;
  assert.deepEqual(junk.past?.totals, { kept: { shooting: false, fouls: true }, players: [{ jersey: '3', points: 8, fouls: 0, techs: 0 }] });
});

test('past game roster: added numbers go in jersey order, and copying a saved team keeps players already added', () => {
  assert.deepEqual(G.sortRoster([{ jersey: '12' }, { jersey: '1' }, { jersey: '00' }, { jersey: '3' }, { jersey: '0' }]).map(r => r.jersey), ['0', '00', '1', '3', '12']);
  const typed = [{ jersey: '1', name: 'New' }, { jersey: '5', name: 'Typed' }];
  const team = [{ jersey: '3', name: 'Ava' }, { jersey: '5', name: '' }, { jersey: '22', name: 'Maya' }];
  assert.deepEqual(G.mergeRoster(typed, team), [
    { jersey: '1', name: 'New' }, { jersey: '3', name: 'Ava' }, { jersey: '5', name: 'Typed' }, { jersey: '22', name: 'Maya' },
  ]);
});

test('season roster: every number that played this season, names from the laptop, home/away kept apart', () => {
  const games = [
    { site: 'home' as const, players: [{ jersey: '12' }, { jersey: '4' }, { jersey: '30' }] },
    { site: 'away' as const, players: [{ jersey: '4' }, { jersey: '21' }] },
  ];
  assert.deepEqual(G.seasonRoster(games, { homeAway: false, site: 'home', names: [{ jersey: '4', name: 'Sam' }] }),
    [{ jersey: '4', name: 'Sam' }, { jersey: '12', name: '' }, { jersey: '21', name: '' }, { jersey: '30', name: '' }]);
  assert.deepEqual(G.seasonRoster(games, { homeAway: true, site: 'away' }).map(r => r.jersey), ['4', '21']);
});
