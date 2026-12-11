import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as G from '../src/live/game.ts';
import { disqualified, eligibility, gameAlerts, rosterCount, runningClock, runningClockEvents, tierFor, tierNow, violations } from '../src/live/rules.ts';

const roster = (n: number) => Array.from({ length: n }, (_, i) => ({ jersey: String(i + 1), name: '' }));
function game(us: number, them = 10): G.LiveGame {
  let g = { ...G.newGame('t', new Date('2027-01-08T18:00:00')), usName: 'Norup', themName: 'Pine Ridge' };
  g = G.setRoster(g, 'us', roster(us));
  return G.setRoster(g, 'them', roster(them));
}
const play = (g: G.LiveGame, period: number, jersey: string, side: G.Side = 'us') => G.togglePlayed(G.setPeriod(g, period as G.Period), side, jersey);

test('tiers follow the COMSAC table', () => {
  assert.deepEqual([16, 15, 14, 11, 10, 8, 6].map(n => tierFor(n).key), ['15+', '15+', '11-14', '11-14', '8-10', '8-10', '8-10']);
  assert.equal(tierFor(15).firstHalf, 1);
  assert.equal(tierFor(12).game, 3);
  assert.equal(tierFor(9).game, 4);
  assert.equal(tierFor(9, true).p1NotP3, false, 'extenuating circumstances lift the 1st/3rd rule');
});

test('15+ players: one first-half period, three in the game; overtime is part of the 5th', () => {
  let g = game(15);
  g = play(g, 0, '1');
  assert.deepEqual(eligibility(g, 'us', '1', 1), { ok: false, reason: 'already played 1 first-half period (limit 1)' });
  g = play(g, 1, '1');
  assert.equal(violations(g, 'us').length, 1);
  assert.equal(violations(g, 'us')[0].period, 1);

  let h = game(15);
  h = play(play(play(h, 0, '2'), 3, '2'), 4, '2');
  assert.equal(violations(h, 'us').length, 0, 'periods 1, 4 and 5 is 3');
  assert.deepEqual(eligibility(h, 'us', '2', 5), { ok: true }, 'played the 5th, so overtime is free');
  h = play(h, 5, '2');
  assert.equal(violations(h, 'us').length, 0);

  let k = game(15);
  k = play(play(play(k, 1, '3'), 3, '3'), 2, '4');
  assert.deepEqual(eligibility(k, 'us', '3', 5), { ok: true }, 'sat out the 5th: overtime counts as the 5th, a 3rd period');
  k = play(play(k, 4, '4'), 3, '4');
  k = play(k, 0, '5'); k = play(k, 3, '5'); k = play(k, 4, '5');
  assert.equal(eligibility(k, 'us', '5', 5).ok, true, 'already played the 5th itself');
});

test('11-14 players: two first-half periods, never the 1st and the 3rd', () => {
  let g = game(12);
  g = play(play(g, 0, '1'), 1, '1');
  assert.equal(violations(g, 'us').length, 0);
  assert.equal(eligibility(g, 'us', '1', 2).ok, false);
  g = play(g, 2, '1');
  assert.match(violations(g, 'us')[0].reason, /first-half/);
  let h = play(play(game(12), 0, '2'), 2, '2');
  assert.equal(violations(h, 'us')[0].reason, 'played the 1st period, so may not play the 3rd');
  h = play(play(game(12), 1, '3'), 3, '3');
  h = play(h, 4, '3');
  assert.equal(violations(h, 'us').length, 0);
  assert.equal(eligibility(h, 'us', '3', 2).ok, false, 'a 4th period would pass the game limit');
});

test('8-10 players: 4 in the game; extenuating circumstances allow the 1st and the 3rd', () => {
  let g = play(play(game(9), 0, '1'), 2, '1');
  assert.equal(violations(g, 'us').length, 1);
  g = { ...g, extenuating: { us: true } };
  assert.equal(violations(g, 'us').length, 0);
  g = play(play(g, 3, '1'), 4, '1');
  assert.equal(violations(g, 'us').length, 0, '1st, 3rd, 4th, 5th = 4');
  assert.equal(tierNow(game(6), 'us').key, '8-10', 'fewer than 8 uses the 8-10 limits');
});

test('the game-day roster counts; an injury relaxes the limits from the next period, fouling out does not', () => {
  let g = game(15);
  g = G.setRoster(g, 'us', g.rosters.us.map(r => (r.jersey === '15' ? { ...r, absent: true } : r)));
  assert.equal(rosterCount(g, 'us'), 14, 'absent players are not counted');
  assert.equal(tierNow(g, 'us').key, '11-14');

  let h = game(15);
  h = G.setPeriod(h, 0);
  h = G.toggleInjured(h, 'us', '9');
  assert.equal(rosterCount(h, 'us', 0), 15, 'still counted in the period of the injury');
  assert.equal(rosterCount(h, 'us', 1), 14);
  h = play(play(h, 0, '1'), 1, '1');
  assert.equal(violations(h, 'us').length, 0, '14 players from the 2nd period: two first-half periods allowed');
  assert.equal(eligibility(h, 'us', '9', 1).ok, false, 'the injured player is off the roster');

  let f = G.setPeriod(game(15), 0);
  for (let i = 0; i < 5; i++) f = G.addFoul(f, 'us', '7');
  assert.equal(rosterCount(f, 'us', 1), 15, 'fouling out does not change the count');
  assert.equal(eligibility(f, 'us', '7', 3).ok, false);
});

