import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

const EDITOR = '11111111-1111-4111-8111-111111111111';
const STRANGER = '22222222-2222-4222-8222-222222222222';
const setupSql = () => readFile(new URL('../supabase/scorebook_setup.sql', import.meta.url), 'utf8');

/** A local Postgres shaped like Supabase: anon/authenticated roles and auth.uid(). */
async function supabaseLike() {
  const db = new PGlite();
  await db.exec(`
    create role anon; create role authenticated;
    create schema auth;
    create table auth.users (id uuid primary key);
    create function auth.uid() returns uuid language sql stable
      as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
    insert into auth.users values ('${EDITOR}'), ('${STRANGER}');
    -- Stand-in for the other app sharing the project.
    create table public.other_app_table (id int primary key);
    insert into public.other_app_table values (1);
  `);
  return db;
}

async function as(db: PGlite, role: 'anon' | 'authenticated' | 'postgres', uid: string | null, sql: string, params: unknown[] = []) {
  await db.exec(`reset role; select set_config('test.uid', '${uid ?? ''}', false);`);
  if (role !== 'postgres') await db.exec(`set role ${role}`);
  try {
    return await db.query(sql, params);
  } finally {
    await db.exec('reset role');
  }
}

const teamInsert = "insert into scorebook.teams (slug, name) values ('smith', 'Smith 8th Grade') returning id";

test('setup runs twice and leaves the other app untouched', async () => {
  const db = await supabaseLike();
  await db.exec(await setupSql());
  await db.exec(await setupSql());
  const other = await db.query('select count(*)::int as n from public.other_app_table');
  assert.equal((other.rows[0] as { n: number }).n, 1);
  const outside = await db.query(
    "select count(*)::int as n from pg_tables where schemaname not in ('scorebook', 'auth', 'pg_catalog', 'information_schema') and tablename <> 'other_app_table'");
  assert.equal((outside.rows[0] as { n: number }).n, 0, 'no tables created outside the scorebook schema');
});

test('anyone can read, nobody but an editor can write', async () => {
  const db = await supabaseLike();
  await db.exec(await setupSql());
  await db.exec(`insert into scorebook.editors (user_id) values ('${EDITOR}')`);

  await assert.rejects(as(db, 'anon', null, teamInsert), /row-level security|permission denied/);
  await assert.rejects(as(db, 'authenticated', STRANGER, teamInsert), /row-level security/);

  const made = await as(db, 'authenticated', EDITOR, teamInsert);
  const teamId = (made.rows[0] as { id: string }).id;
  const season = await as(db, 'authenticated', EDITOR, "insert into scorebook.seasons (team_id, label) values ($1, '2026–27') returning id", [teamId]);
  const seasonId = (season.rows[0] as { id: string }).id;
  await as(db, 'authenticated', EDITOR,
    `insert into scorebook.games (season_id, played_on, opponent, site, our_score, opp_score, players)
     values ($1, '2027-01-08', 'Eastview', 'home', 4, 2, '[{"jersey":"12","periods":4,"fouls":1,"techs":0,"fg2":2,"fg3":0,"fta":0,"ftm":0}]')`, [seasonId]);

  const read = await as(db, 'anon', null, 'select t.slug, g.opponent from scorebook.games g join scorebook.seasons s on s.id = g.season_id join scorebook.teams t on t.id = s.team_id');
  assert.deepEqual(read.rows, [{ slug: 'smith', opponent: 'Eastview' }]);

  await assert.rejects(as(db, 'anon', null, 'delete from scorebook.games'), /permission denied/);
  const strangerDelete = await as(db, 'authenticated', STRANGER, 'delete from scorebook.games');
  assert.equal(strangerDelete.affectedRows, 0, 'a signed-in non-editor deletes nothing');
  const strangerUpdate = await as(db, 'authenticated', STRANGER, "update scorebook.teams set name = 'Hacked'");
  assert.equal(strangerUpdate.affectedRows, 0);
});

