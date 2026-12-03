import { test } from 'node:test';
import assert from 'node:assert/strict';
import { identify, playerTotals, teamSummary, linePoints, ftPct, missingStats } from '../src/stats/season.ts';
import { checkGame } from '../src/stats/validate.ts';
import { SAMPLE_TEAMS } from '../src/data/sample.ts';
import type { Game, PlayerLine, Season } from '../src/stats/types.ts';

const line = (jersey: string, o: Partial<PlayerLine> = {}): PlayerLine => ({
  jersey, periods: 1, fouls: 0, techs: 0, fg2: 0, fg3: 0, fta: 0, ftm: 0, ...o,
});

const game = (id: string, site: 'home' | 'away', players: PlayerLine[], oppScore: number, extra: Partial<Game> = {}): Game => ({
  id, date: '2027-01-0' + id.slice(-1), opponent: 'Test', site,
  ourScore: players.reduce((s, l) => s + linePoints(l), 0), oppScore, players, ...extra,
});

test('points come from 2s, 3s and made free throws', () => {
  assert.equal(linePoints({ fg2: 3, fg3: 2, ftm: 4 }), 16);
  assert.equal(ftPct(0, 0), null);
  assert.equal(ftPct(3, 4), 0.75);
});

test('single mode: the jersey number is the player, home or away', () => {
  assert.deepEqual(identify('12', 'home', 'single', []), identify('12', 'away', 'single', []));
});

test('home-away mode joins linked numbers and leaves unlinked away numbers separate', () => {
  const links = [{ home: '12', away: '21' }];
  assert.equal(identify('12', 'home', 'home-away', links).key, identify('21', 'away', 'home-away', links).key);
  assert.equal(identify('21', 'away', 'home-away', links).label, '#12 / #21');
  assert.equal(identify('30', 'away', 'home-away', links).label, '#30 (away)');
  assert.notEqual(identify('30', 'away', 'home-away', links).key, identify('30', 'home', 'home-away', links).key);
});

test('player totals add across games and count only games played', () => {
  const season: Season = { id: 's', label: 's', games: [
    game('g1', 'home', [line('12', { fg2: 2, fg3: 1, fta: 4, ftm: 3, fouls: 2, periods: 4 }), line('5', { periods: 0 })], 30),
    game('g2', 'away', [line('21', { fg2: 1, fta: 2, ftm: 0, fouls: 1, periods: 3 })], 40),
  ] };
  const totals = playerTotals(season, 'home-away', [{ home: '12', away: '21' }]);
  assert.equal(totals.length, 1, 'a player who did not play is left out');
  const p = totals[0];
  assert.equal(p.games, 2);
  assert.equal(p.periods, 7);
  assert.equal(p.fouls, 3);
  assert.equal(p.points, 2 * 2 + 3 + 3 + 2);
  assert.equal(p.ppg, 6);
  assert.equal(p.ftPct, 0.5);
});

test('team summary keeps the record and opponent totals as team totals', () => {
  const season: Season = { id: 's', label: 's', games: [
    game('g1', 'home', [line('1', { fg2: 10 })], 15, { opponentTotals: { fg2: 6, fg3: 1, fta: 2, ftm: 0, fouls: 9, techs: 0 } }),
    game('g2', 'away', [line('1', { fg2: 5 })], 12),
  ] };
  const s = teamSummary(season);
  assert.equal(s.wins, 1);
  assert.equal(s.losses, 1);
  assert.equal(s.team.points, 30);
  assert.equal(s.opponents.points, 27, 'points allowed use every final score');
  assert.equal(s.opponentDetailGames, 1);
  assert.equal(s.opponents.fouls, 9);
});

test('checks flag a score that does not match the player lines', () => {
  const g = { ...game('g1', 'home', [line('1', { fg2: 2 })], 10), ourScore: 6 };
  assert.ok(checkGame(g).some(i => i.where === 'Team' && i.level === 'error'));
});

test('checks flag more free throws made than attempted, and duplicate numbers', () => {
  const g = game('g1', 'home', [line('1', { fta: 1, ftm: 2 }), line('1')], 0);
  const msgs = checkGame(g).map(i => i.message).join(' ');
  assert.match(msgs, /more than attempted/);
  assert.match(msgs, /appears twice/);
});

