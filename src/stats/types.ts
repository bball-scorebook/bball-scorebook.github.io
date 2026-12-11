import type { SheetRecord } from '../live/game.ts';
import type { RulesKey } from '../rules/profiles.ts';

/**
 * Data model for one coach's scorebook. Pure types: no React, no database.
 *
 * Players are identified only by jersey number. Opponents are recorded as
 * team totals only, never as individual players.
 */

/**
 * `single`: a player wears the same number at home and away.
 * `home-away`: a player may wear different numbers; `playerLinks` says which
 * home number and away number belong to the same player.
 */
export type JerseyMode = 'single' | 'home-away';

export interface PlayerLink {
  readonly home: string;
  readonly away: string;
}

export type Site = 'home' | 'away';

/** One player's line from the scoresheet's scoring summary for one game. */
export interface PlayerLine {
  readonly jersey: string;
  /** Number of periods (1 to 5) the player was slashed in as having played. */
  readonly periods: number;
  readonly fouls: number;
  readonly techs: number;
  readonly fg2: number;
  readonly fg3: number;
  readonly fta: number;
  readonly ftm: number;
  /**
   * A player's total points when the sheet didn't keep 2s, 3s and free throws
   * (e.g. an away scorekeeper's tally). Set only when shooting wasn't kept;
   * otherwise points are 2s, 3s and free throws made.
   */
  readonly points?: number;
  /**
   * Totals-only sheets (a past game copied from paper with player totals but
   * nothing by period): which stats the sheet kept beyond total points. Periods
   * played are never kept on such a sheet. A stat that wasn't kept stays 0 and
   * the season numbers leave this game out of it rather than count zeros.
   * Absent on a full sheet. (Older points-only lines have `points` and no `kept`:
   * they kept neither.)
   */
  readonly kept?: Kept;
}

/** What a totals-only sheet kept beyond each player's total points. */
export interface Kept {
  /** 2s, 3s, free throws attempted and made. */
  readonly shooting: boolean;
  /** Personal fouls and technicals. */
  readonly fouls: boolean;
}

/** True for a line from a totals-only sheet (no periods played, nothing by period). */
export const isTotalsOnly = (l: Pick<PlayerLine, 'points' | 'kept'>): boolean => l.kept !== undefined || l.points !== undefined;

/** True when the line's 2s, 3s and free throws are known. */
export const keptShooting = (l: Pick<PlayerLine, 'points' | 'kept'>): boolean => (l.kept ? l.kept.shooting : l.points === undefined);

/** True when the line's personal fouls and technicals are known. */
export const keptFouls = (l: Pick<PlayerLine, 'points' | 'kept'>): boolean => (l.kept ? l.kept.fouls : l.points === undefined);

/** True when the line's periods played are known (full sheets; 0 still means not recorded on older-book scans). */
export const keptPeriods = (l: Pick<PlayerLine, 'points' | 'kept'>): boolean => !isTotalsOnly(l);

export interface TeamTotals {
  readonly fg2: number;
  readonly fg3: number;
  readonly fta: number;
  readonly ftm: number;
  readonly fouls: number;
  readonly techs: number;
}

/**
 * One team's numbers period by period, one entry per period column of the game's
 * rule profile (COMSAC: index 0-4 are periods 1-5; index 5, when present, is overtime).
 * - points: from the period score boxes (each box minus the one before it).
 * - teamFouls: the slashed team-foul boxes, 0 to 10 (two rows of five per
 *   period). The 5th foul sends the other team to the line for two shots.
 */
export interface PeriodLine {
  readonly points: readonly number[];
  readonly teamFouls: readonly number[];
}

export const TEAM_FOUL_BOXES = 10;
/** Team foul at which the other team shoots two free throws, for that foul and every one after it in the period. */
export const BONUS_FOUL = 5;

export interface Game {
  readonly id: string;
  /** ISO date, YYYY-MM-DD. */
  readonly date: string;
  readonly opponent: string;
  readonly site: Site;
  readonly ourScore: number;
  readonly oppScore: number;
  readonly players: readonly PlayerLine[];
  /** Optional: only when the opponent's page was scanned too. */
  readonly opponentTotals?: TeamTotals;
  /** Optional period-by-period numbers for our team and the opponent. */
  readonly ourPeriods?: PeriodLine;
  readonly oppPeriods?: PeriodLine;
  /** Optional full click record from live scoring (jersey numbers only), for the filled-in sheets. */
  readonly sheet?: SheetRecord;
  /** Optional: the action tracker's record for this game (numbers only), from the saved sheet. */
  readonly track?: import('../tracker/track.ts').TrackRecord;
  /** The rule profile the game was kept under (`src/rules/profiles.ts`); none (every game so far) = COMSAC. */
  readonly rules?: RulesKey;
}

export interface Season {
  readonly id: string;
  readonly label: string;
  readonly games: readonly Game[];
}

export interface Team {
  /** URL path for the coach's page, e.g. "smith" → bball-scorebook.github.io/smith */
  readonly slug: string;
  readonly name: string;
  readonly jerseyMode: JerseyMode;
  readonly playerLinks: readonly PlayerLink[];
  readonly seasons: readonly Season[];
  /** True for invented demonstration data. */
  readonly sample?: boolean;
}
