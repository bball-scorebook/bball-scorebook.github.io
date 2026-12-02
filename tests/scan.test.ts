import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parsePageScan, sideFromScan, PAGE_SCAN_SCHEMA, type PageScan } from '../src/scan/extraction.ts';
import { scanHandler } from '../supabase/functions/scorebook-scan/handler.ts';

const page = (over: Partial<PageScan> = {}): PageScan => ({
  date: '2027-01-08',
  players: [
    { jersey: '12', periodsPlayed: 4, personalFouls: 2, technicals: 0, fg2: 3, fg3: 1, fta: 4, ftm: 2, writtenPoints: 11 },
    { jersey: '5', periodsPlayed: 3, personalFouls: 1, technicals: null, fg2: 1, fg3: 0, fta: 0, ftm: 0, writtenPoints: 2 },
  ],
  teamTotals: { fg2: 4, fg3: 1, fta: 4, ftm: 2, points: 13 },
  periodScoreBoxes: { first: 2, second: 5, halftime: 9, fourth: 11, final: 13 },
  teamFoulsByPeriod: [0, 1, 0, 2, 0],
  runningScore: 13,
  warnings: [],
  ...over,
});

test('a clean page becomes a draft with period points from the running boxes', () => {
  const { side, notes } = sideFromScan(page(), 'Our team');
  assert.deepEqual(notes, []);
  assert.equal(side.score, 13);
  assert.deepEqual(side.periods?.points, [2, 3, 4, 2, 2]);
  assert.deepEqual(side.periods?.teamFouls, [0, 1, 0, 2, 0]);
  assert.equal(side.totals.fouls, 3);
  assert.equal(side.players[1].techs, 0);
});

test('mismatches and unread values are reported, never silently changed', () => {
  const p = page({
    players: [{ jersey: '12', periodsPlayed: null, personalFouls: 2, technicals: 0, fg2: 3, fg3: 1, fta: 4, ftm: 2, writtenPoints: 12 }],
    periodScoreBoxes: { first: 2, second: 9, halftime: 5, fourth: 11, final: 13 },
    runningScore: 14,
  });
  const { side, notes } = sideFromScan(p, 'Our team');
  const all = notes.join('\n');
  assert.match(all, /#12: could not read periodsPlayed/);
  assert.match(all, /TP is written as 12, but .* make 11/);
  assert.match(all, /running score reaches 14, but FINAL SCORE says 13/);
  assert.match(all, /go down at some point/);
  assert.equal(side.score, 13, 'the final score box is used as written');
});

test('missing period boxes leave period numbers out', () => {
  const { side, notes } = sideFromScan(page({ periodScoreBoxes: { first: 2, second: null, halftime: 9, fourth: 11, final: 13 } }), 'Opponent');
  assert.equal(side.periods, undefined);
  assert.match(notes.join(' '), /Opponent: not every period score box/);
});

test('model output is cleaned: names dropped, silly values nulled', () => {
  const s = parsePageScan({
    date: 'Jan 8', runningScore: 9999,
    players: [{ jersey: '#12', name: 'Maya', periodsPlayed: 9, personalFouls: 2, fg2: 3 }, { jersey: 23, fg2: 1 }],
    teamFoulsByPeriod: [1, 2, 3], warnings: ['smudge', 42],
  });
  assert.equal(s.date, null);
  assert.equal(s.runningScore, null);
  assert.equal(s.players[0].jersey, null, '"#12" is not a clean number, so it is left for review');
  assert.equal(s.players[0].periodsPlayed, null);
  assert.ok(!('name' in s.players[0]));
  assert.equal(s.players[1].jersey, '23');
  assert.deepEqual(s.teamFoulsByPeriod, [1, 2, 3, null, null]);
  assert.deepEqual(s.warnings, ['smudge']);
});

test('the schema asks for no name field anywhere', () => {
  assert.doesNotMatch(JSON.stringify(PAGE_SCAN_SCHEMA), /"name"/);
});

// ------------------------------------------------------------------ the Supabase function

const ORIGIN = 'https://bball-scorebook.github.io';
const env = (extra: Record<string, string> = {}) => (k: string) => ({ SUPABASE_URL: 'https://x.supabase.co', SUPABASE_ANON_KEY: 'anon', OPENAI_API_KEY: 'sk-test', ...extra } as Record<string, string>)[k];
const fakeClient = (opts: { user?: boolean; editor?: boolean }) => () => ({
  auth: { getUser: async () => (opts.user === false ? { data: { user: null }, error: { message: 'no' } } : { data: { user: { id: 'u' } }, error: null }) },
  schema: () => ({ rpc: async () => ({ data: opts.editor ?? true, error: null }) }),
});
const req = (body: unknown, headers: Record<string, string> = {}) => new Request('https://x.supabase.co/functions/v1/scorebook-scan', {
  method: 'POST', body: JSON.stringify(body), headers: { origin: ORIGIN, authorization: 'Bearer token', 'content-type': 'application/json', ...headers },
});
const photo = { mime: 'image/jpeg', image: 'aGVsbG8=' };
const openaiOk = (out: unknown) => (async () => new Response(JSON.stringify({ status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify(out) }] }] }), { status: 200 })) as unknown as typeof fetch;

