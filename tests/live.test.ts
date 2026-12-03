import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  addCoachTech, addFieldGoal, addFoul, addFreeThrow, addTech, addTimeout, cycleFieldGoal, cycleFreeThrow,
  inBonusAgainst, lineFor, newGame, periodPoints, runningScore, score, setPeriod, setRoster, teamFouls, toDraft, togglePlayed,
  type LiveGame,
} from '../src/live/game.ts';
import { checkGame } from '../src/stats/validate.ts';
import { draftToGame } from '../src/scan/draft.ts';

const start = (): LiveGame => {
  let g = newGame('t', new Date('2027-01-08T18:00:00'));
  g = { ...g, usName: 'Norup', themName: 'Eastview' };
  g = setRoster(g, 'us', [{ jersey: '12', name: 'Maya' }, { jersey: '3', name: 'Ava' }, { jersey: '12', name: 'dup' }]);
  g = setRoster(g, 'them', [{ jersey: '10', name: '' }, { jersey: '#4', name: '' }]);
  return g;
};
const last = (g: LiveGame) => g.marks[g.marks.length - 1].id;

test('rosters keep digits only and drop duplicate numbers', () => {
  const g = start();
  assert.deepEqual(g.rosters.us.map(r => r.jersey), ['12', '3']);
  assert.deepEqual(g.rosters.them.map(r => r.jersey), ['10', '4']);
});

test('field goal taps cycle 2 → 3 → gone; free throws O → ⊗ → gone', () => {
  let g = addFieldGoal(start(), 'us', '12');
  const fg = last(g);
  assert.equal(score(g, 'us'), 2);
  g = cycleFieldGoal(g, fg);
  assert.equal(score(g, 'us'), 3);
  g = cycleFieldGoal(g, fg);
  assert.equal(score(g, 'us'), 0);

  g = addFreeThrow(g, 'us', '12');
  const ft = last(g);
  assert.deepEqual([lineFor(g, 'us', '12').fta, score(g, 'us')], [1, 0]);
  g = cycleFreeThrow(g, ft);
  assert.deepEqual([lineFor(g, 'us', '12').ftm, score(g, 'us')], [1, 1]);
  g = cycleFreeThrow(g, ft);
  assert.equal(lineFor(g, 'us', '12').fta, 0);
});

test('anything a player does in a period marks them as having played it', () => {
  let g = addFieldGoal(start(), 'us', '12');
  g = setPeriod(g, 2);
  g = addFoul(g, 'us', '12');
  g = addFoul(g, 'us', '12');
  assert.deepEqual(lineFor(g, 'us', '12').playedIn, [0, 2]);
  assert.equal(lineFor(g, 'us', '12').periods, 2);
  g = togglePlayed(g, 'us', '3');
  assert.equal(lineFor(g, 'us', '3').periods, 1);
  g = togglePlayed(g, 'us', '3');
  assert.equal(lineFor(g, 'us', '3').periods, 0);
});

test('overtime is shown and scored, but not counted as a period played', () => {
  let g = setPeriod(start(), 5);
  g = addFieldGoal(g, 'us', '12');
  assert.equal(periodPoints(g, 'us').length, 6);
  assert.equal(periodPoints(g, 'us')[5], 2);
  assert.equal(lineFor(g, 'us', '12').periods, 0);
});

test('fouls stop at 5, techs at 2, regulation time-outs at 4, coach techs at 3', () => {
  let g = start();
  for (let i = 0; i < 7; i++) { g = addFoul(g, 'them', '10'); g = addTech(g, 'them', '10'); g = addTimeout(g, 'them'); g = addCoachTech(g, 'them'); }
  const l = lineFor(g, 'them', '10');
  assert.equal(l.fouls, 5);
  assert.equal(l.techs, 2);
  assert.equal(g.marks.filter(m => m.kind === 'timeout').length, 4);
  assert.equal(g.marks.filter(m => m.kind === 'coachTech').length, 3);
});

