import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gameFromRow, gameToRow, parsePeriods, parsePlayers, teamFromRow, type GameRow } from '../src/data/rows.ts';
import { SAMPLE_TEAMS } from '../src/data/sample.ts';

test('a game survives the trip to the database and back', () => {
  // Sample games carry invented tracker data beside the sheet; a real game keeps it inside its saved sheet.
  const { track: _track, ...g } = SAMPLE_TEAMS[0].seasons[0].games[0];
  const { id, ...rest } = g;
  const row = { id, ...gameToRow(rest, 'season-1') } as unknown as GameRow;
  assert.deepEqual(gameFromRow(row), g);
});

test('rows written to the database carry only jersey-number player fields', () => {
  const sneaky = { jersey: '4', name: 'Maya', periods: 1, fouls: 0, techs: 0, fg2: 0, fg3: 0, fta: 0, ftm: 0 } as never;
  const row = gameToRow({ date: '2027-01-01', opponent: ' X ', site: 'home', ourScore: 0, oppScore: 0, players: [sneaky] }, 's');
  assert.deepEqual(Object.keys(row.players[0]).sort(), ['fg2', 'fg3', 'fouls', 'fta', 'ftm', 'jersey', 'periods', 'techs']);
  assert.equal(row.opponent, 'X');
});

test('bad JSON from the database is ignored instead of breaking the page', () => {
  assert.deepEqual(parsePlayers('nope'), []);
  assert.deepEqual(parsePlayers([{ jersey: '' }, null, { jersey: '5', fg2: -3, ftm: 1.5 }]), [
    { jersey: '5', periods: 0, fouls: 0, techs: 0, fg2: 0, fg3: 0, fta: 0, ftm: 0 },
  ]);
  assert.equal(parsePeriods({ points: [1, 2], teamFouls: [] }), undefined);
  assert.deepEqual(parsePeriods({ points: [1, 2, 3, 4, 5], teamFouls: [12, 7] }), { points: [1, 2, 3, 4, 5], teamFouls: [10, 7, 0, 0, 0] });
});

test('team rows become a team with seasons oldest first and games by date', () => {
  const game = (id: string, played_on: string): GameRow => ({
    id, season_id: 's', played_on, opponent: 'X', site: 'away', our_score: 0, opp_score: 0, players: [], opponent_totals: null, our_periods: null, opp_periods: null,
  });
  const t = teamFromRow({
    id: 't', slug: 'smith', name: 'Smith', jersey_mode: 'home-away', player_links: [{ home: '4', away: '14' }],
    seasons: [
      { id: 'b', label: '2027–28', created_at: '2027-11-01T00:00:00Z', games: [] },
      { id: 'a', label: '2026–27', created_at: '2026-11-01T00:00:00Z', games: [game('g2', '2027-01-09'), game('g1', '2027-01-02')] },
    ],
  });
  assert.equal(t.jerseyMode, 'home-away');
  assert.deepEqual(t.seasons.map(s => s.label), ['2026–27', '2027–28']);
  assert.deepEqual(t.seasons[0].games.map(g => g.id), ['g1', 'g2']);
  assert.deepEqual(t.playerLinks, [{ home: '4', away: '14' }]);
});

import { findSampleGame, gamePageId, gamePageUrl } from '../src/data/games.ts';

test('game page ids and links', () => {
  const team = SAMPLE_TEAMS[0];
  const game = team.seasons[0].games.at(-1)!;
  const id = gamePageId(team, game);
  assert.equal(id, `${team.slug}-${game.id}`);
  assert.match(id, /^[a-z0-9-]+$/, 'sample links use only letters, digits and dashes');
  const view = findSampleGame(id);
  assert.equal(view?.game.id, game.id);
  assert.ok(view?.game.sheet, 'the sample live game carries its scoresheet record');
  assert.equal(findSampleGame('sample-nope'), undefined);
  assert.equal(findSampleGame(id.toUpperCase())?.game.id, game.id);
  assert.equal(gamePageId({ slug: 'smith', sample: false }, { id: 'abc' }), 'abc');
  assert.equal(gamePageUrl('1234', 'https://bball-scorebook.github.io'), 'https://bball-scorebook.github.io/game/1234');
});

test("a saved sheet's tracker record comes back as the game's tracker record", () => {
  const track = { v: 1 as const, id: 't', date: '2027-01-08', us: 'Us', them: 'X', roster: ['4'], events: [{ t: 'jump' as const, id: 1, j: '4' }] };
  const sheet = { version: 1, usName: 'Us', themName: 'X', rosters: { us: [{ jersey: '4' }], them: [] }, marks: [], track };
  const row = { id: 'x', ...gameToRow({ date: '2027-01-08', opponent: 'X', site: 'home', ourScore: 0, oppScore: 0, players: [] }, 's'), sheet } as unknown as GameRow;
  assert.deepEqual(gameFromRow(row).track, track);
});