test('the editors list cannot be read or changed through the API roles', async () => {
  const db = await supabaseLike();
  await db.exec(await setupSql());
  await db.exec(`insert into scorebook.editors (user_id) values ('${EDITOR}')`);
  await assert.rejects(as(db, 'anon', null, 'select * from scorebook.editors'), /permission denied/);
  await assert.rejects(as(db, 'authenticated', EDITOR, 'select * from scorebook.editors'), /permission denied/);
  await assert.rejects(as(db, 'authenticated', STRANGER, `insert into scorebook.editors (user_id) values ('${STRANGER}')`), /permission denied/);
  const check = await as(db, 'authenticated', EDITOR, 'select scorebook.is_editor() as ok');
  assert.equal((check.rows[0] as { ok: boolean }).ok, true);
});

test('a player line with a name field is refused', async () => {
  const db = await supabaseLike();
  await db.exec(await setupSql());
  const team = await db.query<{ id: string }>(teamInsert);
  const season = await db.query<{ id: string }>("insert into scorebook.seasons (team_id, label) values ($1, 's') returning id", [team.rows[0].id]);
  await assert.rejects(db.query(
    `insert into scorebook.games (season_id, played_on, opponent, site, our_score, opp_score, players)
     values ($1, '2027-01-08', 'X', 'home', 0, 0, '[{"jersey":"12","name":"Maya","periods":1,"fouls":0,"techs":0,"fg2":0,"fg3":0,"fta":0,"ftm":0}]')`,
    [season.rows[0].id]), /jersey_numbers_only/);
});

test('team links must be clean lowercase slugs', async () => {
  const db = await supabaseLike();
  await db.exec(await setupSql());
  await assert.rejects(db.query("insert into scorebook.teams (slug, name) values ('Smith Team', 'x')"), /check/);
  for (const taken of ['scorekeeper', 'live', 'game', 'past']) await assert.rejects(db.query(`insert into scorebook.teams (slug, name) values ('${taken}', 'x')`), /check/);
  await assert.rejects(db.query("insert into scorebook.teams (slug, name) values ('sample-2', 'x')"), /check/);
  await db.query("insert into scorebook.teams (slug, name) values ('smith-8th', 'x')");
});

test('a saved game record may hold jersey numbers only', async () => {
  const db = await supabaseLike();
  await db.exec(await setupSql());
  const team = await db.query<{ id: string }>(teamInsert);
  const season = await db.query<{ id: string }>("insert into scorebook.seasons (team_id, label) values ($1, 's') returning id", [team.rows[0].id]);
  const insert = (sheet: unknown) => db.query(
    `insert into scorebook.games (season_id, played_on, opponent, site, our_score, opp_score, players, sheet)
     values ($1, '2027-01-08', 'X', 'home', 2, 0, '[{"jersey":"12","periods":1,"fouls":0,"techs":0,"fg2":1,"fg3":0,"fta":0,"ftm":0}]', $2)`,
    [season.rows[0].id, JSON.stringify(sheet)]);
  const ok = { version: 1, usName: 'Norup', themName: 'Eastview', rosters: { us: [{ jersey: '12' }], them: [{ jersey: '3' }] },
    marks: [{ id: 1, side: 'us', period: 0, kind: 'fg', jersey: '12', value: 2 }, { id: 2, side: 'us', period: 0, kind: 'pob', clock: '4:00', ap: 'tip' }] };
  await insert(ok);
  await assert.rejects(insert({ ...ok, rosters: { us: [{ jersey: '12', name: 'Maya' }], them: [] } }), /sheet_jersey_numbers_only/);
  await assert.rejects(insert({ ...ok, coaches: { us: 'Coach R' } }), /sheet_jersey_numbers_only/);
  // Adults typed in live setup may be saved under staff; nothing else may hide there.
  await insert({ ...ok, staff: { coaches: { us: 'Coach R', them: 'Coach P' }, scorer: 'Sam', timer: 'Lee' } });
  await insert({ ...ok, staff: { scorer: 'Sam' } });
  await assert.rejects(insert({ ...ok, staff: { players: ['Maya'] } }), /sheet_jersey_numbers_only/);
  await assert.rejects(insert({ ...ok, staff: { coaches: { us: 'Coach R', assistant: 'Maya' } } }), /sheet_jersey_numbers_only/);
  await assert.rejects(insert({ ...ok, staff: { scorer: ['Maya', 'Ava'] } }), /sheet_jersey_numbers_only/);
  await assert.rejects(insert({ ...ok, staff: { timer: 'x'.repeat(61) } }), /sheet_jersey_numbers_only/);
  await assert.rejects(insert({ ...ok, staff: 'Coach R' }), /sheet_jersey_numbers_only/);
  await assert.rejects(insert({ ...ok, marks: [{ id: 1, side: 'us', period: 0, kind: 'fg', jersey: '12', value: 2, player: 'Maya' }] }), /sheet_jersey_numbers_only/);
  await insert({ ...ok, letters: { us: 'N', them: 'EV' } });
  await assert.rejects(insert({ ...ok, letters: { us: 'Norup', them: 'E' } }), /sheet_jersey_numbers_only/);
  await assert.rejects(insert({ ...ok, letters: { us: 'N', them: 'E', coach: 'R' } }), /sheet_jersey_numbers_only/);
  // Past games: two lists of whole numbers, nothing else.
  await insert({ ...ok, past: { running: [2, 4, 5], teamFouls: [1, 0, 2, 0, 0, 0] } });
  await assert.rejects(insert({ ...ok, past: { running: [2], teamFouls: [], scorer: 'Ben' } }), /sheet_jersey_numbers_only/);
  await assert.rejects(insert({ ...ok, past: { running: ['Maya'], teamFouls: [] } }), /sheet_jersey_numbers_only/);
  await assert.rejects(insert({ ...ok, past: { running: 'Maya', teamFouls: [] } }), /sheet_jersey_numbers_only/);
});

