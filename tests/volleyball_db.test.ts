import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

const EDITOR = '11111111-1111-4111-8111-111111111111';
const STRANGER = '22222222-2222-4222-8222-222222222222';
const sql = (f: string) => readFile(new URL(`../supabase/${f}`, import.meta.url), 'utf8');

async function db() {
  const d = new PGlite();
  await d.exec(`
    create role anon; create role authenticated;
    create schema auth;
    create table auth.users (id uuid primary key);
    create function auth.uid() returns uuid language sql stable
      as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
    insert into auth.users values ('${EDITOR}'), ('${STRANGER}');
  `);
  await d.exec(await sql('scorebook_setup.sql'));
  await d.exec(await sql('volleyball_setup.sql'));
  await d.exec(`insert into scorebook.editors (user_id) values ('${EDITOR}')`);
  return d;
}

async function as(d: PGlite, role: 'anon' | 'authenticated', uid: string | null, q: string, params: unknown[] = []) {
  await d.exec(`reset role; select set_config('test.uid', '${uid ?? ''}', false); set role ${role}`);
  try { return await d.query(q, params); } finally { await d.exec('reset role'); }
}

const goodRecord = () => ({
  version: 1, our: 'home', names: { home: 'Norup', away: 'Anderson' },
  rules: { bestOf: 3, all: true, pts: 25, capPts: 28, dec: 15, capDec: 18, tos: 2, subs: 18 },
  start: '6:00 PM', end: '7:05 PM', scorer: 'B. Scorer',
  sets: [{
    lineup: { home: ['3', '7', '10', '12', '1', '5'], away: ['2', '6', '9', '11', '13', '21'] },
    first: 'home', toss: { winner: 'away', choice: 'receive' }, started: true, done: true,
    events: [
      { t: 'rally', winner: 'home', kind: 'ace' }, { t: 'rally', winner: 'away', kind: 'rot', served: '7' }, { t: 'to', team: 'away' },
      { t: 'sub', team: 'home', pos: 2, inN: '8' }, { t: 'pen', team: 'away', code: 'Y', player: '9' },
      { t: 'pen', team: 'home', code: 'DR', player: 'coach' },
    ],
    notes: [{ txt: 'Scoreboard reset', at: 1, sc: { home: 1, away: 0 } }],
  }],
});

async function setup(d: PGlite) {
  const team = await as(d, 'authenticated', EDITOR,
    "insert into scorebook.teams (slug, name, sport) values ('norup-vb', 'Norup Volleyball', 'volleyball') returning id");
  const season = await as(d, 'authenticated', EDITOR, "insert into scorebook.seasons (team_id, label) values ($1, '2026–27') returning id",
    [(team.rows[0] as { id: string }).id]);
  return (season.rows[0] as { id: string }).id;
}
const insert = (d: PGlite, uid: string | null, seasonId: string, record: unknown, role: 'anon' | 'authenticated' = 'authenticated') =>
  as(d, role, uid, `insert into scorebook.vb_matches (season_id, played_on, opponent, site, sets_won, sets_lost, record)
    values ($1, '2026-12-04', 'Anderson', 'home', 2, 1, $2) returning id`, [seasonId, JSON.stringify(record)]);

test('volleyball setup runs twice after the basketball setup; existing teams are basketball', async () => {
  const d = await db();
  await d.exec(await sql('volleyball_setup.sql'));
  await d.query("insert into scorebook.teams (slug, name) values ('smith', 'Smith')");
  const r = await d.query("select sport from scorebook.teams where slug = 'smith'");
  assert.equal((r.rows[0] as { sport: string }).sport, 'basketball');
  await assert.rejects(d.query("insert into scorebook.teams (slug, name) values ('vb', 'x')"), /teams_slug_not_vb/);
  await assert.rejects(d.query("insert into scorebook.teams (slug, name, sport) values ('abc', 'x', 'soccer')"), /teams_sport_known/);
});

test('editors save a match; anyone reads it; strangers and anon cannot write', async () => {
  const d = await db();
  const seasonId = await setup(d);
  await insert(d, EDITOR, seasonId, goodRecord());
  await assert.rejects(insert(d, STRANGER, seasonId, goodRecord()), /row-level security/);
  await assert.rejects(insert(d, null, seasonId, goodRecord(), 'anon'), /row-level security|permission denied/);
  const read = await as(d, 'anon', null, 'select record from scorebook.vb_matches');
  assert.equal(read.rows.length, 1);
});

