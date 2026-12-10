import { parseSheetRecord } from '../live/game.ts';
import { TEAM_FOUL_BOXES, type Game, type JerseyMode, type PeriodLine, type PlayerLine, type Season, type Team, type TeamTotals } from '../stats/types.ts';

/**
 * Database rows (scorebook schema) and their conversion to the stats model.
 * Pure: no network. JSON columns are parsed defensively so one bad row cannot
 * break a coach's page.
 */

export interface GameRow {
  id: string;
  season_id: string;
  played_on: string;
  opponent: string;
  site: string;
  our_score: number;
  opp_score: number;
  players: unknown;
  opponent_totals: unknown;
  our_periods: unknown;
  opp_periods: unknown;
  sheet?: unknown;
}

export interface SeasonRow {
  id: string;
  label: string;
  created_at: string;
  games?: GameRow[] | null;
}

export interface TeamRow {
  id: string;
  slug: string;
  name: string;
  jersey_mode: string;
  player_links?: { home: string; away: string }[] | null;
  seasons?: SeasonRow[] | null;
}

const count = (v: unknown): number => (typeof v === 'number' && Number.isInteger(v) && v >= 0 ? v : 0);
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

export function parsePlayers(v: unknown): PlayerLine[] {
  if (!Array.isArray(v)) return [];
  return v.filter(isObj).filter(l => typeof l.jersey === 'string' && l.jersey.trim() !== '').map(l => ({
    jersey: String(l.jersey).trim(),
    periods: count(l.periods), fouls: count(l.fouls), techs: count(l.techs),
    fg2: count(l.fg2), fg3: count(l.fg3), fta: count(l.fta), ftm: count(l.ftm),
    ...(l.points !== undefined && l.points !== null ? { points: count(l.points) } : {}),
    ...(isObj(l.kept) ? { kept: { shooting: l.kept.shooting === true, fouls: l.kept.fouls === true } } : {}),
  }));
}

export function parseTotals(v: unknown): TeamTotals | undefined {
  if (!isObj(v)) return undefined;
  return { fg2: count(v.fg2), fg3: count(v.fg3), fta: count(v.fta), ftm: count(v.ftm), fouls: count(v.fouls), techs: count(v.techs) };
}

export function parsePeriods(v: unknown): PeriodLine | undefined {
  if (!isObj(v) || !Array.isArray(v.points) || !Array.isArray(v.teamFouls)) return undefined;
  const points = v.points.map(count);
  if (points.length < 5 || points.length > 6) return undefined;
  return { points, teamFouls: points.map((_, i) => Math.min(TEAM_FOUL_BOXES, count((v.teamFouls as unknown[])[i]))) };
}

export function gameFromRow(r: GameRow): Game {
  const opponentTotals = parseTotals(r.opponent_totals);
  const ourPeriods = parsePeriods(r.our_periods);
  const oppPeriods = parsePeriods(r.opp_periods);
  const sheet = parseSheetRecord(r.sheet);
  return {
    id: r.id,
    date: r.played_on,
    opponent: r.opponent,
    site: r.site === 'away' ? 'away' : 'home',
    ourScore: count(r.our_score),
    oppScore: count(r.opp_score),
    players: parsePlayers(r.players),
    ...(opponentTotals ? { opponentTotals } : {}),
    ...(ourPeriods ? { ourPeriods } : {}),
    ...(oppPeriods ? { oppPeriods } : {}),
    ...(sheet ? { sheet } : {}),
    ...(sheet?.track ? { track: sheet.track } : {}),
  };
}

export function teamFromRow(r: TeamRow): Team {
  const seasons: Season[] = [...(r.seasons ?? [])]
    .sort((a, b) => a.created_at.localeCompare(b.created_at))
    .map(s => ({
      id: s.id,
      label: s.label,
      games: [...(s.games ?? [])].map(gameFromRow).sort((a, b) => a.date.localeCompare(b.date)),
    }));
  const mode: JerseyMode = r.jersey_mode === 'home-away' ? 'home-away' : 'single';
  return {
    slug: r.slug,
    name: r.name,
    jerseyMode: mode,
    playerLinks: (r.player_links ?? []).map(l => ({ home: l.home, away: l.away })),
    seasons,
  };
}

/** The values written to scorebook.games for a game (insert or update). */
export function gameToRow(g: Omit<Game, 'id'>, seasonId: string) {
  return {
    season_id: seasonId,
    played_on: g.date,
    opponent: g.opponent.trim(),
    site: g.site,
    our_score: g.ourScore,
    opp_score: g.oppScore,
    players: g.players.map(l => ({ jersey: l.jersey, periods: l.periods, fouls: l.fouls, techs: l.techs, fg2: l.fg2, fg3: l.fg3, fta: l.fta, ftm: l.ftm, ...(l.points !== undefined ? { points: l.points } : {}), ...(l.kept ? { kept: { shooting: l.kept.shooting, fouls: l.kept.fouls } } : {}) })),
    opponent_totals: g.opponentTotals ?? null,
    our_periods: g.ourPeriods ?? null,
    opp_periods: g.oppPeriods ?? null,
    sheet: g.sheet ?? null,
  };
}

export const TEAM_SELECT = 'id, slug, name, jersey_mode, player_links(home, away), seasons(id, label, created_at, games(*))';