test('sample data passes every scoresheet check', () => {
  for (const team of SAMPLE_TEAMS) {
    for (const season of team.seasons) {
      for (const g of season.games) assert.deepEqual(checkGame(g).filter(i => i.level === 'error'), [], `${team.slug} ${g.id}`);
    }
  }
});

test('sample games never end tied', () => {
  for (const team of SAMPLE_TEAMS) for (const s of team.seasons) for (const g of s.games) assert.notEqual(g.ourScore, g.oppScore, `${team.slug} ${g.id}`);
});

import { periodSummary, playerGameLog } from '../src/stats/season.ts';

test('per-period rates and foul trouble', () => {
  const season: Season = { id: 's', label: 's', games: [
    game('g1', 'home', [line('7', { fg2: 4, periods: 2, fouls: 4 })], 1),
    game('g2', 'home', [line('7', { fg2: 2, periods: 4, fouls: 2 })], 1),
  ] };
  const [p] = playerTotals(season, 'single', []);
  assert.equal(p.pointsPerPeriod, 12 / 6);
  assert.equal(p.foulsPerPeriod, 1);
  assert.equal(p.foulTroubleGames, 1);
});

test('per-period rates skip games without periods played (older-book scans)', () => {
  const season: Season = { id: 's', label: 's', games: [
    game('g1', 'home', [line('7', { fg2: 4, periods: 2, fouls: 2 })], 1),
    game('g2', 'home', [line('7', { fg2: 5, periods: 0, fouls: 3 })], 1),
  ] };
  const [p] = playerTotals(season, 'single', []);
  assert.equal(p.games, 2);
  assert.equal(p.points, 18);
  assert.equal(p.pointsPerPeriod, 8 / 2, 'only the game with periods recorded');
  assert.equal(p.foulsPerPeriod, 1);
});

test('game log joins home and away numbers, oldest first', () => {
  const season: Season = { id: 's', label: 's', games: [
    game('g2', 'away', [line('21', { fg2: 1 })], 1, { date: '2027-01-09' }),
    game('g1', 'home', [line('12', { fg3: 1 })], 1, { date: '2027-01-02' }),
  ] };
  const log = playerGameLog(season, '#12', 'home-away', [{ home: '12', away: '21' }]);
  assert.deepEqual(log.map(e => [e.game.id, e.points]), [['g1', 3], ['g2', 2]]);
});

test('period summary averages each period and counts bonus periods', () => {
  const p = (points: number[], teamFouls: number[]) => ({ points, teamFouls });
  const season: Season = { id: 's', label: 's', games: [
    game('g1', 'home', [line('1', { fg2: 10 })], 10, { ourPeriods: p([4, 4, 4, 4, 4], [1, 2, 3, 4, 5]), oppPeriods: p([2, 2, 2, 2, 2], [5, 0, 0, 0, 0]) }),
    game('g2', 'home', [line('1', { fg2: 10 })], 12, { ourPeriods: p([2, 4, 4, 4, 6], [1, 2, 3, 4, 5]), oppPeriods: p([4, 2, 2, 2, 2], [5, 5, 0, 0, 0]) }),
    game('g3', 'home', [line('1', { fg2: 1 })], 0),
  ] };
  const { rows, games } = periodSummary(season);
  assert.equal(games, 2, 'only games with both teams’ period numbers count');
  assert.equal(rows.length, 5, 'no overtime row without an overtime game');
  assert.equal(rows[0].ourPoints, 3);
  assert.equal(rows[0].oppPoints, 3);
  assert.equal(rows[4].ourBonus, 2);
  assert.equal(rows[0].oppBonus, 2);
  assert.equal(rows[1].oppBonus, 1);
});

test('checks flag period scores that do not add up to the final score', () => {
  const g = game('g1', 'home', [line('1', { fg2: 5 })], 0, { ourPeriods: { points: [2, 2, 2, 2, 1], teamFouls: [0, 0, 0, 0, 0] } });
  assert.ok(checkGame(g).some(i => i.where === 'Team periods' && /add up to 9/.test(i.message)));
  const bad = game('g1', 'home', [line('1', { fg2: 5 })], 0, { ourPeriods: { points: [2, 2, 2, 2, 2], teamFouls: [11, 0, 0, 0, 0] } });
  assert.ok(checkGame(bad).some(i => /0 to 10/.test(i.message)));
});

