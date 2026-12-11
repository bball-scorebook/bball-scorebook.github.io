/**
 * Playing-time rules and the alerts the scorekeeper acts on. Pure functions of the
 * live game, so they can be tested on their own. The numbers come from the game's
 * rule profile (`src/rules/profiles.ts`); a profile without playing-time rules
 * (high school) has no limits, and no running clock or no-press rule when it says so.
 *
 * COMSAC playing time (rules 5d, 5e, 6b), by players on the game-day roster:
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
import { isOvertime, isSecondHalf, periodLabel, regulation, rulesFor, NO_LIMITS, type PlayingTime, type RuleProfile, type Tier } from '../rules/profiles.ts';

export type { Tier } from '../rules/profiles.ts';

/** The playing-time tier for a number of players here today (COMSAC's limits unless others are given). */
export function tierFor(players: number, extenuating = false, limits: PlayingTime = rulesFor().playingTime!): Tier {
  return limits.tierFor(players, extenuating);
}

/** Overtime counts as part of the last regulation period for playing time (COMSAC: the 5th). */
export const rulePeriod = (g: Pick<LiveGame, 'rules'>, p: Period): number => (isOvertime(G.rulesOfGame(g), p) ? regulation(G.rulesOfGame(g)) - 1 : p);

const injuryPeriod = (g: LiveGame, side: Side, jersey: string): Period | null =>
  g.marks.find(m => m.kind === 'injury' && m.side === side && m.jersey === jersey)?.period ?? null;

/** Players counted for a period: here today, minus anyone injured in an earlier period. */
export function rosterCount(g: LiveGame, side: Side, period: Period = g.period): number {
  return G.present(g, side).filter(r => { const p = injuryPeriod(g, side, r.jersey); return p === null || p >= period; }).length;
}

/** The tier now (NO_LIMITS when the game's rules have no playing-time limits). */
export const tierNow = (g: LiveGame, side: Side, period: Period = g.period): Tier => {
  const pt = G.rulesOfGame(g).playingTime;
  return pt ? tierFor(rosterCount(g, side, period), !!g.extenuating?.[side], pt) : NO_LIMITS;
};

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

/** The periods a player is marked as having played, as rule periods (OT folded into the last regulation period), in game order. */
function playedRulePeriods(g: LiveGame, side: Side, jersey: string): { r: number; period: Period }[] {
  const seen = new Map<number, Period>();
  for (const m of g.marks) if (m.kind === 'played' && m.side === side && m.jersey === jersey && !seen.has(rulePeriod(g, m.period))) seen.set(rulePeriod(g, m.period), m.period);
  return [...seen].map(([r, period]) => ({ r, period })).sort((a, b) => a.r - b.r);
}

/** Why playing rule period `r` would break the limits, given the periods already played. */
function limitBreak(rules: RuleProfile, t: Tier, before: Set<number>, r: number): string | null {
  const pt = rules.playingTime;
  if (!pt) return null;
  const half = rules.halftimeAfter, [p1, p3] = pt.notBoth;
  const firstHalf = [...before].filter(x => x <= half).length;
  if (r <= half && firstHalf >= t.firstHalf) return `already played ${firstHalf} first-half period${firstHalf === 1 ? '' : 's'} (limit ${t.firstHalf})`;
  if (r === p3 && t.p1NotP3 && before.has(p1)) return `played the ${periodLabel(rules, p1)} period, so may not play the ${periodLabel(rules, p3)}`;
  if (before.size >= t.game) return `already played ${before.size} periods (limit ${t.game})`;
  return null;
}

