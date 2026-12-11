import type { Game, PeriodLine, PlayerLine, Site, TeamTotals } from '../stats/types.ts';
import { sideFromResult, type ScanResult } from './extraction.ts';
import type { SheetRecord } from '../live/game.ts';
import { regulation, rulesFor, type RuleProfile } from '../rules/profiles.ts';

/** The editable game on the scorekeeper's review screen. */
export interface Draft {
  date: string;
  opponent: string;
  site: Site;
  ourScore: number;
  oppScore: number;
  players: PlayerLine[];
  /** null = opponent page not recorded. */
  oppTotals: TeamTotals | null;
  ourPeriods: PeriodLine | null;
  oppPeriods: PeriodLine | null;
  /** Full record from live scoring, saved as recorded. */
  sheet?: SheetRecord;
}

export const blankLine = (jersey = ''): PlayerLine => ({ jersey, periods: 0, fouls: 0, techs: 0, fg2: 0, fg3: 0, fta: 0, ftm: 0 });
export const blankTotals = (): TeamTotals => ({ fg2: 0, fg3: 0, fta: 0, ftm: 0, fouls: 0, techs: 0 });
/** Zeros for each regulation period of the rules (COMSAC: 5). */
export const blankPeriods = (rules: RuleProfile = rulesFor()): PeriodLine =>
  ({ points: Array(regulation(rules)).fill(0), teamFouls: Array(regulation(rules)).fill(0) });

export function blankDraft(today: string): Draft {
  return { date: today, opponent: '', site: 'home', ourScore: 0, oppScore: 0, players: [], oppTotals: null, ourPeriods: null, oppPeriods: null };
}

export function draftFromGame(g: Game): Draft {
  return {
    date: g.date, opponent: g.opponent, site: g.site, ourScore: g.ourScore, oppScore: g.oppScore,
    players: g.players.map(l => ({ ...l })),
    oppTotals: g.opponentTotals ? { ...g.opponentTotals } : null,
    ourPeriods: g.ourPeriods ? { points: [...g.ourPeriods.points], teamFouls: [...g.ourPeriods.teamFouls] } : null,
    oppPeriods: g.oppPeriods ? { points: [...g.oppPeriods.points], teamFouls: [...g.oppPeriods.teamFouls] } : null,
    ...(g.sheet ? { sheet: g.sheet } : {}),
  };
}

/** The game that will be saved. Rows with no jersey number are dropped. */
export function draftToGame(d: Draft): Omit<Game, 'id'> {
  return {
    date: d.date,
    opponent: d.opponent.trim(),
    site: d.site,
    ourScore: d.ourScore,
    oppScore: d.oppScore,
    players: d.players.filter(l => l.jersey.trim() !== '').map(l => ({ ...l, jersey: l.jersey.trim() })),
    ...(d.oppTotals ? { opponentTotals: d.oppTotals } : {}),
    ...(d.ourPeriods ? { ourPeriods: d.ourPeriods } : {}),
    ...(d.oppPeriods ? { oppPeriods: d.oppPeriods } : {}),
    ...(d.sheet ? { sheet: d.sheet } : {}),
  };
}

/** Fill the draft from one scanned page. Returns notes about anything to double-check. */
export function applyScan(d: Draft, result: ScanResult, which: 'ours' | 'opp'): { draft: Draft; notes: string[] } {
  const { side, notes } = sideFromResult(result, which === 'ours' ? 'Our team' : 'Opponent');
  const date = d.date || (result.layout === 'current' ? result.scan.date : null) || '';
  if (which === 'ours') {
    return { draft: { ...d, date, ourScore: side.score, players: side.players, ourPeriods: side.periods ?? null }, notes };
  }
  return { draft: { ...d, date, oppScore: side.score, oppTotals: side.totals, oppPeriods: side.periods ?? null }, notes };
}