test('points-only games count in points, games and PPG but not in per-period, foul or shooting numbers', () => {
  const full = game('g1', 'home', [line('12', { periods: 2, fg2: 2, fouls: 2 }), line('5', { periods: 1, fg3: 1 })], 3);
  const po = (j: string, points: number) => line(j, { periods: 0, points });
  const pointsOnly = game('g2', 'away', [po('12', 10), po('5', 0)], 20);
  const season: Season = { id: 's', label: 's', games: [full, pointsOnly] };
  assert.equal(pointsOnly.ourScore, 10, 'points-only lines add up to the score');
  assert.deepEqual(checkGame(pointsOnly), []);
  const p12 = playerTotals(season, 'single', []).find(p => p.key === '#12')!;
  assert.equal(p12.points, 14);
  assert.equal(p12.games, 2);
  assert.equal(p12.ppg, 7);
  assert.equal(p12.pointsPerPeriod, 2, 'only the full game: 4 points in 2 periods');
  assert.equal(p12.foulsPerPeriod, 1);
  assert.equal(p12.fg2, 2);
  assert.equal(p12.totalsOnlyGames, 1);
  const p5 = playerTotals(season, 'single', []).find(p => p.key === '#5')!;
  assert.equal(p5.games, 2, 'a 0 entered on a points-only sheet still means the player played');
  const t = teamSummary(season);
  assert.equal(t.team.points, 17);
  assert.equal(t.ourShootingGames, 1);
  assert.equal(t.ourFoulGames, 1);
  assert.equal(t.team.games, 2);
});

test('totals-only games count each stat only where the sheet kept it, and never in periods', () => {
  const full = game('g1', 'home', [line('12', { periods: 2, fg2: 2, fouls: 2, fta: 2, ftm: 1 })], 5);
  const both = { shooting: true, fouls: true };
  const kept = (j: string, o: Partial<PlayerLine>) => line(j, { periods: 0, kept: both, ...o });
  // Shooting and fouls kept: points come from 2s, 3s and free throws.
  const g2 = game('g2', 'away', [kept('12', { fg2: 3, fg3: 1, fta: 4, ftm: 2, fouls: 3, techs: 1 }), kept('5', {})], 11);
  // Fouls only: points typed, shooting unknown.
  const g3 = game('g3', 'home', [line('12', { periods: 0, points: 6, fouls: 1, kept: { shooting: false, fouls: true } })], 6);
  const season: Season = { id: 's', label: 's', games: [full, g2, g3] };
  assert.deepEqual(checkGame(g2), []);
  assert.deepEqual(checkGame(g3), []);
  const p12 = playerTotals(season, 'single', []).find(p => p.key === '#12')!;
  assert.equal(p12.points, 5 + 11 + 6);
  assert.equal(p12.games, 3);
  assert.equal(p12.fg2, 2 + 3);
  assert.equal(p12.fta, 2 + 4);
  assert.equal(p12.ftPct, 3 / 6);
  assert.equal(p12.fouls, 2 + 3 + 1);
  assert.equal(p12.techs, 1);
  assert.equal(p12.pointsPerPeriod, 2.5, 'per-period rates use only the full game');
  assert.equal(p12.foulsPerPeriod, 1);
  assert.equal(p12.totalsOnlyGames, 2);
  const p5 = playerTotals(season, 'single', []).find(p => p.key === '#5')!;
  assert.equal(p5.games, 1, 'a row with nothing but zeros still played on a totals sheet');
  const t = teamSummary(season);
  assert.equal(t.ourShootingGames, 2, 'g3 kept no shooting');
  assert.equal(t.ourFoulGames, 3);
  assert.deepEqual(missingStats(season.games), { totalsOnly: 2, noShooting: 1, noFouls: 0 });
  const log = playerGameLog(season, '#12', 'single', []);
  assert.deepEqual(log.map(e => e.points), [5, 11, 6]);
});
