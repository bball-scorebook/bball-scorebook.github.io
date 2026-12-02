/**
 * COMSAC playing-time rules and the alerts the scorekeeper acts on. Pure
 * functions of the live game, so they can be tested on their own.
 *
 * Playing time (COMSAC rules 5d, 5e, 6b), by players on the game-day roster:
 *   15 or more: at most 1 first-half period (periods 1-3), 3 in the game.
 *   11-14:      at most 2 first-half periods, 3 in the game; no period-1 player in period 3.
 *   8-10:       at most 2 first-half periods, 4 in the game; no period-1 player in period 3
 *               unless extenuating circumstances were explained to the opposing coach.
 *   Fewer than 8 uses the 8-10 limits (Ben, 2026-12-02).
 * Any part of a period counts as playing it. Overtime counts as part of the 5th period.
 * An injured player leaves the roster from the next period on, which can relax the
 * limits; fouling out does not (a substitute still has to be eligible).
 */
import type { LiveGame, Period, Side } from './game.ts';
import * as G from './game.ts';
import { BONUS_FOUL } from '../stats/types.ts';

export type TierKey = '15+' | '11-14' | '8-10';
export interface Tier { key: TierKey; firstHalf: number; game: number; p1NotP3: boolean; label: string }

export function tierFor(players: number, extenuating = false): Tier {
  if (players >= 15) return { key: '15+', firstHalf: 1, game: 3, p1NotP3: true, label: '15+ players: 1 first-half period, 3 in the game' };
  if (players >= 11) return { key: '11-14', firstHalf: 2, game: 3, p1NotP3: true, label: '11-14 players: 2 first-half periods, 3 in the game, no 1st-period player in the 3rd' };
  return {
    key: '8-10', firstHalf: 2, game: 4, p1NotP3: !extenuating,
    label: `${players < 8 ? 'Under 8 players (8-10 limits)' : '8-10 players'}: 2 first-half periods, 4 in the game${extenuating ? ' (extenuating: 1st-period players may play the 3rd)' : ', no 1st-period player in the 3rd'}`,
  };
}

/** Overtime counts as part of the 5th period for playing time. */
export const rulePeriod = (p: Period): number => (p === 5 ? 4 : p);
const ORD = ['1st', '2nd', '3rd', '4th', '5th'];

const injuryPeriod = (g: LiveGame, side: Side, jersey: string): Period | null =>
  g.marks.find(m => m.kind === 'injury' && m.side === side && m.jersey === jersey)?.period ?? null;

/** Players counted for a period: here today, minus anyone injured in an earlier period. */
export function rosterCount(g: LiveGame, side: Side, period: Period = g.period): number {
  return G.present(g, side).filter(r => { const p = injuryPeriod(g, side, r.jersey); return p === null || p >= period; }).length;
}

export const tierNow = (g: LiveGame, side: Side, period: Period = g.period) =>
  tierFor(rosterCount(g, side, period), !!g.extenuating?.[side]);

/** Fouled out (fouls + technicals reach 5) or ejected (2 technicals): when and by which mark. */
export function disqualified(g: LiveGame, side: Side, jersey: string): { why: 'fouled out' | 'ejected'; period: Period; id: number } | null {
  let fouls = 0, techs = 0;
  for (const m of g.marks) {
    if (m.side !== side || !('jersey' in m) || m.jersey !== jersey || (m.kind !== 'foul' && m.kind !== 'tech')) continue;
    if (m.kind === 'tech') techs++; else fouls++;
    if (techs >= G.MAX_TECHS) return { why: 'ejected', period: m.period, id: m.id };
    if (fouls + techs >= G.MAX_PERSONAL) return { why: 'fouled out', period: m.period, id: m.id };
  }
  return null;
}

/** Personal fouls toward fouling out: technicals count (Ben, 2026-12-02). */
export const foulCount = (g: LiveGame, side: Side, jersey: string) =>
  g.marks.filter(m => m.side === side && 'jersey' in m && m.jersey === jersey && (m.kind === 'foul' || m.kind === 'tech')).length;

/** The periods a player is marked as having played, as rule periods (OT folded into the 5th), in game order. */
function playedRulePeriods(g: LiveGame, side: Side, jersey: string): { r: number; period: Period }[] {
  const seen = new Map<number, Period>();
  for (const m of g.marks) if (m.kind === 'played' && m.side === side && m.jersey === jersey && !seen.has(rulePeriod(m.period))) seen.set(rulePeriod(m.period), m.period);
  return [...seen].map(([r, period]) => ({ r, period })).sort((a, b) => a.r - b.r);
}

/** Why playing rule period `r` would break the limits, given the periods already played. */
function limitBreak(t: Tier, before: Set<number>, r: number): string | null {
  const firstHalf = [...before].filter(x => x <= 2).length;
  if (r <= 2 && firstHalf >= t.firstHalf) return `already played ${firstHalf} first-half period${firstHalf === 1 ? '' : 's'} (limit ${t.firstHalf})`;
  if (r === 2 && t.p1NotP3 && before.has(0)) return 'played the 1st period, so may not play the 3rd';
  if (before.size >= t.game) return `already played ${before.size} periods (limit ${t.game})`;
  return null;
}

