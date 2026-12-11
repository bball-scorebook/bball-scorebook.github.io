import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  COMSAC, DEFAULT_RULES, NO_LIMITS, allPeriods, fullClock, isOvertime, isRulesKey, isSecondHalf, maxPeriods, minutesOf,
  periodLabel, periodSlot, regulation, regulationPeriods, rulesFor, rulesOf, timeoutBoxCount, trackPeriodMinutes,
  trackPeriodName, trackPeriodShort, type RuleProfile,
} from '../src/rules/profiles.ts';
import * as G from '../src/live/game.ts';
import { tierFor, tierNow } from '../src/live/rules.ts';
import { gameRules, periodSummary } from '../src/stats/season.ts';
import { checkGame } from '../src/stats/validate.ts';
import { periodMinutes } from '../src/tracker/analysis.ts';
import { pname, pshort } from '../src/tracker/track.ts';
import { periodTag } from '../src/export/sheetPdf.ts';
import type { Game } from '../src/stats/types.ts';

// The COMSAC numbers the scorebook was built on (before rule profiles they were constants in the code).
test('COMSAC profile: 5 periods (4:00, 4:00, 4:00, 6:00, 6:00), one 3:00 overtime, halftime after the 3rd', () => {
  assert.equal(DEFAULT_RULES, 'comsac-26-27');
  assert.equal(COMSAC.key, DEFAULT_RULES);
  assert.equal(regulation(COMSAC), 5);
  assert.equal(maxPeriods(COMSAC), 6);
  assert.deepEqual(allPeriods(COMSAC), [0, 1, 2, 3, 4, 5]);
  assert.deepEqual(regulationPeriods(COMSAC), [0, 1, 2, 3, 4]);
  assert.deepEqual(allPeriods(COMSAC).map(p => minutesOf(COMSAC, p)), [4, 4, 4, 6, 6, 3]);
  assert.deepEqual(allPeriods(COMSAC).map(p => fullClock(COMSAC, p)), ['4:00', '4:00', '4:00', '6:00', '6:00', '3:00']);
  assert.deepEqual(COMSAC.labels, ['1st', '2nd', '3rd', '4th', '5th', 'OT']);
  assert.deepEqual(allPeriods(COMSAC).map(p => isOvertime(COMSAC, p)), [false, false, false, false, false, true]);
  assert.equal(COMSAC.halftimeAfter, 2, 'halftime comes after the 3rd period');
  assert.deepEqual(allPeriods(COMSAC).map(p => isSecondHalf(COMSAC, p)), [false, false, false, true, true, true]);
  assert.equal(COMSAC.periodWord, 'period');
  assert.equal(COMSAC.book, 'middle-school');
});

test('COMSAC profile: 4 time-outs + 1 for overtime, fouls reset for overtime, running clock at 20, no press at 15, playing-time tiers', () => {
  assert.deepEqual(COMSAC.timeouts, { regulation: 4, perOvertime: 1, lengths: null });
  assert.equal(timeoutBoxCount(COMSAC), 5);
  assert.equal(COMSAC.overtime.foulsCarryOver, false, 'COMSAC 6e: fouls reset, overtime too');
  assert.deepEqual(COMSAC.runningClock, { lead: 20, fromPeriod: 0, stopsBelow: 20, source: 'COMSAC 6f' });
  assert.deepEqual(COMSAC.noPress, { lead: 15, source: 'COMSAC 6c' });
  const pt = COMSAC.playingTime!;
  assert.deepEqual([16, 15, 14, 11, 10, 8, 6].map(n => pt.tierFor(n, false).key), ['15+', '15+', '11-14', '11-14', '8-10', '8-10', '8-10']);
  assert.deepEqual(pt.tierFor(9, true), tierFor(9, true), 'the live rules use the profile\'s tiers');
  assert.equal(pt.extenuatingMax, 10);
  assert.equal(pt.injuryRelief, true);
  assert.deepEqual(pt.notBoth, [0, 2], 'no 1st-period player in the 3rd');
});