/** Can this player go in now? A reason when not: the limits, fouled out, ejected or injured. */
export function eligibility(g: LiveGame, side: Side, jersey: string, period: Period = g.period): { ok: true } | { ok: false; reason: string } {
  const dq = disqualified(g, side, jersey);
  if (dq) return { ok: false, reason: dq.why };
  const inj = injuryPeriod(g, side, jersey);
  if (inj !== null && inj <= period) return { ok: false, reason: 'injured (off the roster)' };
  const r = rulePeriod(g, period);
  const done = playedRulePeriods(g, side, jersey);
  if (done.some(d => d.r === r)) return { ok: true };
  const why = limitBreak(G.rulesOfGame(g), tierNow(g, side, period), new Set(done.map(d => d.r)), r);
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
      const why = limitBreak(G.rulesOfGame(g), tierNow(g, side, period), done, r)
        ?? (dq && period > dq.period ? `${dq.why} in the ${periodLabel(G.rulesOfGame(g), rulePeriod(g, dq.period))} period` : null)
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

/**
 * The team foul that put a side one short of the bonus (its 4th) in the current period, if it has been recorded.
 * Under rules where team fouls carry into overtime (MHSAA), overtime keeps counting from the last regulation period,
 * so a 4th foul from the 4th quarter is the same foul in overtime (and its prompt isn't shown again).
 */
export function fourthTeamFoul(g: LiveGame, side: Side): G.Mark | null {
  const r = G.rulesOfGame(g);
  const from = r.overtime.foulsCarryOver && isOvertime(r, g.period) ? regulation(r) - 1 : g.period;
  const fouls = g.marks.filter(m => m.side === side && m.period >= from && m.period <= g.period && (m.kind === 'foul' || m.kind === 'tech' || m.kind === 'coachTech'));
  return fouls[BONUS_FOUL - 2] ?? null;
}

/**
 * Running-clock changes, from the game's rules (COMSAC 6f: each time the lead reaches 20, and each time it drops back
 * below; any period). Under a rule that starts only from a later period, scoring before then doesn't start it; under
 * one that never stops (stopsBelow null), it stays on.
 */
export function runningClockEvents(g: LiveGame): { on: boolean; n: number }[] {
  const rule = G.rulesOfGame(g).runningClock;
  if (!rule) return [];
  let us = 0, them = 0, on = false, n = 0;
  const out: { on: boolean; n: number }[] = [];
  for (const m of g.marks) {
    const p = G.markPoints(m);
    if (!p) continue;
    if (m.period >= rule.fromPeriod && !on && Math.abs(us - them) >= rule.lead) { on = true; out.push({ on, n: ++n }); }
    if (m.side === 'us') us += p; else them += p;
    if (m.period < rule.fromPeriod) continue;
    const lead = Math.abs(us - them);
    const want: boolean = on ? (rule.stopsBelow === null || lead >= rule.stopsBelow) : lead >= rule.lead;
    if (want !== on) { on = want; out.push({ on, n: ++n }); }
  }
  // A lead already big enough when the clock rule starts (MHSAA: at halftime) turns it on at the start of that period.
  if (!on && g.period >= rule.fromPeriod && Math.abs(us - them) >= rule.lead) out.push({ on: true, n: ++n });
  return out;
}
export const runningClock = (g: LiveGame) => runningClockEvents(g).at(-1)?.on ?? false;

/** Second half, with the lead the rules name or more: no backcourt press (COMSAC 6c: 15). */
export function noPressLead(g: LiveGame): boolean {
  const r = G.rulesOfGame(g);
  return r.noPress !== null && isSecondHalf(r, g.period) && Math.abs(G.score(g, 'us') - G.score(g, 'them')) >= r.noPress.lead;
}

/**
 * Everything the scorekeeper must act on, oldest first.
 * - officials (red): illegal play, fouled out, ejected, coach technicals;
 * - table (orange): a team reaches the bonus, the running clock starts or stops.
 *   (No scoreboard-arrow card: the jump-ball flow is reminder enough — Ben, 2026-12-02.)
 * Acknowledged alerts (in g.acked) are left out.
 */
export function gameAlerts(g: LiveGame): GameAlert[] {
  const out: GameAlert[] = [];
  for (const side of ['us', 'them'] as Side[]) {
    const team = teamName(g, side);
    for (const v of violations(g, side)) {
      out.push({ key: v.key, level: 'officials', title: `${team} #${v.jersey} is playing illegally`, detail: `${G.periodName(g, v.period)} period: ${v.reason}.` });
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
    // One foul short of the bonus (Ben, 2026-12-11): the NFHS scorer's sheet says the bonus display goes on once the
    // penalty for the 4th team foul has been administered, so it is already on for the 5th.
    const fourth = fourthTeamFoul(g, side);
    if (fourth && !G.inBonusAgainst(g, side)) {
      const them = teamName(g, otherSide(side));
      out.push({
        key: `bonuslight:${side}:${fourth.id}`, level: 'table', title: `Bonus light for ${them}`,
        detail: `${team} has ${BONUS_FOUL - 1} team fouls. Once this foul's penalty is done (the free throws are over, or the ball is handed in for the throw-in), have the timer turn on the bonus for ${them}.`,
      });
    }
    if (G.inBonusAgainst(g, side)) {
      out.push({
        key: `bonus:${side}:${g.period}`, level: 'table', title: `${team}: ${BONUS_FOUL}th team foul`,
        detail: `${teamName(g, otherSide(side))} shoots 2 on every foul for the rest of ${G.inOvertime(g) ? 'overtime' : `the ${G.periodName(g, g.period)} ${G.rulesOfGame(g).periodWord}`}.`,
      });
    }
  }
  const clock = runningClockEvents(g).at(-1);
  if (clock) out.push({
    key: `clock:${clock.n}`, level: 'table',
    title: clock.on ? 'Running clock' : 'Regular clock again',
    detail: clock.on
      ? `The lead is ${G.rulesOfGame(g).runningClock!.lead} or more: tell the timer to run the clock.`
      : `The lead dropped below ${G.rulesOfGame(g).runningClock!.stopsBelow}: tell the timer to stop the clock again.`,
  });
  const acked = new Set(g.acked ?? []);
  return out.filter(a => !acked.has(a.key));
}