test('technicals count toward 5 fouls; 2 technicals eject; scoring marks the player as played', () => {
  let g = G.setPeriod(game(10), 3);
  for (let i = 0; i < 4; i++) g = G.addFoul(g, 'us', '4');
  assert.equal(disqualified(g, 'us', '4'), null);
  g = G.addTech(g, 'us', '4');
  assert.equal(disqualified(g, 'us', '4')?.why, 'fouled out');
  let h = G.addTech(G.addTech(game(10), 'them', '3'), 'them', '3');
  assert.equal(disqualified(h, 'them', '3')?.why, 'ejected');
  assert.equal(h.marks.some(m => m.kind === 'played'), false, 'a technical alone does not mark played');
  h = G.addFieldGoal(G.setPeriod(h, 2), 'us', '6');
  assert.equal(h.marks.some(m => m.kind === 'played' && m.jersey === '6' && m.period === 2), true);
  // A fouled-out player playing again is illegal.
  g = play(g, 4, '4');
  assert.match(violations(g, 'us')[0].reason, /fouled out in the 4th/);
});

test('overtime team fouls start at zero', () => {
  let g = G.setPeriod(game(10), 4);
  for (let i = 0; i < 5; i++) g = G.addFoul(g, 'us', String(i + 1));
  assert.equal(G.inBonusAgainst(g, 'us'), true);
  g = G.setPeriod(g, 5);
  assert.equal(G.bonusFouls(g, 'us'), 0);
  assert.equal(G.inBonusAgainst(g, 'us'), false);
});

test('alerts: officials (red) and table (orange), each until acknowledged', () => {
  let g = G.setPeriod(game(15), 0);
  g = play(g, 0, '1'); g = play(g, 1, '1');
  for (let i = 0; i < 5; i++) g = G.addFoul(g, 'them', String(i + 1));
  const a = gameAlerts(g);
  assert.deepEqual(a.map(x => [x.level, x.key]), [['officials', 'illegal:us:1:1'], ['table', 'bonus:them:1']]);
  assert.equal(a[0].title, 'Norup #1 is playing illegally');
  g = G.ackAlert(g, 'illegal:us:1:1');
  assert.deepEqual(gameAlerts(g).map(x => x.key), ['bonus:them:1']);

  // Running clock at a 20-point lead, and back when it drops below 20.
  let r = G.setPeriod(game(10), 3);
  for (let i = 0; i < 10; i++) r = G.addFieldGoal(r, 'us', '1');
  assert.equal(runningClock(r), true);
  assert.equal(gameAlerts(r).find(x => x.key === 'clock:1')?.title, 'Running clock');
  r = G.addFieldGoal(r, 'them', '2');
  assert.deepEqual(runningClockEvents(r).map(e => e.on), [true, false]);
  assert.equal(gameAlerts(r).find(x => x.key.startsWith('clock'))?.title, 'Regular clock again');
});

test('no scoreboard-arrow card: the jump-ball flow is reminder enough', () => {
  let g = G.recordTip(game(10), 'us');
  g = G.recordJumpInbound(G.callJumpBall(g), '3:10');
  assert.equal(gameAlerts(g).length, 0);
});

test('bonus light: at the 4th team foul, prompt to light the bonus for the other team once the penalty is done', () => {
  let g = G.setPeriod(game(10), 1);
  for (let i = 0; i < 3; i++) g = G.addFoul(g, 'them', String(i + 1));
  assert.equal(gameAlerts(g).filter(a => a.key.startsWith('bonuslight')).length, 0, 'nothing at 3');
  g = G.addFoul(g, 'them', '4');
  const card = gameAlerts(g).find(a => a.key.startsWith('bonuslight'))!;
  assert.equal(card.level, 'table');
  assert.equal(card.title, 'Bonus light for Norup');
  assert.match(card.detail, /4 team fouls\. Once this foul's penalty is done/);
  assert.match(card.key, /^[a-z]+(:[a-z0-9]+){0,4}$/, 'fits the backup check on acknowledged keys');
  g = G.addFoul(g, 'them', '5');
  assert.deepEqual(gameAlerts(g).filter(a => a.key.startsWith('bonus')).map(a => a.key), ['bonus:them:1'], 'at the 5th only the bonus card');
  // A new period starts over.
  g = G.setPeriod(g, 2);
  assert.equal(gameAlerts(g).filter(a => a.key.startsWith('bonus')).length, 0);
});