test('a missing or unknown rules key reads as COMSAC', () => {
  assert.equal(rulesFor(), COMSAC);
  assert.equal(rulesFor(null), COMSAC);
  assert.equal(rulesFor('mhsaa-26-27').key, 'mhsaa-26-27', 'prototype profile');
  assert.equal(rulesFor('toString'), COMSAC, 'object keys are not profiles');
  assert.equal(rulesFor('comsac-26-27'), COMSAC);
  assert.equal(rulesOf({}), COMSAC);
  assert.equal(rulesOf(null), COMSAC);
  assert.equal(isRulesKey('comsac-26-27'), true);
  assert.equal(isRulesKey('nope'), false);
  assert.equal(isRulesKey(5), false);
});

test('games carry a rules key; games without one are COMSAC, and COMSAC games save exactly as before', () => {
  const g = G.newGame('k', new Date('2027-01-08T18:00:00'));
  assert.equal(g.rules, undefined);
  assert.equal(G.rulesOfGame(g), COMSAC);
  assert.equal(G.rulesOfGame({ ...g, rules: 'comsac-26-27' }), COMSAC);
  const keyed = G.toSheetRecord({ ...g, rules: 'comsac-26-27' });
  assert.equal('rules' in keyed, false, 'the COMSAC key is not written (the database check does not allow it yet)');
  assert.deepEqual(keyed, G.toSheetRecord(g));
  const read = G.parseSheetRecord({ ...G.toSheetRecord(g), rules: 'made-up' })!;
  assert.equal('rules' in read, false, 'an unknown key is dropped');
  assert.equal(G.fromSheetRecord(read, { id: 'k', date: g.date, site: 'home' }).rules, undefined);
  const game: Game = { id: 'w', date: '2027-01-08', opponent: 'X', site: 'home', ourScore: 0, oppScore: 0, players: [] };
  assert.equal(gameRules(game), COMSAC);
  assert.equal(gameRules({ ...game, sheet: read }), COMSAC);
});

test('the live game reads its periods, clocks and labels from the profile', () => {
  const g = G.newGame('k', new Date('2027-01-08T18:00:00'));
  assert.deepEqual([0, 1, 2, 3, 4, 5].map(p => G.periodName(g, p)), ['1st', '2nd', '3rd', '4th', '5th', 'OT']);
  assert.deepEqual([0, 1, 2, 3, 4, 5].map(p => G.fullClock(g, p)), ['4:00', '4:00', '4:00', '6:00', '6:00', '3:00']);
  assert.deepEqual([0, 4, 5].map(p => G.inOvertime(g, p)), [false, false, true]);
  assert.equal(G.regulationOf(g), 5);
  assert.equal(G.periodCount(g), 5);
  assert.equal(G.periodCount(G.setPeriod(g, 5)), 6, 'overtime shows once it is selected');
  assert.equal(G.timeoutBoxes(g, 'us').length, 5);
  assert.equal(G.blankPast().teamFouls.length, 6);
  assert.equal(tierNow(G.setRoster(g, 'us', [{ jersey: '1', name: '' }]), 'us').key, '8-10');
  assert.equal(periodTag(4), '5P');
  assert.equal(periodTag(5), 'OT');
});

test('the tracker counts periods from 1: names, short names and minutes come from the profile', () => {
  assert.deepEqual([1, 5, 6, 7].map(p => trackPeriodName(COMSAC, p)), ['period 1', 'period 5', 'overtime', 'OT 2']);
  assert.deepEqual([1, 5, 6, 7].map(p => trackPeriodShort(COMSAC, p)), ['P1', 'P5', 'OT', 'OT2']);
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7].map(p => trackPeriodMinutes(COMSAC, p)), [4, 4, 4, 6, 6, 3, 3]);
  assert.deepEqual([1, 6].map(p => pname(p)), ['period 1', 'overtime']);
  assert.deepEqual([4, 7].map(p => pshort(p)), ['P4', 'OT2']);
  assert.deepEqual([1, 4, 6].map(p => periodMinutes(p)), [4, 6, 3]);
});