test('team fouls count by period, and the 5th puts the other team on the line', () => {
  let g = start();
  for (const j of ['10', '10', '4', '4']) g = addFoul(g, 'them', j);
  assert.equal(inBonusAgainst(g, 'them'), false);
  g = addTech(g, 'them', '4');
  assert.equal(teamFouls(g, 'them', 0), 5);
  assert.equal(inBonusAgainst(g, 'them'), true);
  g = setPeriod(g, 1);
  assert.equal(inBonusAgainst(g, 'them'), false, 'team fouls start over each period');
});

test('running score lists each point in order', () => {
  let g = addFieldGoal(start(), 'us', '12');
  g = addFreeThrow(g, 'us', '3');
  g = cycleFreeThrow(g, last(g));
  g = addFieldGoal(g, 'us', '3');
  g = cycleFieldGoal(g, last(g));
  assert.deepEqual(runningScore(g, 'us').map(r => [r.total, r.jersey]), [[2, '12'], [3, '3'], [6, '3']]);
});

test('export: jersey numbers only, opponent as totals, and it passes every scoresheet check', () => {
  let g = start();
  g = recordTip(g, 'us');
  g = addFieldGoal(g, 'us', '12');
  g = setPeriod(g, 1);
  g = addFieldGoal(g, 'us', '3'); g = cycleFieldGoal(g, last(g));
  g = addFreeThrow(g, 'us', '3'); g = cycleFreeThrow(g, last(g));
  g = addFreeThrow(g, 'us', '3');
  g = addFoul(g, 'us', '12');
  g = addFieldGoal(g, 'them', '10');
  g = addFoul(g, 'them', '4');
  g = addTech(g, 'them', '4');

  const d = toDraft(g);
  assert.equal(JSON.stringify(d).includes('Maya'), false, 'names never leave the laptop');
  assert.equal(d.opponent, 'Eastview');
  assert.equal(d.ourScore, 6);
  assert.equal(d.oppScore, 2);
  assert.deepEqual(d.players.find(p => p.jersey === '3'), { jersey: '3', periods: 1, fouls: 0, techs: 0, fg2: 0, fg3: 1, fta: 2, ftm: 1 });
  assert.deepEqual(d.oppTotals, { fg2: 1, fg3: 0, fta: 0, ftm: 0, fouls: 1, techs: 1 });
  assert.deepEqual(d.ourPeriods, { points: [2, 4, 0, 0, 0], teamFouls: [0, 1, 0, 0, 0] });
  assert.deepEqual(d.oppPeriods, { points: [0, 2, 0, 0, 0], teamFouls: [0, 2, 0, 0, 0] });
  assert.deepEqual(checkGame({ id: 'x', ...draftToGame(d) }).filter(i => i.level === 'error'), []);
});

import { practiceGame, PRACTICE_ROSTERS } from '../src/live/samples.ts';

test('the practice game starts with two full, valid rosters', () => {
  const g = practiceGame('p', new Date('2027-01-08T18:00:00'));
  assert.equal(g.rosters.us.length, PRACTICE_ROSTERS.us.length);
  assert.equal(g.rosters.them.length, PRACTICE_ROSTERS.them.length);
  assert.equal(new Set(g.rosters.us.map(r => r.jersey)).size, 10);
  const d = toDraft(addFieldGoal(g, 'us', '12'));
  assert.equal(d.opponent, 'Practice Owls');
  assert.equal(JSON.stringify(d).includes('Quinn'), false);
});

import {
  bonusFouls, callJumpBall, cancelJumpBall, clockSeconds, possessionArrow, possessionEntries, possessionStep,
  recordJumpInbound, recordPeriodStart, recordTip,
} from '../src/live/game.ts';