test('points-only games: a points key in player lines and a {jersey, points} list in the record', async () => {
  const db = await supabaseLike();
  await db.exec(await setupSql());
  const team = await db.query<{ id: string }>(teamInsert);
  const season = await db.query<{ id: string }>("insert into scorebook.seasons (team_id, label) values ($1, 's') returning id", [team.rows[0].id]);
  const insert = (players: unknown, sheet: unknown) => db.query(
    `insert into scorebook.games (season_id, played_on, opponent, site, our_score, opp_score, players, sheet)
     values ($1, '2027-01-08', 'X', 'away', 9, 4, $2, $3)`,
    [season.rows[0].id, JSON.stringify(players), JSON.stringify(sheet)]);
  const line = { jersey: '12', periods: 0, fouls: 0, techs: 0, fg2: 0, fg3: 0, fta: 0, ftm: 0, points: 9 };
  const sheet = { version: 1, usName: 'Norup', themName: 'X', rosters: { us: [{ jersey: '12' }], them: [] }, marks: [],
    past: { running: [], teamFouls: [0, 0, 0, 0, 0, 0], points: [{ jersey: '12', points: 9 }] } };
  await insert([line], sheet);
  await assert.rejects(insert([{ ...line, name: 'Maya' }], sheet), /jersey_numbers_only/);
  await assert.rejects(insert([line], { ...sheet, past: { ...sheet.past, points: [{ jersey: '12', points: 9, name: 'Maya' }] } }), /sheet_jersey_numbers_only/);
  await assert.rejects(insert([line], { ...sheet, past: { ...sheet.past, points: [{ jersey: 'Maya', points: 9 }] } }), /sheet_jersey_numbers_only/);
  await assert.rejects(insert([line], { ...sheet, past: { ...sheet.past, points: [{ jersey: '12', points: 'nine' }] } }), /sheet_jersey_numbers_only/);
  await assert.rejects(insert([line], { ...sheet, past: { ...sheet.past, points: 'Maya 9' } }), /sheet_jersey_numbers_only/);
});

