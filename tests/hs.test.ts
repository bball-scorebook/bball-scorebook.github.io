import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as G from '../src/live/game.ts';
import { eligibility, gameAlerts, noPressLead, runningClock, tierNow } from '../src/live/rules.ts';
import { MHSAA, allPeriods, minutesOf, regulation, rulesFor } from '../src/rules/profiles.ts';
import { backupOf, restoreFrom } from '../src/live/backup.ts';
import { checkGame } from '../src/stats/validate.ts';
import { draftToGame } from '../src/scan/draft.ts';

/** A varsity game (MHSAA rules), two short rosters, tip-off done. */
const varsity = (): G.LiveGame => {
  let g: G.LiveGame = { ...G.newGame('hs-1', new Date('2026-12-18T19:00:00')), rules: 'mhsaa-26-27', usName: 'Berkley', themName: 'Royal Oak' };
  g = G.setRoster(g, 'us', [{ jersey: '1', name: 'A' }, { jersey: '2', name: 'B' }]);
  g = G.setRoster(g, 'them', [{ jersey: '10', name: '' }, { jersey: '11', name: '' }]);
  return G.recordTip(g, 'us');
};
const basket = (g: G.LiveGame, side: G.Side, n: number) => { for (let i = 0; i < n; i++) g = G.addFieldGoal(g, side, side === 'us' ? '1' : '10'); return g; };

test('MHSAA varsity profile: 4 quarters of 8:00, 4:00 overtimes, halftime after the 2nd, 3 + 2 time-outs, no playing-time rules', () => {
  assert.equal(rulesFor('mhsaa-26-27'), MHSAA);
  assert.equal(regulation(MHSAA), 4);
  assert.deepEqual(allPeriods(MHSAA).map(p => minutesOf(MHSAA, p)), [8, 8, 8, 8, 4, 4, 4, 4]);
  assert.equal(MHSAA.halftimeAfter, 1);
  assert.equal(MHSAA.periodWord, 'quarter');
  assert.deepEqual(MHSAA.timeouts, { regulation: 5, perOvertime: 1, lengths: { long: 3, short: 2, longSeconds: 60, shortSeconds: 30 } });
  assert.equal(MHSAA.overtime.foulsCarryOver, true);
  assert.deepEqual(MHSAA.runningClock, { lead: 40, fromPeriod: 2, stopsBelow: null, source: 'MHSAA' });
  assert.equal(MHSAA.noPress, null);
  assert.equal(MHSAA.playingTime, null);
  assert.equal(MHSAA.book, 'high-school');
});

test('the team level picks the rules: varsity = MHSAA, 7th and 8th = COMSAC; fixed once scoring starts', () => {
  assert.equal(G.levelRules('V'), 'mhsaa-26-27');
  assert.equal(G.levelRules('8'), undefined);
  const team: G.OurTeam = { id: 't', name: 'Berkley Bears Varsity Boys BBall 26-27', level: 'V', program: 'Boys', season: '26-27', school: 'Berkley', mascot: 'Bears', colors: { home: 'White', away: 'Red' }, roster: [], usedAt: '' };
  assert.equal(G.applyOurTeam(G.newGame('x', new Date()), team).rules, 'mhsaa-26-27');
  assert.equal(G.applyOurTeam(G.newGame('x', new Date()), { ...team, level: '8' }).rules, undefined);
  assert.equal(G.ourTeamName({ school: 'Berkley', mascot: 'Bears', level: 'V', program: 'Boys', season: '26-27' }), 'Berkley Bears Varsity Boys BBall 26-27');
  const g = varsity();
  assert.equal(G.setRules(g, undefined), g, 'not changed after the tip-off was recorded');
  assert.equal(G.setRules({ ...g, marks: [] }, undefined).rules, undefined, 'a scrimmage can switch before scoring');
});

test('periods: 1st-4th and one OT; "+" opens OT2 and the labels become OT1, OT2', () => {
  let g = varsity();
  assert.equal(G.overtimesShown(g), 1);
  g = G.setPeriod(g, 4);
  assert.equal(G.periodName(g, 4), 'OT');
  g = G.addOvertime(g);
  assert.equal(g.period, 5);
  assert.equal(G.overtimesShown(g), 2);
  assert.deepEqual([4, 5].map(p => G.periodName(g, p)), ['OT1', 'OT2']);
  assert.equal(G.fullClock(g, 5), '4:00');
  assert.equal(G.validClock(0, '8:00', G.rulesOfGame(g)), true);
  assert.equal(G.validClock(4, '4:01', G.rulesOfGame(g)), false);
  assert.equal(G.periodCount(g), 6);
});