test('possession: tip-off, jump balls and period starts alternate the arrow', () => {
  let g = start();
  assert.deepEqual(possessionStep(g), { kind: 'tip' });
  assert.equal(possessionArrow(g), null);
  assert.equal(callJumpBall(g), g, 'no jump ball before the tip-off');

  g = recordTip(g, 'us');
  assert.equal(possessionArrow(g), 'them', 'the arrow points to the team that lost the tip');
  assert.deepEqual(possessionStep(g), { kind: 'idle', side: 'them' });

  g = callJumpBall(g);
  assert.deepEqual(possessionStep(g), { kind: 'jump', side: 'them' });
  g = recordJumpInbound(g, '2:37');
  assert.equal(possessionArrow(g), 'us');
  assert.equal(g.jumpPending, false);

  g = setPeriod(g, 1);
  assert.deepEqual(possessionStep(g), { kind: 'start', side: 'us' });
  assert.equal(callJumpBall(g), g, 'the period starts with an in-bound, not a jump ball');
  g = recordPeriodStart(g);
  assert.equal(possessionArrow(g), 'them');

  g = setPeriod(g, 3);
  g = recordPeriodStart(g);
  assert.deepEqual(possessionEntries(g).map(m => [m.ap, m.side, m.clock, m.period]), [
    ['tip', 'us', '4:00', 0], ['jump', 'them', '2:37', 0], ['start', 'us', '4:00', 1], ['start', 'them', '6:00', 3],
  ]);
  g = setPeriod(g, 1);
  assert.equal(possessionStep(g).kind, 'idle', 'going back to a period already started asks for nothing');
});

test('possession: overtime starts with a new jump ball that resets the arrow', () => {
  let g = recordTip(start(), 'us');
  for (const p of [1, 2, 3, 4] as const) { g = setPeriod(g, p); g = recordPeriodStart(g); }
  g = setPeriod(g, 5);
  assert.deepEqual(possessionStep(g), { kind: 'tip' });
  g = recordTip(g, 'us');
  assert.equal(possessionArrow(g), 'them');
  assert.equal(possessionEntries(g).at(-1)?.clock, '3:00', 'overtime runs 3:00');
});

test('possession: cancel a jump ball, and undoable state stays consistent', () => {
  let g = callJumpBall(recordTip(start(), 'them'));
  g = cancelJumpBall(g);
  assert.deepEqual(possessionStep(g), { kind: 'idle', side: 'us' });
  assert.equal(recordJumpInbound(g, '1:00'), g, 'no in-bound without a jump ball');
});

test('clock strings', () => {
  assert.equal(clockSeconds('3:59'), 239);
  assert.equal(clockSeconds('0:05'), 5);
  assert.equal(clockSeconds('4:60'), null);
});

test('team fouls reset for overtime (COMSAC 6e)', () => {
  let g = setPeriod(start(), 4);
  for (const j of ['10', '10', '4']) g = addFoul(g, 'them', j);
  g = setPeriod(g, 5);
  assert.equal(bonusFouls(g, 'them'), 0);
  for (const j of ['4', '10', '4', '10', '4']) g = addFoul(g, 'them', j);
  assert.equal(inBonusAgainst(g, 'them'), true, '5 fouls in overtime itself');
  assert.equal(teamFouls(g, 'them', 4), 3);
});

import { canTakeTimeout, timeoutBoxes } from '../src/live/game.ts';

test('time-outs: four in regulation, the shaded 5th only in overtime', () => {
  let g = setPeriod(start(), 1);
  for (let i = 0; i < 6; i++) g = addTimeout(g, 'us');
  assert.equal(timeoutBoxes(g, 'us').filter(Boolean).length, 4, 'a 5th regulation time-out is refused');
  assert.equal(canTakeTimeout(g, 'us'), false);
  g = setPeriod(g, 5);
  assert.equal(canTakeTimeout(g, 'us'), true);
  g = addTimeout(g, 'us');
  assert.equal(timeoutBoxes(g, 'us')[4]?.period, 5);

  // A team with time-outs left: its first overtime time-out goes in the 5th box, the next in an empty regulation box.
  let h = setPeriod(start(), 5);
  h = addTimeout(h, 'them'); h = addTimeout(h, 'them');
  assert.deepEqual(timeoutBoxes(h, 'them').map(b => (b ? b.period : null)), [5, null, null, null, 5]);
});