test('player-totals games: a kept flag in player lines and a {kept, players} list in the record', async () => {
  const db = await supabaseLike();
  await db.exec(await setupSql());
  const team = await db.query<{ id: string }>(teamInsert);
  const season = await db.query<{ id: string }>("insert into scorebook.seasons (team_id, label) values ($1, 's') returning id", [team.rows[0].id]);
  const insert = (players: unknown, sheet: unknown) => db.query(
    `insert into scorebook.games (season_id, played_on, opponent, site, our_score, opp_score, players, sheet)
     values ($1, '2027-01-08', 'X', 'away', 9, 4, $2, $3)`,
    [season.rows[0].id, JSON.stringify(players), JSON.stringify(sheet)]);
  const kept = { shooting: true, fouls: true };
  const line = { jersey: '12', periods: 0, fouls: 2, techs: 0, fg2: 3, fg3: 1, fta: 0, ftm: 0, kept };
  const totals = { kept, players: [{ jersey: '12', fg2: 3, fg3: 1, fta: 0, ftm: 0, fouls: 2, techs: 0 }] };
  const sheet = { version: 1, usName: 'Norup', themName: 'X', rosters: { us: [{ jersey: '12' }], them: [] }, marks: [],
    past: { running: [], teamFouls: [0, 0, 0, 0, 0, 0], totals } };
  await insert([line], sheet);
  await insert([{ ...line, kept: { shooting: false, fouls: false }, points: 9 }], { ...sheet, past: { ...sheet.past, totals: { kept: { shooting: false, fouls: false }, players: [{ jersey: '12', points: 9 }] } } });
  await assert.rejects(insert([{ ...line, kept: { shooting: true, fouls: true, name: 'Maya' } }], sheet), /jersey_numbers_only/);
  await assert.rejects(insert([{ ...line, kept: { shooting: 'Maya', fouls: true } }], sheet), /jersey_numbers_only/);
  await assert.rejects(insert([{ ...line, kept: 'Maya' }], sheet), /jersey_numbers_only/);
  const withTotals = (t: unknown) => ({ ...sheet, past: { ...sheet.past, totals: t } });
  await assert.rejects(insert([line], withTotals({ ...totals, players: [{ jersey: '12', fg2: 3, name: 'Maya' }] })), /sheet_jersey_numbers_only/);
  await assert.rejects(insert([line], withTotals({ ...totals, players: [{ jersey: 'Maya', fg2: 3 }] })), /sheet_jersey_numbers_only/);
  await assert.rejects(insert([line], withTotals({ ...totals, players: [{ jersey: '12', fg2: 'Maya' }] })), /sheet_jersey_numbers_only/);
  await assert.rejects(insert([line], withTotals({ ...totals, kept: { shooting: true, fouls: true, coach: 'Maya' } })), /sheet_jersey_numbers_only/);
  await assert.rejects(insert([line], withTotals({ ...totals, note: 'Maya' })), /sheet_jersey_numbers_only/);
  await assert.rejects(insert([line], withTotals('Maya')), /sheet_jersey_numbers_only/);
});

test('the action tracker record and mark click times: numbers only', async () => {
  const db = await supabaseLike();
  await db.exec(await setupSql());
  const team = await db.query<{ id: string }>(teamInsert);
  const season = await db.query<{ id: string }>("insert into scorebook.seasons (team_id, label) values ($1, 's') returning id", [team.rows[0].id]);
  const insert = (sheet: unknown) => db.query(
    `insert into scorebook.games (season_id, played_on, opponent, site, our_score, opp_score, players, sheet)
     values ($1, '2027-01-08', 'X', 'home', 2, 0, '[{"jersey":"12","periods":1,"fouls":0,"techs":0,"fg2":1,"fg3":0,"fta":0,"ftm":0}]', $2)`,
    [season.rows[0].id, JSON.stringify(sheet)]);
  const base = { version: 1, usName: 'Norup', themName: 'Eastview', rosters: { us: [{ jersey: '12' }], them: [] },
    marks: [{ id: 1, side: 'us', period: 0, kind: 'fg', jersey: '12', value: 2, at: 1765330000000 }] };
  const ev = [
    { t: 'jump', id: 1, at: 1, j: '12' }, { t: 'tipWon', id: 2, j: '4' }, { t: 'pass', id: 3, j: '12' }, { t: 'shot', id: 4, x: 250, y: 100, v: 2 },
    { t: 'make', id: 5 }, { t: 'held', id: 6, side: 'd', by: null, to: 'us' }, { t: 'inbound', id: 7, j: '12', spot: 'sL2' },
    { t: 'to', id: 8, k: 'travel' }, { t: 'miss', id: 9, reb: 'opp' }, { t: 'sub', id: 10, in: '21', out: '4' }, { t: 'keep', id: 11, key: 'v4-m1' },
    { t: 'fouled', id: 12, k: 'shoot', n: 2 }, { t: 'def', id: 13, j: '12', k: 'block' }, { t: 'dbOut', id: 14, to: 'them' },
  ];
  const track = { v: 1, id: 'abc123', date: '2027-01-08', us: 'Norup', them: 'Eastview', roster: ['4', '12', '21'], events: ev };
  await insert({ ...base, track });
  await assert.rejects(insert({ ...base, marks: [{ ...base.marks[0], at: 'noon' }] }), /sheet_jersey_numbers_only/);
  await assert.rejects(insert({ ...base, track: { ...track, roster: ['Maya'] } }), /sheet_jersey_numbers_only/);
  await assert.rejects(insert({ ...base, track: { ...track, coach: 'R' } }), /sheet_jersey_numbers_only/);
  await assert.rejects(insert({ ...base, track: { ...track, events: [{ t: 'pass', id: 1, j: 'Maya' }] } }), /sheet_jersey_numbers_only/);
  await assert.rejects(insert({ ...base, track: { ...track, events: [{ t: 'pass', id: 1, j: '12', name: 'Maya' }] } }), /sheet_jersey_numbers_only/);
  await assert.rejects(insert({ ...base, track: { ...track, events: [{ t: 'note', id: 1 }] } }), /sheet_jersey_numbers_only/);
  await assert.rejects(insert({ ...base, track: { ...track, events: [{ t: 'to', id: 1, k: 'Maya' }] } }), /sheet_jersey_numbers_only/);
  await assert.rejects(insert({ ...base, track: { ...track, events: [{ t: 'keep', id: 1, key: 'Maya Lee' }] } }), /sheet_jersey_numbers_only/);
});

