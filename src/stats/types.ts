import type { SheetRecord } from '../live/game.ts';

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
   * Points only: the sheet kept just this player's total points (e.g. an away
   * scorekeeper's tally). When set, it is the player's points; periods, fouls
   * and the shooting counts are unknown and stay 0, so the per-period rates,
   * shooting and foul numbers leave this game out rather than count it as zeros.
   */
  readonly points?: number;
}

/** True for a player line that recorded total points only. */
export const isPointsOnly = (l: Pick<PlayerLine, 'points'>): boolean => l.points !== undefined;

/** An opponent's team totals for one game (from their facing page). */
export interface TeamTotals {
  readonly fg2: number;
  readonly fg3: number;
  readonly fta: number;
  readonly ftm: number;
  readonly fouls: number;
  readonly techs: number;
}

/**
 * One team's numbers period by period. Index 0-4 are periods 1-5; index 5, when
 * present, is overtime.
 * - points: from the period score boxes (each box minus the one before it).
 * - teamFouls: the slashed team-foul boxes, 0 to 10 (two rows of five per
 *   period). The 5th foul sends the other team to the line for two shots.
 */
export interface PeriodLine {
  readonly points: readonly number[];
  readonly teamFouls: readonly number[];
}

export const REGULATION_PERIODS = 5;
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