import { fromSheetRecord, parseSheetRecord, toSheetRecord } from '../src/live/game.ts';

test('saved record: no player names, coach/scorer/timer kept, survives the round trip, and junk is dropped', () => {
  let g: LiveGame = { ...start(), coaches: { us: ' Coach R ', them: 'Coach P' }, scorer: 'Sam', timer: 'Lee' };
  g = recordTip(g, 'us');
  g = addFieldGoal(g, 'us', '12');
  g = addFreeThrow(g, 'them', '10');
  const rec = toSheetRecord(g);
  const json = JSON.stringify(rec);
  for (const n of ['Maya', 'Ava']) assert.equal(json.includes(n), false, `${n} must not be saved`);
  assert.deepEqual(rec.staff, { coaches: { us: 'Coach R', them: 'Coach P' }, scorer: 'Sam', timer: 'Lee' });
  assert.deepEqual(parseSheetRecord(JSON.parse(json)), rec);
  const back = fromSheetRecord(rec, { id: 'x', date: g.date, site: g.site });
  assert.equal(score(back, 'us'), 2);
  assert.equal(back.rosters.us[0].name, '');
  assert.deepEqual(back.coaches, { us: 'Coach R', them: 'Coach P' });
  assert.equal(back.scorer, 'Sam');
  assert.equal(back.timer, 'Lee');
  // Blank staff fields are left out entirely; junk staff values are dropped.
  assert.equal(toSheetRecord({ ...g, coaches: { us: ' ', them: '' }, scorer: '', timer: undefined }).staff, undefined);
  assert.deepEqual(toSheetRecord({ ...g, coaches: { us: '', them: 'Coach P' }, scorer: '', timer: '' }).staff, { coaches: { them: 'Coach P' } });
  assert.deepEqual(parseSheetRecord({ ...rec, staff: { scorer: 7, timer: 'x'.repeat(80), coaches: 'Coach R', player: 'Maya' } })?.staff, { timer: 'x'.repeat(60) });
  assert.deepEqual(toDraft(g).sheet, rec);

  const junk = parseSheetRecord({ version: 1, usName: 'A', themName: 'B', rosters: { us: [{ jersey: '12', name: 'X' }, { jersey: 'abc' }], them: 'no' },
    marks: [{ id: 1, side: 'us', period: 0, kind: 'fg', jersey: '12', value: 4 }, { id: 2, side: 'x', period: 0, kind: 'ft', jersey: '1' }, { id: 3, side: 'us', period: 9, kind: 'foul', jersey: '1' }] });
  assert.deepEqual(junk?.rosters, { us: [{ jersey: '12' }], them: [] });
  assert.deepEqual(junk?.marks, []);
  assert.equal(parseSheetRecord({ version: 2 }), undefined);
});

import { applyOurTeam, ourTeamFromGame, setOurColor, setSite, startNewOurTeam, teamIdWords, type OurTeam } from '../src/live/game.ts';

