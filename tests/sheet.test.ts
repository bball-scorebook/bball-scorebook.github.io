import { test } from 'node:test';
import assert from 'node:assert/strict';
import { homeSide, periodTag, pobForSheet, runningTotals } from '../src/export/sheetPdf.ts';
import * as G from '../src/live/game.ts';
import { practiceGame } from '../src/live/samples.ts';

const last = (g: G.LiveGame) => g.marks[g.marks.length - 1].id;

test('running score: only the totals actually reached are slashed', () => {
  let g = practiceGame('t', new Date('2027-01-08T18:00:00'));
  g = G.addFieldGoal(g, 'us', '12');                                   // 2
  g = G.addFieldGoal(g, 'us', '3'); g = G.cycleFieldGoal(g, last(g));  // 3-pointer -> 5
  g = G.addFreeThrow(g, 'us', '5');                                    // missed: no new total
  g = G.addFreeThrow(g, 'us', '5'); g = G.cycleFreeThrow(g, last(g));  // made -> 6
  g = G.addFieldGoal(g, 'them', '1');
  assert.deepEqual(runningTotals(g, 'us'), [2, 5, 6]);
  assert.deepEqual(runningTotals(g, 'them'), [2]);
});

test('POB: entries 1-20 on the home sheet, 21-40 on the visitors sheet', () => {
  let g = practiceGame('t', new Date('2027-01-08T18:00:00'));
  g = G.recordTip(g, 'us');
  for (let i = 0; i < 24; i++) { g = G.callJumpBall(g); g = G.recordJumpInbound(g, `3:${String(59 - i).padStart(2, '0')}`); }
  assert.equal(G.possessionEntries(g).length, 25);
  assert.equal(homeSide(g), 'us');
  assert.equal(pobForSheet(g, 'us').length, 20);
  assert.deepEqual(pobForSheet(g, 'them').map(e => e.clock), ['3:40', '3:39', '3:38', '3:37', '3:36']);

  const away = { ...g, site: 'away' as const };
  assert.equal(homeSide(away), 'them', 'when we are away, the opponent is the home team');
  assert.equal(pobForSheet(away, 'them').length, 20);
  assert.equal(pobForSheet(away, 'us').length, 5);
});

test('POB boxes read like 1P - 4:00, and OT for overtime', () => {
  assert.deepEqual([0, 1, 4, 5].map(p => periodTag(p as G.Period)), ['1P', '2P', '5P', 'OT']);
});

test('team letters: school by default, then mascot, then uniform color; H and V only when all three match', () => {
  let g = practiceGame('t', new Date('2027-01-08T18:00:00'));
  // Practice schools both start with P; mascots and colors differ.
  assert.equal(G.optionLetters(g, 'school').problem, 'same');
  assert.deepEqual(G.optionLetters(g, 'mascot'), { letters: { us: 'H', them: 'O' } });
  assert.deepEqual(G.optionLetters(g, 'color'), { letters: { us: 'W', them: 'B' } });
  assert.equal(G.teamLettersLocked(g), false, 'a new game starts unlocked');
  assert.equal(G.lockTeamLetters(g, 'school'), g, 'a clashing choice cannot be locked');
  assert.equal(G.lockTeamLetters(g, 'homeVisitor'), g, 'H/V only when all three match');

  g = G.lockTeamLetters(g, 'mascot');
  assert.equal(G.teamLettersLocked(g), true);
  assert.deepEqual(G.teamLetters(g), { us: 'H', them: 'O' });

  // Editing the locked option afterwards needs a new lock.
  const edited = { ...g, teamWords: { ...g.teamWords, mascot: { us: 'Hornets', them: 'Ospreys' } } };
  assert.equal(G.teamLettersLocked(edited), true, 'same letters: still fine');
  const changed = { ...g, teamWords: { ...g.teamWords, mascot: { us: 'Falcons', them: 'Owls' } } };
  assert.equal(G.teamLettersLocked(changed), false);

  // All three match: Home and Visitor.
  let same: G.LiveGame = { ...practiceGame('u', new Date('2027-01-08T18:00:00')), usName: 'Berkley', themName: 'Birmingham',
    teamWords: { mascot: { us: 'Bears', them: 'Bulldogs' }, color: { us: 'Blue', them: 'Black' } } };
  assert.equal(G.allInitialsMatch(same), true);
  same = G.lockTeamLetters(same, 'homeVisitor');
  assert.deepEqual(G.teamLetters(same), { us: 'H', them: 'V' });
  assert.deepEqual(G.homeVisitorLetters('away'), { us: 'V', them: 'H' });

  // Not locked (older games): school initials, or H/V when they match.
  assert.deepEqual(G.teamLetters({ ...g, teamIdBy: undefined, letters: undefined }), { us: 'H', them: 'V' });

  // The letters travel with the saved record so the website's PDF matches the laptop's.
  const saved = G.parseSheetRecord(JSON.parse(JSON.stringify(G.toSheetRecord(g))))!;
  assert.deepEqual(saved.letters, { us: 'H', them: 'O' });
  assert.deepEqual(G.teamLetters(G.fromSheetRecord(saved, { id: 'x', date: g.date, site: 'home' })), { us: 'H', them: 'O' });
  assert.equal(G.parseSheetRecord({ ...saved, letters: { us: 'Hawks', them: 'O' } })!.letters, undefined);
});

