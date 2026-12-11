import { TEAM_FOUL_BOXES, type Game, type PeriodLine } from './types.ts';
import { gameRules, linePoints } from './season.ts';
import { maxPeriods, regulation, type RuleProfile } from '../rules/profiles.ts';

/**
 * Checks built into the paper scoresheet. The scan review screen uses these to
 * flag likely misreads before a game is saved; nothing here changes the data.
 */
export interface Issue {
  readonly level: 'error' | 'warning';
  readonly where: string;
  readonly message: string;
}

const MAX_FOULS = 5;

export function checkGame(game: Game): Issue[] {
  const issues: Issue[] = [];
  const rules = gameRules(game);
  // Periods played counts regulation periods only (the sheet's boxes; COMSAC: 5).
  const MAX_PERIODS = regulation(rules);
  const seen = new Set<string>();
  for (const l of game.players) {
    const where = `#${l.jersey}`;
    if (seen.has(l.jersey)) issues.push({ level: 'error', where, message: 'This jersey number appears twice.' });
    seen.add(l.jersey);
    for (const [k, v] of Object.entries({ periods: l.periods, fouls: l.fouls, techs: l.techs, fg2: l.fg2, fg3: l.fg3, fta: l.fta, ftm: l.ftm })) {
      if (!Number.isInteger(v) || v < 0) issues.push({ level: 'error', where, message: `${k} must be a whole number of zero or more.` });
    }
    if (l.points !== undefined && (!Number.isInteger(l.points) || l.points < 0)) issues.push({ level: 'error', where, message: 'Points must be a whole number of zero or more.' });
    if (l.ftm > l.fta) issues.push({ level: 'error', where, message: `Free throws made (${l.ftm}) is more than attempted (${l.fta}).` });
    if (l.periods > MAX_PERIODS) issues.push({ level: 'error', where, message: `Periods played (${l.periods}) is more than ${MAX_PERIODS}.` });
    if (l.fouls > MAX_FOULS) issues.push({ level: 'warning', where, message: `${l.fouls} personal fouls; a player is out after ${MAX_FOULS}.` });
  }
  const total = game.players.reduce((s, l) => s + linePoints(l), 0);
  if (total !== game.ourScore) {
    issues.push({ level: 'error', where: 'Team', message: `Player points add up to ${total}, but the final score says ${game.ourScore}.` });
  }
  const o = game.opponentTotals;
  if (o) {
    if (o.ftm > o.fta) issues.push({ level: 'error', where: 'Opponent', message: `Free throws made (${o.ftm}) is more than attempted (${o.fta}).` });
    const opp = linePoints(o);
    if (opp !== game.oppScore) {
      issues.push({ level: 'error', where: 'Opponent', message: `Opponent totals add up to ${opp}, but the final score says ${game.oppScore}.` });
    }
  }
  // Technicals count as team fouls (NFHS), so they count here too.
  checkPeriods(rules, issues, 'Team periods', game.ourPeriods, game.ourScore, game.players.reduce((s, l) => s + l.fouls + l.techs, 0));
  checkPeriods(rules, issues, 'Opponent periods', game.oppPeriods, game.oppScore, game.opponentTotals ? game.opponentTotals.fouls + game.opponentTotals.techs : undefined);
  return issues;
}

function checkPeriods(rules: RuleProfile, issues: Issue[], where: string, p: PeriodLine | undefined, finalScore: number, totalFouls: number | undefined) {
  if (!p) return;
  const reg = regulation(rules), ots = maxPeriods(rules) - reg;
  if (p.points.length < reg || p.points.length > reg + ots) {
    const ot = ots === 1 ? 'plus one for overtime if played' : `plus one for each overtime played (up to ${ots})`;
    issues.push({ level: 'error', where, message: `Period scores need ${reg} ${rules.periodWord}s, ${ot}.` });
  }
  if (p.points.some(v => !Number.isInteger(v) || v < 0)) issues.push({ level: 'error', where, message: 'Period points must be whole numbers of zero or more. A negative number usually means a period score box was misread.' });
  const sum = p.points.reduce((s, v) => s + v, 0);
  if (sum !== finalScore) issues.push({ level: 'error', where, message: `Period points add up to ${sum}, but the final score says ${finalScore}.` });
  if (p.teamFouls.some(v => !Number.isInteger(v) || v < 0 || v > TEAM_FOUL_BOXES)) {
    issues.push({ level: 'error', where, message: `Team fouls per period must be 0 to ${TEAM_FOUL_BOXES} (the boxes on the sheet).` });
  }
  const fouls = p.teamFouls.reduce((s, v) => s + v, 0);
  if (totalFouls !== undefined && fouls > totalFouls) {
    issues.push({ level: 'warning', where, message: `Team-foul boxes add up to ${fouls}, more than the ${totalFouls} player fouls recorded (personal and technical). A coach or bench technical also counts as a team foul.` });
  }
}