test('"track" is reserved for the action tracker page', async () => {
  const db = await supabaseLike();
  await db.exec(await setupSql());
  await assert.rejects(db.query("insert into scorebook.teams (slug, name) values ('track', 'T')"));
});

// ---------------------------------------------------------------- live-game backups (Ben, 2026-12-11)

const backupState = { v: 1, date: '2027-01-08', site: 'home', createdAt: '2027-01-08T18:00:00.000Z', period: 2, acked: ['bonus:us:1', 'illegal:them:12:2'],
  teamWords: { mascot: { us: 'Hawks', them: 'Owls' } }, teamIdBy: 'mascot', absent: { us: ['4'], them: [] },
  ourTeam: { id: 't1', name: 'Norup Hawks 8th Grade Boys BBall 26-27', season: '26-27', program: 'Boys', level: '8' }, ourColors: { home: 'White', away: 'Navy' } };
const backupSheet = { version: 1, usName: 'Norup', themName: 'Eastview', rosters: { us: [{ jersey: '12' }, { jersey: '4' }], them: [{ jersey: '10' }] },
  marks: [{ id: 1, side: 'us', period: 0, kind: 'fg', jersey: '12', value: 2, at: 1700000000000 }], letters: { us: 'H', them: 'O' }, staff: { scorer: 'Pat Scorer' } };
const backupInsert = 'insert into scorebook.live_backups (id, sheet, state) values ($1, $2, $3)';