test('function: sign-in, editor and origin are required', async () => {
  const never = (async () => { throw new Error('OpenAI must not be called'); }) as unknown as typeof fetch;
  assert.equal((await scanHandler(env(), fakeClient({}), never)(req(photo, { authorization: '' }))).status, 401);
  assert.equal((await scanHandler(env(), fakeClient({ user: false }), never)(req(photo))).status, 401);
  assert.equal((await scanHandler(env(), fakeClient({ editor: false }), never)(req(photo))).status, 403);
  assert.equal((await scanHandler(env(), fakeClient({}), never)(req(photo, { origin: 'https://evil.example' }))).status, 403);
  assert.equal((await scanHandler(env(), fakeClient({}), never)(req({ mime: 'image/gif', image: 'aGVsbG8=' }))).status, 400);
});

test('function: sends the photo with store:false and returns the cleaned scan', async () => {
  let sent: any;
  const fetcher = (async (_url: string, init: RequestInit) => { sent = JSON.parse(String(init.body)); return (openaiOk(page()) as unknown as () => Promise<Response>)(); }) as unknown as typeof fetch;
  const res = await scanHandler(env(), fakeClient({}), fetcher)(req(photo));
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('access-control-allow-origin'), ORIGIN);
  const json = await res.json() as { scan: PageScan; model: string };
  assert.equal(json.scan.players.length, 2);
  assert.equal(json.model, 'gpt-4.1-mini');
  assert.equal(sent.store, false);
  assert.equal(sent.text.format.strict, true);
  assert.match(sent.input[0].content[1].image_url, /^data:image\/jpeg;base64,aGVsbG8=$/);
});

test('function: OpenAI errors become plain messages without the provider body', async () => {
  const fetcher = (async () => new Response('secret provider detail', { status: 401 })) as unknown as typeof fetch;
  const res = await scanHandler(env(), fakeClient({}), fetcher)(req(photo));
  const text = await res.text();
  assert.equal(res.status, 502);
  assert.match(text, /OPENAI_API_KEY/);
  assert.doesNotMatch(text, /secret provider detail/);
});

test('function: extra allowed origins can be configured for testing', async () => {
  const res = await scanHandler(env({ SCOREBOOK_ALLOWED_ORIGINS: `${ORIGIN},http://localhost:5173` }), fakeClient({}), openaiOk(page()))(req(photo, { origin: 'http://localhost:5173' }));
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('access-control-allow-origin'), 'http://localhost:5173');
});

import { applyScan, blankDraft, draftToGame } from '../src/scan/draft.ts';
import { linePoints } from '../src/stats/season.ts';
import { checkGame } from '../src/stats/validate.ts';

test('scanning both pages fills a draft that passes the scoresheet checks', () => {
  const ours = page();
  const theirs = page({
    players: [{ jersey: '3', periodsPlayed: 5, personalFouls: 4, technicals: 0, fg2: 4, fg3: 0, fta: 2, ftm: 1, writtenPoints: 9 }],
    teamTotals: { fg2: 4, fg3: 0, fta: 2, ftm: 1, points: 9 },
    periodScoreBoxes: { first: 3, second: 3, halftime: 5, fourth: 7, final: 9 },
    runningScore: 9,
  });
  let d = blankDraft('');
  d = applyScan(d, { layout: 'current', scan: ours }, 'ours').draft;
  d = applyScan(d, { layout: 'current', scan: theirs }, 'opp').draft;
  const g = { id: 'new', ...draftToGame({ ...d, opponent: 'Eastview' }) };
  assert.equal(g.date, '2027-01-08', 'date taken from the sheet when not typed');
  assert.equal(g.ourScore, 13);
  assert.equal(g.oppScore, 9);
  assert.equal(g.opponentTotals?.fouls, 4);
  assert.deepEqual(checkGame(g).filter(i => i.level === 'error'), []);
});

test('rows without a jersey number are not saved', () => {
  const g = draftToGame({ ...blankDraft('2027-01-01'), players: [{ jersey: ' ', periods: 1, fouls: 0, techs: 0, fg2: 0, fg3: 0, fta: 0, ftm: 0 }] });
  assert.deepEqual(g.players, []);
});

