import { isOvertime, maxPeriods, periodLabel, regulation, rulesFor, type RuleProfile } from '../rules/profiles.ts';
import { BONUS_FOUL, isTotalsOnly, keptFouls, keptShooting, type Game, type JerseyMode, type PlayerLine, type PlayerLink, type Season, type Site, type TeamTotals } from './types.ts';

/** A game's rule profile: its own key, else its saved sheet's, else COMSAC. */
export const gameRules = (g: Pick<Game, 'rules' | 'sheet'>): RuleProfile => rulesFor(g.rules ?? g.sheet?.rules);

/** A line's points: 2s, 3s and free throws made, or the typed total when the sheet didn't keep shooting. */
export const linePoints = (l: Pick<PlayerLine, 'fg2' | 'fg3' | 'ftm' | 'points' | 'kept'>): number =>
  keptShooting(l) ? l.fg2 * 2 + l.fg3 * 3 + l.ftm : l.points ?? 0;

/** Games copied from a paper sheet that kept player totals only (no periods played, nothing by period). */
export const isTotalsOnlyGame = (g: Pick<Game, 'players'>): boolean => g.players.some(isTotalsOnly);

/** Games whose sheet kept our 2s, 3s and free throws. */
export const keptShootingGame = (g: Pick<Game, 'players'>): boolean => g.players.every(keptShooting);

/** Games whose sheet kept our personal fouls and technicals. */
export const keptFoulsGame = (g: Pick<Game, 'players'>): boolean => g.players.every(keptFouls);

/** For the notes beside the stats: how many games left each stat out. */
export function missingStats(games: readonly Game[]): { totalsOnly: number; noShooting: number; noFouls: number } {
  return {
    totalsOnly: games.filter(isTotalsOnlyGame).length,
    noShooting: games.filter(g => !keptShootingGame(g)).length,
    noFouls: games.filter(g => !keptFoulsGame(g)).length,
  };
}

/** Free-throw percentage, or null when no free throws were attempted. */
export const ftPct = (ftm: number, fta: number): number | null => (fta > 0 ? ftm / fta : null);

const playedIn = (l: PlayerLine): boolean =>
  isTotalsOnly(l) || l.periods > 0 || l.fouls > 0 || l.techs > 0 || l.fg2 > 0 || l.fg3 > 0 || l.fta > 0;

// ---------------------------------------------------------------- player identity

export interface PlayerIdentity {
  /** Stable key for grouping a player's games. */
  readonly key: string;
  /** What the coach sees, e.g. "#12" or "#12 / #21". */
  readonly label: string;
  /** Sort value: the number the player is best known by. */
  readonly sortNumber: number;
}

const num = (j: string): number => {
  const n = Number.parseInt(j, 10);
  return Number.isNaN(n) ? Number.MAX_SAFE_INTEGER : n;
};

/**
 * Work out who a jersey number belongs to.
 * - single mode: the number is the player.
 * - home-away mode: a home number is the player; an away number linked to a
 *   home number joins that player; an unlinked away number stands alone.
 */
export function identify(jersey: string, site: Site, mode: JerseyMode, links: readonly PlayerLink[]): PlayerIdentity {
  const j = jersey.trim();
  if (mode === 'single') return { key: `#${j}`, label: `#${j}`, sortNumber: num(j) };
  if (site === 'home') {
    const link = links.find(l => l.home === j);
    return { key: `#${j}`, label: link && link.away !== j ? `#${j} / #${link.away}` : `#${j}`, sortNumber: num(j) };
  }
  const link = links.find(l => l.away === j);
  if (link) return { key: `#${link.home}`, label: link.away !== link.home ? `#${link.home} / #${link.away}` : `#${link.home}`, sortNumber: num(link.home) };
  return { key: `away#${j}`, label: `#${j} (away)`, sortNumber: num(j) };
}

// ---------------------------------------------------------------- player season totals

export interface PlayerTotals {
  readonly key: string;
  readonly label: string;
  readonly sortNumber: number;
  readonly games: number;
  readonly periods: number;
  readonly fouls: number;
  readonly techs: number;
  readonly fg2: number;
  readonly fg3: number;
  readonly fta: number;
  readonly ftm: number;
  readonly points: number;
  readonly ftPct: number | null;
  readonly ppg: number;
  /** Points per period played (only games where periods played was recorded), or null if none were. */
  readonly pointsPerPeriod: number | null;
  /** Personal fouls per period played (only games where periods played was recorded), or null if none were. */
  readonly foulsPerPeriod: number | null;
  /** Games in which the player had 4 or more personal fouls. */
  readonly foulTroubleGames: number;
  /** Games from a totals-only sheet: in points, games and PPG (and shooting or fouls when kept), never in periods. */
  readonly totalsOnlyGames: number;
}