test('live backups: editors only (never public), numbers only', async () => {
  const db = await supabaseLike();
  await db.exec(await setupSql());
  await db.exec(`insert into scorebook.editors (user_id) values ('${EDITOR}')`);
  const params = (id: string, sheet: unknown = backupSheet, state: unknown = backupState) => [id, JSON.stringify(sheet), JSON.stringify(state)];

  await assert.rejects(as(db, 'anon', null, backupInsert, params('g-1')), /permission denied/);
  await assert.rejects(as(db, 'authenticated', STRANGER, backupInsert, params('g-1')), /row-level security/);
  await as(db, 'authenticated', EDITOR, backupInsert, params('g-1'));
  await as(db, 'authenticated', EDITOR,
    'insert into scorebook.live_backups (id, sheet, state) values ($1, $2, $3) on conflict (id) do update set sheet = excluded.sheet, state = excluded.state',
    params('g-1', backupSheet, { ...backupState, period: 3 }));

  await assert.rejects(as(db, 'anon', null, 'select * from scorebook.live_backups'), /permission denied/);
  const stranger = await as(db, 'authenticated', STRANGER, 'select id from scorebook.live_backups');
  assert.equal(stranger.rows.length, 0, 'a signed-in non-editor sees no backups');
  const mine = await as(db, 'authenticated', EDITOR, 'select id, state, saved_by from scorebook.live_backups');
  assert.deepEqual(mine.rows.map(r => (r as { state: { period: number } }).state.period), [3], 'upsert replaced the copy');
  assert.equal((mine.rows[0] as { saved_by: string }).saved_by, EDITOR);

  // No player names, anywhere.
  const named = { ...backupSheet, rosters: { us: [{ jersey: '12', name: 'Maya' }], them: [] } };
  await assert.rejects(as(db, 'authenticated', EDITOR, backupInsert, params('g-2', named)), /check constraint/);
  await assert.rejects(as(db, 'authenticated', EDITOR, backupInsert, params('g-3', backupSheet, { ...backupState, rosters: { us: [{ jersey: '12', name: 'Maya' }] } })), /check constraint/);
  await assert.rejects(as(db, 'authenticated', EDITOR, backupInsert, params('g-4', backupSheet, { ...backupState, absent: { us: ['Maya'], them: [] } })), /check constraint/);
  await assert.rejects(as(db, 'authenticated', EDITOR, backupInsert, params('g-5', backupSheet, { ...backupState, acked: ['Maya is out'] })), /check constraint/);
  await assert.rejects(as(db, 'authenticated', EDITOR, backupInsert, params('g-6', backupSheet, { ...backupState, ourTeam: { id: 't', name: 'x', captain: 'Maya' } })), /check constraint/);
  await assert.rejects(as(db, 'authenticated', EDITOR, backupInsert, params('bad id!')), /check constraint/);

  const gone = await as(db, 'authenticated', STRANGER, 'delete from scorebook.live_backups');
  assert.equal(gone.affectedRows, 0, 'a non-editor deletes nothing');
  const del = await as(db, 'authenticated', EDITOR, "delete from scorebook.live_backups where id = 'g-1'");
  assert.equal(del.affectedRows, 1);
});

test('varsity games: the rules key and 60/30 time-out lengths are allowed, nothing else', async () => {
  const db = await supabaseLike();
  await db.exec(await setupSql());
  const ok = (s: unknown) => db.query('select scorebook.sheet_has_no_names($1) as ok', [JSON.stringify(s)]).then(r => (r.rows[0] as { ok: boolean }).ok);
  const sheet = { version: 1, usName: 'Berkley', themName: 'Royal Oak', rosters: { us: [{ jersey: '1' }], them: [] }, rules: 'mhsaa-26-27',
    marks: [{ id: 1, side: 'us', period: 4, kind: 'timeout', clock: '3:00', len: 60 }, { id: 2, side: 'us', period: 1, kind: 'timeout', len: 30 }] };
  assert.equal(await ok(sheet), true);
  assert.equal(await ok({ ...sheet, rules: 'nba' }), false, 'unknown rules refused');
  assert.equal(await ok({ ...sheet, marks: [{ id: 1, side: 'us', period: 0, kind: 'timeout', len: 45 }] }), false, 'only 60 or 30');
  const st = (s: unknown) => db.query('select scorebook.backup_state_ok($1) as ok', [JSON.stringify(s)]).then(r => (r.rows[0] as { ok: boolean }).ok);
  const state = { v: 1, date: '2026-12-18', site: 'home', createdAt: 'x', period: 5, overtimes: 2, ourTeam: { id: 't', name: 'Berkley Bears Varsity Boys BBall 26-27', level: 'V' } };
  assert.equal(await st(state), true);
  assert.equal(await st({ ...state, overtimes: 'two' }), false);
  assert.equal(await st({ ...state, ourTeam: { id: 't', name: 'x', level: 'NBA' } }), false);
});

test('free-throw trips: a numeric trip id on marks is allowed, nothing else', async () => {
  const db = await supabaseLike();
  await db.exec(await setupSql());
  const ok = (s: unknown) => db.query('select scorebook.sheet_has_no_names($1) as ok', [JSON.stringify(s)]).then(r => (r.rows[0] as { ok: boolean }).ok);
  const ft = (id: number, trip: unknown) => ({ id, side: 'us', period: 0, kind: 'ft', jersey: '12', made: false, trip });
  const sheet = { version: 1, usName: 'Norup', themName: 'Eastview', rosters: { us: [{ jersey: '12' }], them: [] }, marks: [ft(1, 1), ft(2, 1)] };
  assert.equal(await ok(sheet), true);
  assert.equal(await ok({ ...sheet, marks: [ft(1, 'Maya')] }), false, 'a name in trip refused');
});