import { MAX_TEAM_FOULS } from '../src/scan/extraction.ts';
import { TEAM_FOUL_BOXES } from '../src/stats/types.ts';
import { readFileSync } from 'node:fs';

test('the scan function only imports files it can bundle', () => {
  assert.equal(MAX_TEAM_FOULS, TEAM_FOUL_BOXES, 'the shared scan file and the stats model agree on team-foul boxes');
  for (const f of ['handler.ts', 'index.ts']) {
    const code = readFileSync(new URL(`../supabase/functions/scorebook-scan/${f}`, import.meta.url), 'utf8');
    for (const m of code.matchAll(/from '(\.[^']+)'/g)) assert.ok(!m[1].startsWith('../../'), `${f} imports ${m[1]} from outside supabase/functions`);
  }
  for (const f of ['pageScan.ts', 'olderPageScan.ts']) {
    const shared = readFileSync(new URL(`../supabase/functions/_shared/${f}`, import.meta.url), 'utf8');
    assert.doesNotMatch(shared, /from '/, `the shared scan file ${f} imports nothing`);
  }
});

// ------------------------------------------------------------------ older 4-quarter book

import { parseOlderPageScan, sideFromOlderScan, OLDER_PAGE_SCAN_SCHEMA, type OlderPageScan } from '../src/scan/extraction.ts';

type Marks = Partial<Record<'p1' | 'p2' | 'p3' | 'p4' | 'p5' | 'ot', [number, number, number, number]>>;
type Quarters = [number, number, number, number];
const oldRow = (jersey: string, marks: Marks, writtenPoints: number | null, fouls = 0, quarters: Quarters = [0, 1, 0, 0]) => {
  const cell = (m?: [number, number, number, number]) => ({ twos: m?.[0] ?? 0, threes: m?.[1] ?? 0, ftMade: m?.[2] ?? 0, ftMissed: m?.[3] ?? 0 });
  return {
    jersey, personalFouls: fouls, technicals: 0,
    quartersPlayed: { q1: quarters[0], q2: quarters[1], q3: quarters[2], q4: quarters[3] },
    periods: { p1: cell(marks.p1), p2: cell(marks.p2), p3: cell(marks.p3), p4: cell(marks.p4), p5: cell(marks.p5), ot: cell(marks.ot) },
    summary: { fg2: null, fg3: null, fta: null, ftm: null }, writtenPoints,
  };
};

/** Ben's older-book page (Norup, final 31): marks as written, [2s, 3s, FT made, FT missed]. */
const norupPage = (over: Partial<OlderPageScan> = {}): OlderPageScan => ({
  players: [
    oldRow('2', { p3: [1, 0, 0, 0] }, 2),
    oldRow('3', {}, 0, 3),
    oldRow('4', { p3: [1, 0, 0, 0] }, 2),
    oldRow('14', { p1: [1, 0, 0, 0], p4: [1, 0, 1, 1], p5: [0, 1, 0, 0] }, 8, 1),
    oldRow('20', { p3: [1, 0, 0, 0] }, 2, 1),
    oldRow('23', { p2: [3, 0, 0, 0], p3: [0, 0, 1, 1] }, 7, 3, [0, 2, 1, 1]),
    oldRow('32', { p4: [1, 0, 0, 0], p5: [1, 0, 0, 0] }, 4, 2),
    oldRow('35', { p5: [1, 0, 0, 0] }, 2, 1),
    oldRow('43', { p4: [1, 0, 0, 0] }, 2, 2),
    oldRow('50', { p5: [1, 0, 0, 0] }, 2),
  ],
  secondQuarterSplit: true, finalScore: 31, teamTotalPoints: 31, runningScore: 31,
  teamFoulsByPeriod: [3, 2, 1, 1, 7], warnings: [],
  ...over,
});

test('older book: points, free throws and period scores come from the period marks', () => {
  const { side, notes } = sideFromOlderScan(norupPage(), 'Our team');
  assert.deepEqual(notes, []);
  assert.equal(side.score, 31);
  assert.deepEqual(side.periods?.points, [2, 6, 7, 7, 9], 'no overtime column used, so 5 periods');
  assert.deepEqual(side.periods?.teamFouls, [3, 2, 1, 1, 7], '5th period from the tally');
  const p14 = side.players.find(l => l.jersey === '14')!;
  assert.deepEqual({ fg2: p14.fg2, fg3: p14.fg3, fta: p14.fta, ftm: p14.ftm }, { fg2: 2, fg3: 1, fta: 2, ftm: 1 });
  assert.equal(side.players.find(l => l.jersey === '2')!.periods, 1, 'one slash through 2Q');
  assert.equal(side.players.find(l => l.jersey === '23')!.periods, 4, 'an X in 2Q counts as two, plus 3Q and 4Q');
  assert.equal(side.players.reduce((s, l) => s + linePoints(l), 0), 31);
});

test('older book: disagreements with what was written are noted, never fixed', () => {
  const p = norupPage({ secondQuarterSplit: false, runningScore: 33, teamFoulsByPeriod: [3, 2, 1, 1, null] });
  p.players[3] = { ...p.players[3], writtenPoints: 9, summary: { fg2: 3, fg3: null, fta: null, ftm: null } };
  p.players[0] = { ...p.players[0], periods: { ...p.players[0].periods, p3: { twos: null, threes: 0, ftMade: 0, ftMissed: 0 } } };
  p.players[2] = { ...p.players[2], quartersPlayed: { q1: 0, q2: null, q3: 0, q4: 0 } };
  const { side, notes } = sideFromOlderScan(p, 'Our team');
  const all = notes.join('\n');
  assert.match(all, /no line splits the 2ND QTR column/);
  assert.match(all, /running score reaches 33, but FINAL SCORE says 31/);
  assert.match(all, /#14: TP is written as 9, but the marks .* make 8/);
  assert.match(all, /#14: the scoring summary says FG2 3, but the period marks make 2/);
  assert.match(all, /#2: could not read every mark in P3/);
  assert.match(all, /no 5th-period team-foul tally/);
  assert.match(all, /#4: could not read every QUARTERS PLAYED box/);
  assert.match(all, /TEAM TOTALS TP is written as 31, but the period marks make 29/);
  assert.equal(side.score, 31, 'the final score box is used as written');
});

test('older book: overtime marks add a 6th period', () => {
  const p = norupPage();
  p.players[1] = oldRow('3', { ot: [1, 0, 0, 0] }, 2, 3);
  assert.deepEqual(sideFromOlderScan(p, 'Our team').side.periods?.points, [2, 6, 7, 7, 9, 2]);
});

test('older book: a scanned game fills a draft that passes the checks', () => {
  let d = blankDraft('2026-11-20');
  d = applyScan(d, { layout: 'older', scan: norupPage() }, 'ours').draft;
  const g = { id: 'new', ...draftToGame({ ...d, opponent: 'Eastview', oppScore: 20 }) };
  assert.equal(g.ourScore, 31);
  assert.deepEqual(checkGame(g).filter(i => i.level === 'error'), []);
});

test('older book: model output is cleaned and the schema has no name field', () => {
  const s = parseOlderPageScan({
    players: [{ jersey: '12', name: 'Ben', personalFouls: 9, quartersPlayed: { q1: 2, q2: 2, q3: 1 }, periods: { p1: { twos: 2, threes: 0, ftMade: -1, ftMissed: 0 } } }],
    teamFoulsByPeriod: [6, 2, 1, 1, 12], finalScore: 31,
  });
  assert.ok(!('name' in s.players[0]));
  assert.equal(s.players[0].personalFouls, null);
  assert.equal(s.players[0].periods.p1.ftMade, null);
  assert.equal(s.players[0].periods.p5.twos, null, 'missing cells are unread, not zero');
  assert.deepEqual(s.players[0].quartersPlayed, { q1: null, q2: 2, q3: 1, q4: null }, 'only 2Q may hold two strokes');
  assert.deepEqual(s.teamFoulsByPeriod, [null, 2, 1, 1, null], 'periods 1-4 have 5 boxes; the tally caps at 10');
  assert.doesNotMatch(JSON.stringify(OLDER_PAGE_SCAN_SCHEMA), /"name"/);
});

test('function: layout "older" sends the older-book instructions and schema', async () => {
  let sent: any;
  const fetcher = (async (_url: string, init: RequestInit) => { sent = JSON.parse(String(init.body)); return (openaiOk(norupPage()) as unknown as () => Promise<Response>)(); }) as unknown as typeof fetch;
  const res = await scanHandler(env(), fakeClient({}), fetcher)(req({ ...photo, layout: 'older' }));
  assert.equal(res.status, 200);
  const json = await res.json() as { layout: string; scan: OlderPageScan };
  assert.equal(json.layout, 'older');
  assert.equal(json.scan.players.length, 10);
  assert.equal(sent.text.format.name, 'scorebook_older_page_v1');
  assert.match(sent.input[0].content[0].text, /FILLED-IN dot or circle is a MADE free throw/);
  const plain = await (await scanHandler(env(), fakeClient({}), openaiOk(page()))(req(photo))).json() as { layout: string };
  assert.equal(plain.layout, 'current', 'no layout means the Norup book');
});