test('season and check numbers follow the profile (COMSAC: 5 periods, plus one for overtime)', () => {
  const line = (points: number[]) => ({ points, teamFouls: points.map(() => 1) });
  const base: Game = { id: 'a', date: '2027-01-08', opponent: 'X', site: 'home', ourScore: 6, oppScore: 6, players: [] };
  const ot: Game = { ...base, id: 'b', ourPeriods: line([1, 1, 1, 1, 1, 1]), oppPeriods: line([1, 1, 1, 1, 1, 1]) };
  const reg: Game = { ...base, id: 'c', ourScore: 5, oppScore: 5, ourPeriods: line([1, 1, 1, 1, 1]), oppPeriods: line([1, 1, 1, 1, 1]) };
  const rows = periodSummary({ id: 's', label: 'S', games: [ot, reg] }).rows;
  assert.deepEqual(rows.map(r => [r.label, r.overtime, r.games]), [['1st', false, 2], ['2nd', false, 2], ['3rd', false, 2], ['4th', false, 2], ['5th', false, 2], ['OT', true, 1]]);
  const short: Game = { ...base, ourScore: 4, ourPeriods: line([1, 1, 1, 1]) };
  assert.ok(checkGame(short).some(i => i.message === 'Period scores need 5 periods, plus one for overtime if played.'));
  assert.ok(checkGame({ ...base, players: [{ jersey: '1', periods: 6, fouls: 0, techs: 0, fg2: 0, fg3: 0, fta: 0, ftm: 0 }], ourScore: 0 })
    .some(i => i.message === 'Periods played (6) is more than 5.'));
});

// A sketch of the high-school shape, to check the period helpers handle it (the real MHSAA profile comes in phase 2).
const SKETCH: RuleProfile = {
  ...COMSAC, key: COMSAC.key, name: 'Sketch', periodWord: 'quarter', periodMinutes: [8, 8, 8, 8], halftimeAfter: 1,
  overtime: { minutes: 4, slots: 3, foulsCarryOver: true }, labels: ['Q1', 'Q2', 'Q3', 'Q4', 'OT1', 'OT2', 'OT3+'],
  timeouts: { regulation: 5, perOvertime: 1, lengths: { long: 3, short: 2, longSeconds: 60, shortSeconds: 30 } },
  runningClock: { lead: 40, fromPeriod: 2, stopsBelow: null, source: 'sketch' }, noPress: null, playingTime: null,
};

test('the period helpers handle four quarters and several overtimes (sketch of phase 2)', () => {
  assert.equal(regulation(SKETCH), 4);
  assert.equal(maxPeriods(SKETCH), 7);
  assert.deepEqual(allPeriods(SKETCH).map(p => minutesOf(SKETCH, p)), [8, 8, 8, 8, 4, 4, 4]);
  assert.deepEqual([3, 4, 6, 9].map(p => periodLabel(SKETCH, p)), ['Q4', 'OT1', 'OT3+', 'OT3+']);
  assert.deepEqual([3, 4, 6, 9].map(p => periodSlot(SKETCH, p)), [3, 4, 6, 6], 'overtimes past the last column share it');
  assert.deepEqual([1, 2].map(p => isSecondHalf(SKETCH, p)), [false, true]);
  assert.equal(timeoutBoxCount(SKETCH), 8);
  assert.deepEqual([1, 4, 5, 6].map(p => trackPeriodShort(SKETCH, p)), ['Q1', 'Q4', 'OT', 'OT2']);
  assert.deepEqual([1, 5].map(p => trackPeriodName(SKETCH, p)), ['quarter 1', 'overtime']);
  assert.equal(tierFor(20, false, COMSAC.playingTime!).key, '15+');
  assert.equal(NO_LIMITS.firstHalf, Infinity, 'a profile without playing-time rules limits nobody');
  assert.equal(G.validClock(0, '8:00', SKETCH), true);
  assert.equal(G.validClock(0, '8:00'), false, 'COMSAC when no rules are given');
});