test('time-outs: the box clicked sets the length; 3 fulls + 2 thirties; overtime adds a full; unused ones carry over', () => {
  let g = varsity();
  g = G.addTimeout(g, 'us', '5:00', 60);
  g = G.addTimeout(g, 'us', '4:00', 30);
  g = G.addTimeout(g, 'us', '3:00');
  assert.equal(g.marks.filter(m => m.kind === 'timeout').length, 2, 'a length is required under split rules');
  g = G.addTimeout(g, 'us', '2:00', 30);
  assert.equal(G.canTakeTimeoutLen(g, 'us', 30), false, 'both 30s used');
  assert.equal(G.canTakeTimeoutLen(g, 'us', 60), true);
  g = G.addTimeout(g, 'us', '1:00', 30);
  assert.equal(g.marks.filter(m => m.kind === 'timeout').length, 3, 'no third 30');
  const boxes = G.lenTimeoutBoxes(g, 'us');
  assert.deepEqual(boxes.map(b => [b.len, b.ot, b.mark?.len ?? null]), [[60, null, 60], [60, null, null], [60, null, null], [30, null, 30], [30, null, 30], [60, 0, null]]);
  assert.equal(boxes[5].mark, null);
  // Overtime: its own full first, then unused regulation fulls.
  g = G.setPeriod(g, 4);
  g = G.addTimeout(g, 'us', '3:00', 60);
  g = G.addTimeout(g, 'us', '2:00', 60);
  const ot = G.lenTimeoutBoxes(g, 'us');
  assert.equal(ot[5].mark?.clock, '3:00', 'the overtime box is used first');
  assert.equal(ot[1].mark?.clock, '2:00', 'then an unused regulation full');
  assert.deepEqual(G.parseSheetRecord(JSON.parse(JSON.stringify(G.toSheetRecord(g))))!.marks.filter(m => m.kind === 'timeout').map(m => (m as G.TimeoutMark).len), [60, 30, 30, 60, 60], 'lengths are saved');
});

test('team fouls carry from the 4th quarter into overtime; the bonus follows', () => {
  let g = G.setPeriod(varsity(), 3);
  for (let i = 0; i < 3; i++) g = G.addFoul(g, 'them', i % 2 ? '10' : '11');
  g = G.setPeriod(g, 4);
  g = G.addFoul(g, 'them', '10');
  assert.equal(G.teamFouls(g, 'them', 4), 1);
  assert.equal(G.bonusFouls(g, 'them'), 4);
  g = G.addFoul(g, 'them', '11');
  assert.equal(G.inBonusAgainst(g, 'them'), true);
  assert.ok(gameAlerts(g).some(a => a.key === 'bonus:them:4' && a.detail.includes('rest of overtime')));
  assert.equal(G.bonusFouls(G.setPeriod(g, 1), 'them'), 0, 'regular quarters still reset');
});

test('running clock: 40+ after halftime, stays on; a 40-point halftime lead starts it at the 3rd quarter', () => {
  let g = basket(varsity(), 'us', 21);
  assert.equal(runningClock(g), false, '42-0 in the 1st: not yet');
  g = G.setPeriod(g, 2);
  assert.equal(runningClock(g), true, 'the 3rd quarter starts with the lead at 42');
  g = basket(g, 'them', 10);
  assert.equal(runningClock(g), true, 'stays on below 40');
  assert.equal(noPressLead(g), false, 'no no-press rule');
  assert.ok(gameAlerts(g).some(a => a.title === 'Running clock' && a.detail.includes('40')));
});

test('no playing-time limits under MHSAA', () => {
  let g = varsity();
  for (const p of [0, 1, 2, 3]) g = G.togglePlayed(G.setPeriod(g, p), 'us', '1');
  assert.equal(tierNow(g, 'us').key, 'none');
  assert.deepEqual(eligibility(g, 'us', '2'), { ok: true });
  assert.equal(gameAlerts(g).filter(a => a.level === 'officials').length, 0);
  assert.equal(G.lineFor(g, 'us', '1').periods, 4);
});

test('saved and backed-up varsity games keep their rules, overtimes and level', () => {
  let g = G.addOvertime(G.setPeriod(varsity(), 4));
  g = { ...g, ourTeam: { id: 't', name: 'Berkley Bears Varsity Boys BBall 26-27', level: 'V', program: 'Boys', season: '26-27' } };
  const rec = G.toSheetRecord(g);
  assert.equal(rec.rules, 'mhsaa-26-27');
  const back = G.fromSheetRecord(G.parseSheetRecord(JSON.parse(JSON.stringify(rec)))!, { id: g.id, date: g.date, site: g.site });
  assert.equal(back.rules, 'mhsaa-26-27');
  const b = backupOf(g)!;
  assert.equal(b.state.overtimes, 2);
  assert.equal(b.state.ourTeam?.level, 'V');
  const r = restoreFrom(JSON.parse(JSON.stringify(b)))!;
  assert.equal(r.rules, 'mhsaa-26-27');
  assert.equal(G.overtimesShown(r), 2);
  const draft = G.toDraft(g);
  assert.equal(draft.ourPeriods?.points.length, 6, 'four quarters and two overtimes');
  assert.deepEqual(checkGame({ id: 'd', ...draftToGame(draft) }).filter(i => i.where.includes('periods')), [], 'the checks accept them');
});