/** Personal fouls at which a game counts as foul trouble. */
export const FOUL_TROUBLE = 4;

export function playerTotals(season: Season, mode: JerseyMode, links: readonly PlayerLink[]): PlayerTotals[] {
  // perPeriod: points and fouls from games where periods played was recorded
  // (older-book scans leave it at 0), so per-period rates aren't inflated.
  const acc = new Map<string, { id: PlayerIdentity; gameIds: Set<string>; trouble: number; totalsOnly: number; points: number; s: Omit<PlayerLine, 'jersey' | 'points' | 'kept'>; perPeriod: { points: number; fouls: number } }>();
  for (const game of season.games) {
    for (const line of game.players) {
      if (!playedIn(line)) continue;
      const id = identify(line.jersey, game.site, mode, links);
      const cur = acc.get(id.key) ?? { id, gameIds: new Set<string>(), trouble: 0, totalsOnly: 0, points: 0, s: { periods: 0, fouls: 0, techs: 0, fg2: 0, fg3: 0, fta: 0, ftm: 0 }, perPeriod: { points: 0, fouls: 0 } };
      if (line.periods > 0) cur.perPeriod = { points: cur.perPeriod.points + linePoints(line), fouls: cur.perPeriod.fouls + line.fouls };
      cur.gameIds.add(game.id);
      cur.points += linePoints(line);
      if (isTotalsOnly(line)) cur.totalsOnly++;
      if (line.fouls >= FOUL_TROUBLE) cur.trouble++;
      cur.s = {
        periods: cur.s.periods + line.periods, fouls: cur.s.fouls + line.fouls, techs: cur.s.techs + line.techs,
        fg2: cur.s.fg2 + line.fg2, fg3: cur.s.fg3 + line.fg3, fta: cur.s.fta + line.fta, ftm: cur.s.ftm + line.ftm,
      };
      acc.set(id.key, cur);
    }
  }
  return [...acc.values()].map(({ id, gameIds, trouble, totalsOnly, points, s, perPeriod }) => {
    return {
      key: id.key, label: id.label, sortNumber: id.sortNumber, games: gameIds.size, ...s, points,
      ftPct: ftPct(s.ftm, s.fta), ppg: points / gameIds.size,
      pointsPerPeriod: s.periods > 0 ? perPeriod.points / s.periods : null,
      foulsPerPeriod: s.periods > 0 ? perPeriod.fouls / s.periods : null,
      foulTroubleGames: trouble, totalsOnlyGames: totalsOnly,
    };
  });
}

// ---------------------------------------------------------------- one player's games

export interface GameLogEntry {
  readonly game: Game;
  readonly line: PlayerLine;
  readonly points: number;
}

/** Every game a player appeared in, oldest first, joining home and away numbers as `identify` does. */
export function playerGameLog(season: Season, key: string, mode: JerseyMode, links: readonly PlayerLink[]): GameLogEntry[] {
  const out: GameLogEntry[] = [];
  for (const game of byDate(season.games)) {
    for (const line of game.players) {
      if (playedIn(line) && identify(line.jersey, game.site, mode, links).key === key) out.push({ game, line, points: linePoints(line) });
    }
  }
  return out;
}

// ---------------------------------------------------------------- by period

export interface PeriodRow {
  /** 0-4 for periods 1-5, 5 for overtime. */
  readonly index: number;
  readonly label: string;
  /** An overtime column (its averages are over overtime games only). */
  readonly overtime: boolean;
  /** Games with period data for this period. */
  readonly games: number;
  readonly ourPoints: number | null;
  readonly oppPoints: number | null;
  readonly ourFouls: number | null;
  readonly oppFouls: number | null;
  /** Periods in which our team reached the 5th team foul (the opponent shot two). */
  readonly ourBonus: number;
  /** Periods in which the opponent reached the 5th team foul (we shot two). */
  readonly oppBonus: number;
}

/**
 * Averages for each period over the games that recorded both teams' period
 * numbers. Overtime is included only if a game went to overtime, and its
 * averages are over overtime games only. Periods and labels follow the season's
 * rule profile (a season is kept under one set of rules; COMSAC when none is saved).
 */
