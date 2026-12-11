import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as G from '../src/live/game.ts';
import { BACKUP_EVERY_MS, backsUp, backupDue, backupOf, restoreFrom } from '../src/live/backup.ts';
import { practiceGame } from '../src/live/samples.ts';

const game = (): G.LiveGame => {
  let g = G.newGame('live-1', new Date('2027-01-08T18:00:00'));
  g = { ...g, usName: 'Norup', themName: 'Eastview', site: 'away', coaches: { us: 'Coach A', them: 'Coach B' }, scorer: 'Pat', timer: 'Sam',
    teamWords: { mascot: { us: 'Hawks', them: 'Owls' }, color: { us: 'Navy', them: 'White' } }, ourColors: { home: 'White', away: 'Navy' },
    ourTeam: { id: 'team-1', name: 'Norup Hawks 8th Grade Boys BBall 26-27', season: '26-27', program: 'Boys', level: '8' }, extenuating: { us: true } };
  g = G.setRoster(g, 'us', [{ jersey: '12', name: 'Maya' }, { jersey: '3', name: 'Ava' }, { jersey: '4', name: 'Zoe', absent: true }]);
  g = G.setRoster(g, 'them', [{ jersey: '10', name: 'Their Star' }, { jersey: '22', name: '' }]);
  g = G.lockTeamLetters(g, 'mascot');
  g = G.recordTip(g, 'us');
  g = G.addFieldGoal(g, 'us', '12');
  g = G.addFoul(g, 'them', '10');
  g = G.toggleInjured(g, 'us', '3');
  g = G.setPeriod(g, 1);
  g = G.recordPeriodStart(g);
  g = G.addTimeout(g, 'them', '2:41');
  g = G.callJumpBall(g);
  return G.ackAlert(g, 'bonus:us:1');
};

test('a backup keeps jersey numbers only: no player names anywhere', () => {
  const b = backupOf(game())!;
  const json = JSON.stringify(b);
  for (const name of ['Maya', 'Ava', 'Zoe', 'Their Star']) assert.ok(!json.includes(name), `${name} is not in the backup`);
  assert.deepEqual(b.sheet.rosters.us, [{ jersey: '12' }, { jersey: '3' }, { jersey: '4' }]);
  assert.deepEqual(b.state.absent, { us: ['4'], them: [] });
  assert.equal(b.sheet.staff?.scorer, 'Pat', 'adults are kept, as on a submitted sheet');
  assert.ok(!b.sheet.marks.some(m => m.kind === 'injury'), 'injury marks stay on the laptop');
  assert.equal(b.state.period, 1);
  assert.equal(b.state.jumpPending, true);
  assert.deepEqual(b.state.acked, ['bonus:us:1']);
});

test('practice games, the warnings demo and past games are not backed up', () => {
  assert.equal(backsUp(game()), true);
  assert.equal(backupOf(practiceGame('p', new Date())), null);
  assert.equal(backupOf({ ...game(), demo: true }), null);
  assert.equal(backupOf({ ...game(), past: G.blankPast() }), null);
});

test('restoring rebuilds the game: marks, period, possession, letters, warnings; our names from this laptop\'s saved team', () => {
  const g = game();
  const b = JSON.parse(JSON.stringify(backupOf(g)!));
  const team: G.OurTeam = { id: 'team-1', name: 'x', school: 'Norup', mascot: 'Hawks', colors: { home: 'White', away: 'Navy' }, usedAt: '',
    roster: [{ jersey: '12', name: 'Maya' }, { jersey: '4', name: 'Zoe' }] };
  const r = restoreFrom(b, team)!;
  assert.equal(r.id, g.id);
  assert.equal(r.period, 1);
  assert.equal(r.site, 'away');
  assert.equal(r.date, g.date);
  assert.equal(r.jumpPending, true);
  assert.deepEqual(r.acked, ['bonus:us:1']);
  assert.deepEqual(G.possessionStep(r), G.possessionStep(g));
  assert.equal(G.score(r, 'us'), G.score(g, 'us'));
  assert.deepEqual(G.timeoutBoxes(r, 'them').map(m => m?.clock ?? null), G.timeoutBoxes(g, 'them').map(m => m?.clock ?? null));
  assert.deepEqual(G.teamLetters(r), G.teamLetters(g));
  assert.equal(G.teamLettersLocked(r), true, 'the POB letter choice stays locked');
  assert.deepEqual(r.rosters.us, [{ jersey: '12', name: 'Maya' }, { jersey: '3', name: '' }, { jersey: '4', name: 'Zoe', absent: true }]);
  assert.deepEqual(r.rosters.them.map(x => x.name), ['', ''], 'opponent names are never kept');
  assert.equal(r.coaches?.us, 'Coach A');
  assert.deepEqual(r.ourTeam, g.ourTeam);
  assert.deepEqual(r.extenuating, { us: true });
  assert.equal(restoreFrom({ id: 'x', sheet: b.sheet, state: { v: 2 } }), null, 'an unknown state version is refused');
  assert.equal(restoreFrom({ id: 'x', sheet: 'junk', state: b.state }), null);
});

test('when to back up: never when nothing changed, at once on a period change or a new time-out, else every 2 minutes', () => {
  const g = game();
  const payload = JSON.stringify(backupOf(g));
  const t = 1_000_000;
  assert.equal(backupDue(payload, null, g, t), true, 'first copy');
  const last = { payload, at: t, period: g.period, timeouts: 1 };
  assert.equal(backupDue(payload, last, g, t + 10 * BACKUP_EVERY_MS), false, 'nothing changed');
  const g2 = G.addFieldGoal(g, 'us', '12');
  const p2 = JSON.stringify(backupOf(g2));
  assert.equal(backupDue(p2, last, g2, t + 30_000), false, 'a basket waits for the 2 minutes');
  assert.equal(backupDue(p2, last, g2, t + BACKUP_EVERY_MS), true);
  const g3 = G.setPeriod(g2, 2);
  assert.equal(backupDue(JSON.stringify(backupOf(g3)), last, g3, t + 1000), true, 'period change');
  const g4 = G.addTimeout(g2, 'us', '1:00');
  assert.equal(backupDue(JSON.stringify(backupOf(g4)), last, g4, t + 1000), true, 'new time-out');
});