test('our team: picking a saved team fills our side; the uniform color follows Home/Away', () => {
  const team: OurTeam = {
    id: 'boys-26', name: 'Norup Hawks Boys BBall 26-27', school: 'Norup', mascot: 'Hawks',
    colors: { home: 'White', away: 'Navy' }, roster: [{ jersey: '12', name: 'Sam' }, { jersey: '3', name: 'Lee' }],
    link: { teamId: 't1', seasonId: 's1' }, usedAt: '2026-12-01T00:00:00Z',
  };
  let g = { ...newGame('g', new Date('2027-01-08T18:00:00')), themName: 'Pine Ridge' };
  g = applyOurTeam(g, team);
  assert.equal(g.usName, 'Norup');
  assert.deepEqual(teamIdWords(g, 'mascot'), { us: 'Hawks', them: '' });
  assert.equal(teamIdWords(g, 'color').us, 'White', 'home game: home uniform');
  assert.equal(g.rosters.us.length, 2);
  assert.equal(g.teamIdBy, undefined, 'POB letters are never carried over');

  g = setSite(g, 'away');
  assert.equal(teamIdWords(g, 'color').us, 'Navy', 'away game: away uniform');
  g = setOurColor(g, 'home', 'Gold');
  assert.equal(teamIdWords(g, 'color').us, 'Navy', 'editing the home color does not change an away game');
  g = setOurColor(g, 'away', 'Black');
  assert.equal(teamIdWords(g, 'color').us, 'Black');

  const kept = ourTeamFromGame(g, team, new Date('2027-01-08T18:05:00'))!;
  assert.deepEqual(kept.colors, { home: 'Gold', away: 'Black' });
  assert.deepEqual(kept.link, team.link, 'the website team and season stay linked');
  assert.equal(kept.name, 'Norup Hawks Boys BBall 26-27');

  const fresh = startNewOurTeam(g, 'girls-27');
  assert.equal(fresh.usName, '');
  assert.equal(fresh.rosters.us.length, 0);
  assert.equal(ourTeamFromGame({ ...fresh, usName: 'Norup' }, null, new Date())!.name, 'Norup', 'an unnamed team is named after its school');
});

import { isCurrentTeam, ourTeamName, ourTeamReady, schoolYearOf, seasonChoices } from '../src/live/game.ts';

test('seasons: two choices from the game date; a new school year asks for a new team', () => {
  assert.deepEqual(seasonChoices('2026-08-15'), ['26', '26-27']);
  assert.deepEqual(seasonChoices('2026-12-31'), ['26', '26-27']);
  assert.deepEqual(seasonChoices('2027-01-01'), ['26-27', '27']);
  assert.deepEqual(seasonChoices('2027-06-30'), ['26-27', '27']);
  assert.deepEqual(seasonChoices('2099-09-01'), ['99', '99-00']);
  assert.equal(schoolYearOf('2027-03-01'), 2026);
  assert.equal(schoolYearOf('2027-08-01'), 2027);
  // A girls "27" team used in March 2027 is not assumed for an August 2027 game.
  assert.equal(isCurrentTeam({ usedAt: '2027-03-10T22:00:00Z' }, '2027-08-20'), false);
  assert.equal(isCurrentTeam({ usedAt: '2026-12-02T22:00:00Z' }, '2027-02-05'), true, 'same school year');
  assert.equal(ourTeamName({ school: 'Norup', mascot: 'Hawks', level: '7', program: 'Girls', season: '27' }), 'Norup Hawks 7th Grade Girls BBall 27');
});

test('our team is ready only with every detail; a new school year waits for a choice', () => {
  let g = startNewOurTeam(newGame('g', new Date('2026-12-05T18:00:00')), 'new');
  assert.equal(ourTeamReady(g), false);
  g = { ...g, usName: 'Norup', teamWords: { mascot: { us: 'Hawks', them: '' } } };
  g = setOurColor(setOurColor(g, 'home', 'White'), 'away', 'Navy');
  assert.equal(ourTeamReady(g), false, 'grade, season and boys/girls still needed');
  g = { ...g, ourTeam: { ...g.ourTeam!, season: '26-27', program: 'Boys' } };
  assert.equal(ourTeamReady(g), false, 'grade still needed');
  g = { ...g, ourTeam: { ...g.ourTeam!, level: '8' } };
  assert.equal(ourTeamReady(g), true);
  const kept = ourTeamFromGame(g, null, new Date('2026-12-05T18:00:00'))!;
  assert.equal(kept.name, 'Norup Hawks 8th Grade Boys BBall 26-27', 'the name is built from the details');
  assert.equal(kept.level, '8');
  assert.equal(ourTeamReady({ ...newGame('h', new Date()), needsTeam: true }), false);
  assert.equal(ourTeamReady(newGame('p', new Date())), true, 'practice games have no saved team');
});