/** Can this player go in now? A reason when not: the limits, fouled out, ejected or injured. */
export function eligibility(g: LiveGame, side: Side, jersey: string, period: Period = g.period): { ok: true } | { ok: false; reason: string } {
  const dq = disqualified(g, side, jersey);
  if (dq) return { ok: false, reason: dq.why };
  const inj = injuryPeriod(g, side, jersey);
  if (inj !== null && inj <= period) return { ok: false, reason: 'injured (off the roster)' };
  const r = rulePeriod(period);
  const done = playedRulePeriods(g, side, jersey);
  if (done.some(d => d.r === r)) return { ok: true };
  const why = limitBreak(tierNow(g, side, period), new Set(done.map(d => d.r)), r);
  return why ? { ok: false, reason: why } : { ok: true };
}

export interface Violation { side: Side; jersey: string; period: Period; reason: string; key: string }

/** Every time a player was marked playing against the rules, in game order. */
export function violations(g: LiveGame, side: Side): Violation[] {
  const out: Violation[] = [];
  for (const { jersey } of g.rosters[side]) {
    const done = new Set<number>();
    const dq = disqualified(g, side, jersey);
    const inj = injuryPeriod(g, side, jersey);
    for (const { r, period } of playedRulePeriods(g, side, jersey)) {
      const why = limitBreak(tierNow(g, side, period), done, r)
        ?? (dq && period > dq.period ? `${dq.why} in the ${ORD[rulePeriod(dq.period)]} period` : null)
        ?? (inj !== null && period > inj ? 'injured (off the roster)' : null);
      if (why) out.push({ side, jersey, period, reason: why, key: `illegal:${side}:${jersey}:${r}` });
      done.add(r);
    }
  }
  return out;
}

// ------------------------------------------------------------------ alerts

export type AlertLevel = 'officials' | 'table';
export interface GameAlert { key: string; level: AlertLevel; title: string; detail: string }

const teamName = (g: LiveGame, s: Side) => (s === 'us' ? g.usName || 'Our team' : g.themName || 'Opponent');
const otherSide = (s: Side): Side => (s === 'us' ? 'them' : 'us');

/** Running-clock changes (COMSAC 6f): each time the lead reaches 20, and each time it drops back below. */
export function runningClockEvents(g: LiveGame): { on: boolean; n: number }[] {
  let us = 0, them = 0, on = false, n = 0;
  const out: { on: boolean; n: number }[] = [];
  for (const m of g.marks) {
    const p = G.markPoints(m);
    if (!p) continue;
    if (m.side === 'us') us += p; else them += p;
    const big = Math.abs(us - them) >= 20;
    if (big !== on) { on = big; out.push({ on, n: ++n }); }
  }
  return out;
}
export const runningClock = (g: LiveGame) => runningClockEvents(g).at(-1)?.on ?? false;

/** Second half, lead of 15 or more: no backcourt press (COMSAC 6c). */
export const noPressLead = (g: LiveGame) => g.period >= 3 && Math.abs(G.score(g, 'us') - G.score(g, 'them')) >= 15;

/**
 * Everything the scorekeeper must act on, oldest first.
 * - officials (red): illegal play, fouled out, ejected, coach technicals;
 * - table (orange): a team reaches the bonus, the running clock starts or stops,
 *   the scoreboard arrow needs to change.
 * Acknowledged alerts (in g.acked) are left out.
 */
export function gameAlerts(g: LiveGame): GameAlert[] {
  const out: GameAlert[] = [];
  for (const side of ['us', 'them'] as Side[]) {
    const team = teamName(g, side);
    for (const v of violations(g, side)) {
      out.push({ key: v.key, level: 'officials', title: `${team} #${v.jersey} is playing illegally`, detail: `${G.PERIOD_LABELS[v.period]} period: ${v.reason}.` });
    }
    for (const r of g.rosters[side]) {
      const dq = disqualified(g, side, r.jersey);
      if (dq) out.push({
        key: `dq:${side}:${r.jersey}`, level: 'officials',
        title: `${team} #${r.jersey} ${dq.why === 'ejected' ? 'is ejected (2 technicals)' : 'has fouled out'}`,
        detail: dq.why === 'ejected' ? 'Out for the rest of the game.' : `${foulCount(g, side, r.jersey)} fouls, technicals included. Out for the rest of the game.`,
      });
    }
    const coach = g.marks.filter(m => m.kind === 'coachTech' && m.side === side).length;
    if (coach >= 2) out.push({ key: `coach:${side}:${coach}`, level: 'officials', title: `${team} coach: ${coach} technicals`, detail: 'Tell the officials (coach ejection rules).' });
    if (G.inBonusAgainst(g, side)) {
      out.push({
        key: `bonus:${side}:${g.period}`, level: 'table', title: `${team}: ${BONUS_FOUL}th team foul`,
        detail: `${teamName(g, otherSide(side))} shoots 2 on every foul for the rest of ${g.period === 5 ? 'overtime' : `the ${G.PERIOD_LABELS[g.period]} period`}.`,
      });
    }
  }
  const clock = runningClockEvents(g).at(-1);
  if (clock) out.push({
    key: `clock:${clock.n}`, level: 'table',
    title: clock.on ? 'Running clock' : 'Regular clock again',
    detail: clock.on ? 'The lead is 20 or more: tell the timer to run the clock.' : 'The lead dropped below 20: tell the timer to stop the clock again.',
  });
  const lastPob = G.possessionEntries(g).at(-1);
  const arrow = G.possessionArrow(g);
  if (lastPob && arrow) out.push({ key: `arrow:${lastPob.id}`, level: 'table', title: `Scoreboard arrow → ${teamName(g, arrow)}`, detail: `Set the possession arrow toward ${teamName(g, arrow)}.` });
  const acked = new Set(g.acked ?? []);
  return out.filter(a => !acked.has(a.key));
}
