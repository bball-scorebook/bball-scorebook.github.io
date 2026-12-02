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

test('team letters: color, mascot or school initial, kept distinct', () => {
  const w = (us: string, them: string) => ({ us, them });
  assert.deepEqual(G.lettersFor(w('Blue', 'White'), 'home').letters, { us: 'B', them: 'W' });
  assert.deepEqual(G.lettersFor(w('Norup', 'Pine Ridge'), 'home').letters, { us: 'N', them: 'P' });
  assert.deepEqual(G.lettersFor(w('Practice Hawks', 'Practice Owls'), 'home').letters, { us: 'PH', them: 'PO' }, 'same first letter: use initials');
  assert.deepEqual(G.lettersFor(w('Blue', 'Black'), 'home').letters, { us: 'H', them: 'V' }, 'B, B, then BL vs BL: fall back to home/visitors');
  assert.equal(G.lettersFor(w('Blue', 'Black'), 'home').problem, 'same');
  assert.deepEqual(G.lettersFor(w('Gold', 'Green'), 'away'), { letters: { us: 'GO', them: 'GR' } });
  assert.deepEqual(G.lettersFor(w('Blue', ''), 'away'), { letters: { us: 'V', them: 'H' }, problem: 'missing' });

  let g = practiceGame('t', new Date('2027-01-08T18:00:00'));
  assert.deepEqual(G.teamLetters(g), { us: 'H', them: 'O' }, 'practice game marks by mascot');
  g = { ...g, teamIdBy: 'color', teamWords: { ...g.teamWords, color: { us: 'Red', them: 'Gray' } } };
  assert.deepEqual(G.teamLetters(g), { us: 'R', them: 'G' });
  g = { ...g, teamIdBy: 'school' };
  assert.deepEqual(G.teamLetters(g), { us: 'PH', them: 'PO' });

  // The letters travel with the saved record so the website's PDF matches the laptop's.
  const saved = G.parseSheetRecord(JSON.parse(JSON.stringify(G.toSheetRecord({ ...g, teamIdBy: 'color' }))))!;
  assert.deepEqual(saved.letters, { us: 'R', them: 'G' });
  assert.deepEqual(G.teamLetters(G.fromSheetRecord(saved, { id: 'x', date: g.date, site: 'home' })), { us: 'R', them: 'G' });
  assert.equal(G.parseSheetRecord({ ...saved, letters: { us: 'Red', them: 'G' } })!.letters, undefined);
});