export function periodSummary(season: Season): { rows: PeriodRow[]; games: number } {
  const withData = season.games.filter(g => g.ourPeriods && g.oppPeriods);
  const rules = gameRules(withData[0] ?? season.games[0] ?? {});
  const rows: PeriodRow[] = [];
  for (let i = 0; i < maxPeriods(rules); i++) {
    const gs = withData.filter(g => g.ourPeriods!.points.length > i && g.oppPeriods!.points.length > i);
    if (i >= regulation(rules) && gs.length === 0) continue;
    const avg = (f: (g: Game) => number) => (gs.length ? gs.reduce((s, g) => s + f(g), 0) / gs.length : null);
    rows.push({
      index: i, label: periodLabel(rules, i), overtime: isOvertime(rules, i), games: gs.length,
      ourPoints: avg(g => g.ourPeriods!.points[i]),
      oppPoints: avg(g => g.oppPeriods!.points[i]),
      ourFouls: avg(g => g.ourPeriods!.teamFouls[i] ?? 0),
      oppFouls: avg(g => g.oppPeriods!.teamFouls[i] ?? 0),
      ourBonus: gs.filter(g => (g.ourPeriods!.teamFouls[i] ?? 0) >= BONUS_FOUL).length,
      oppBonus: gs.filter(g => (g.oppPeriods!.teamFouls[i] ?? 0) >= BONUS_FOUL).length,
    });
  }
  return { rows, games: withData.length };
}

// ---------------------------------------------------------------- team and opponent totals

export interface SideTotals {
  readonly games: number;
  readonly points: number;
  readonly fg2: number;
  readonly fg3: number;
  readonly fta: number;
  readonly ftm: number;
  readonly fouls: number;
  readonly techs: number;
  readonly ftPct: number | null;
}

export interface TeamSummary {
  readonly wins: number;
  readonly losses: number;
  readonly team: SideTotals;
  /** Points allowed always come from the final score; the rest only from games where the opponent page was scanned. */
  readonly opponents: SideTotals;
  /** Games whose opponent page was scanned, which the opponent shooting and foul totals are based on. */
  readonly opponentDetailGames: number;
  /** Games whose sheet kept our 2s, 3s and free throws: our shooting averages are based on these. */
  readonly ourShootingGames: number;
  /** Games whose sheet kept our fouls: our foul averages are based on these. */
  readonly ourFoulGames: number;
}

const emptyCounts = () => ({ fg2: 0, fg3: 0, fta: 0, ftm: 0, fouls: 0, techs: 0 });

const add = (a: ReturnType<typeof emptyCounts>, b: TeamTotals | PlayerLine) => ({
  fg2: a.fg2 + b.fg2, fg3: a.fg3 + b.fg3, fta: a.fta + b.fta, ftm: a.ftm + b.ftm, fouls: a.fouls + b.fouls, techs: a.techs + b.techs,
});

export function teamSummary(season: Season): TeamSummary {
  let wins = 0, losses = 0, pf = 0, pa = 0, detail = 0, ourShooting = 0, ourFoul = 0;
  let us = emptyCounts(), them = emptyCounts();
  for (const g of season.games) {
    if (g.ourScore > g.oppScore) wins++; else if (g.ourScore < g.oppScore) losses++;
    pf += g.ourScore; pa += g.oppScore;
    for (const l of g.players) us = add(us, l);
    if (keptShootingGame(g)) ourShooting++;
    if (keptFoulsGame(g)) ourFoul++;
    if (g.opponentTotals) { them = add(them, g.opponentTotals); detail++; }
  }
  const n = season.games.length;
  return {
    wins, losses, opponentDetailGames: detail, ourShootingGames: ourShooting, ourFoulGames: ourFoul,
    team: { games: n, points: pf, ...us, ftPct: ftPct(us.ftm, us.fta) },
    opponents: { games: n, points: pa, ...them, ftPct: ftPct(them.ftm, them.fta) },
  };
}

/** Game result from our side: W, L or T. */
export const result = (g: Game): 'W' | 'L' | 'T' => (g.ourScore > g.oppScore ? 'W' : g.ourScore < g.oppScore ? 'L' : 'T');

export const byDate = (games: readonly Game[]): Game[] => [...games].sort((a, b) => a.date.localeCompare(b.date));