test('a record may hold jersey numbers only: names and unknown keys are refused', async () => {
  const d = await db();
  const seasonId = await setup(d);
  const bad: ((r: ReturnType<typeof goodRecord>) => void)[] = [
    r => { (r.sets[0].lineup.home as string[])[0] = 'Maya'; },
    r => { (r.sets[0].events[3] as Record<string, unknown>).inN = 'Ava'; },
    r => { (r.sets[0].events[4] as Record<string, unknown>).player = 'Jo'; },
    r => { (r.sets[0].events[0] as Record<string, unknown>).name = 'x'; },
    r => { (r.sets[0] as Record<string, unknown>).roster = [{ jersey: '3', name: 'Maya' }]; },
    r => { (r as Record<string, unknown>).players = ['Maya']; },
    r => { r.sets[0].lineup.home.pop(); },
    r => { r.sets[0].notes[0].txt = 'x'.repeat(201); },
    r => { (r.sets[0].events[1] as Record<string, unknown>).served = 'Maya'; },
  ];
  for (const change of bad) {
    const r = goodRecord();
    change(r);
    await assert.rejects(insert(d, EDITOR, seasonId, r), /vb_matches_record_check/);
  }
});

test('a scored match record (matchRecord) passes the database check', async () => {
  const { SAMPLE_VB_TEAM } = await import('../src/volleyball/sample.ts');
  const { matchRecord } = await import('../src/volleyball/match.ts');
  const d = await db();
  const seasonId = await setup(d);
  for (const r of SAMPLE_VB_TEAM.seasons[0].matches) {
    const m = structuredClone(r.match);
    m.sets[0].notes.push({ txt: '#6 injured, play stopped', at: 3, sc: { home: 2, away: 1 } });
    m.sets[1].toss = { winner: 'home', choice: null };
    await insert(d, EDITOR, seasonId, matchRecord(m, { start: '6:00 PM', end: '7:10 PM', scorer: 'B. Scorer', site: 'Norup gym' }));
  }
});

test('action tracker data rides in the record: jersey numbers and fixed words only', async () => {
  const { SAMPLE_VB_TEAM } = await import('../src/volleyball/sample.ts');
  const { matchRecord } = await import('../src/volleyball/match.ts');
  const d = await db();
  const seasonId = await setup(d);
  const m = SAMPLE_VB_TEAM.seasons[0].matches[0].match;
  assert.ok(m.track && m.track.sets.length);
  await insert(d, EDITOR, seasonId, matchRecord(m, {}));
  const withRef = structuredClone(m);
  withRef.track!.sets[0].events.push({ t: 'pt', srv: 'us', on: ['3', '7', '10', '12', '1', '5'], rot: 0, rally: [], end: 'ref', ref: 'overlap', by: 'them', win: 'us', sc: { us: 30, them: 30 }, bk: 4 });
  await insert(d, EDITOR, seasonId, matchRecord(withRef, {}));
  type Rec = ReturnType<typeof matchRecord> & { track: Record<string, unknown> & { sets: Record<string, unknown>[] } };
  const pt = (r: Rec) => (r.track.sets[0].events as unknown as Record<string, unknown>[]).find(e => e.t === 'pt' && (e.rally as unknown[]).length > 1)! as Record<string, unknown> & { rally: Record<string, unknown>[] };
  const bad: ((r: Rec) => void)[] = [
    r => { r.track.ours = 'Sample Owls'; },
    r => { pt(r).rally[1].num = 'Maya'; },
    r => { pt(r).rally[0].name = 'Maya'; },
    r => { pt(r).note = 'great dig by Maya'; },
    r => { (pt(r).on as string[])[0] = 'Maya'; },
    r => { pt(r).at = 'out near Maya'; },
    r => { pt(r).re = 'Maya'; },
    r => { pt(r).rally[1].hit = 'pancake'; },
    r => { pt(r).ref = 'Maya'; },
    r => { pt(r).bk = 'Maya'; },
    r => { (r.track.sets[0].lineup as string[])[0] = 'Maya'; },
  ];
  for (const change of bad) {
    const r = structuredClone(matchRecord(m, {})) as Rec;
    change(r);
    await assert.rejects(insert(d, EDITOR, seasonId, r), /vb_matches_record_check/);
  }
});