test('time-outs keep the time left on the clock', () => {
  let g = practiceGame('t', new Date('2027-01-08T18:00:00'));
  g = G.addTimeout(g, 'us', '2:41');
  assert.equal(G.timeoutBoxes(g, 'us')[0]?.clock, '2:41');
  assert.equal(G.lastClockThisPeriod(g), '2:41', 'the wheels start from the last time entered');
  g = G.addTimeout(g, 'them', '9:99');
  assert.equal(G.timeoutBoxes(g, 'them')[0]?.clock, undefined, 'an impossible time is not stored');
  assert.equal(G.validClock(0, '4:00'), true);
  assert.equal(G.validClock(0, '4:01'), false, 'periods 1-3 run 4:00');
  assert.equal(G.validClock(3, '5:59'), true, 'periods 4-5 run 6:00');

  g = G.setPeriod(g, 5);
  g = G.addTimeout(g, 'us', '1:05');
  assert.deepEqual(G.timeoutBoxes(g, 'us')[4], { id: g.nextId - 1, side: 'us', period: 5, kind: 'timeout', clock: '1:05' });
  assert.equal(G.validClock(5, '3:00'), true);

  const saved = G.parseSheetRecord(JSON.parse(JSON.stringify(G.toSheetRecord(g))))!;
  assert.deepEqual(saved.marks.filter(m => m.kind === 'timeout').map(m => (m as G.TimeoutMark).clock), ['2:41', undefined, '1:05']);
});

test('PDF header: full team name, date with the matchup, from each page side', async () => {
  const { teamLine, dateLine } = await import('../src/export/sheetPdf.ts');
  let g = G.newPastGame('h', new Date('2026-12-02T18:00:00'));
  g = { ...g, date: '2026-11-20', site: 'away', usName: 'Norup', themName: 'Eastview', teamWords: { mascot: { us: 'Hawks', them: 'Eagles' } } };
  assert.equal(teamLine(g, 'us'), 'Norup Hawks');
  assert.equal(teamLine(g, 'us', { teamName: 'Norup 8th Grade Boys' }), 'Norup 8th Grade Boys');
  assert.equal(teamLine({ ...g, ourTeam: { id: 't', name: 'Norup Hawks 8th Grade Boys BBall 26-27' } }, 'us'), 'Norup Hawks 8th Grade Boys BBall 26-27');
  assert.equal(teamLine(g, 'them'), 'Eastview Eagles');
  assert.equal(dateLine(g, 'us'), 'Fri, Nov 20, 2026 · Away at Eastview');
  assert.equal(dateLine(g, 'them'), 'Fri, Nov 20, 2026 · Home vs. Norup');
});

test('PDF: a live game gets a third page, the running score with each total\'s scorer; technicals show their period', async () => {
  const { scoresheetPdf } = await import('../src/export/sheetPdf.ts');
  let g = practiceGame('t', new Date('2027-01-08T18:00:00'));
  g = G.addFieldGoal(g, 'us', '12');
  g = G.setPeriod(g, 2);
  g = G.addFieldGoal(g, 'us', '3'); g = G.cycleFieldGoal(g, last(g));
  g = G.addTech(g, 'us', '3');
  const doc = await scoresheetPdf(g, { includeNames: false });
  assert.equal(doc.getNumberOfPages(), 3);
  const text = doc.output();
  assert.ok(text.includes('RUNNING SCORE WITH SCORERS'));
  assert.ok(text.includes('(3P) Tj') || /\(3P\)/.test(text), 'the technical\'s period is written beside T1');

  const past = await scoresheetPdf(G.newPastGame('p', new Date('2027-01-08T18:00:00')), { includeNames: false });
  assert.equal(past.getNumberOfPages(), 1, 'a past game has no scorers to show');
});
