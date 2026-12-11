import type { Game, PeriodLine, PlayerLine, Team, TeamTotals } from '../stats/types.ts';
import { linePoints } from '../stats/season.ts';
import { sampleLiveGame, samplePointsOnlyGame } from './sampleLive.ts';
import { sampleTrack } from './sampleTrack.ts';

/**
 * Invented demonstration teams. Every number is generated from a fixed seed so
 * the pages look the same on every visit. No real players or schools.
 */

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const OPPONENTS = ['Eastview', 'Lakeside', 'Maple Grove', 'Northfield', 'Riverbend', 'Southgate', 'Westwood', 'Cedar Hills', 'Pine Ridge', 'Oak Park'];

/** Relative scoring role for each roster spot (bigger = shoots more). */
const ROLES = [1.0, 0.85, 0.75, 0.6, 0.5, 0.4, 0.3, 0.25, 0.2, 0.15, 0.1];

function makeGames(seed: number, homeNumbers: string[], awayNumbers: string[]): Game[] {
  const r = rng(seed);
  const int = (lo: number, hi: number) => lo + Math.floor(r() * (hi - lo + 1));

  /** Split a total into 5 period amounts using the given period weights. */
  const split = (total: number, weights: number[]): number[] => {
    const w = weights.map(x => x * (0.6 + r() * 0.8));
    const sum = w.reduce((a, b) => a + b, 0);
    const parts = w.map(x => Math.floor((total * x) / sum));
    for (let left = total - parts.reduce((a, b) => a + b, 0); left > 0; left--) parts[int(0, 4)]++;
    return parts;
  };
  /** Team fouls per period, capped at the ten boxes on the sheet. */
  const fouls = (total: number, weights: number[]): number[] => split(total, weights).map(n => Math.min(10, n));
  const periods = (points: number, teamFouls: number, scoreW: number[], foulW: number[]): PeriodLine =>
    ({ points: split(points, scoreW), teamFouls: fouls(teamFouls, foulW) });
  const games: Game[] = [];
  for (let g = 0; g < 8; g++) {
    const site = g % 2 === 0 ? 'home' : 'away';
    const numbers = site === 'home' ? homeNumbers : awayNumbers;
    const players: PlayerLine[] = numbers.map((jersey, i) => {
      const role = ROLES[i] ?? 0.1;
      const plays = i < 7 || r() < 0.6;
      if (!plays) return { jersey, periods: 0, fouls: 0, techs: 0, fg2: 0, fg3: 0, fta: 0, ftm: 0 };
      const fta = Math.round(r() * 4 * role);
      return {
        jersey,
        periods: i < 5 ? int(4, 5) : int(1, 3),
        fouls: Math.min(5, int(0, 3)),
        techs: r() < 0.03 ? 1 : 0,
        fg2: Math.round(r() * 6 * role),
        fg3: r() < role * 0.7 ? int(0, 2) : 0,
        fta,
        ftm: Math.round(fta * (0.45 + r() * 0.4)),
      };
    });
    const opp2 = int(8, 17), opp3 = int(0, 5), oppFta = int(4, 16);
    let opponentTotals: TeamTotals = { fg2: opp2, fg3: opp3, fta: oppFta, ftm: Math.round(oppFta * (0.5 + r() * 0.3)), fouls: int(8, 18), techs: r() < 0.1 ? 1 : 0 };
    // Basketball games do not end tied: break any tie with one more opponent free throw.
    if (linePoints(opponentTotals) === players.reduce((s, l) => s + linePoints(l), 0)) {
      opponentTotals = { ...opponentTotals, ftm: opponentTotals.ftm + 1, fta: Math.max(opponentTotals.fta, opponentTotals.ftm + 1) };
    }
    const ourScore = players.reduce((s, l) => s + linePoints(l), 0);
    const oppScore = linePoints(opponentTotals);
    const ourFouls = players.reduce((s, l) => s + l.fouls, 0);
    games.push({
      id: `g${g + 1}`,
      date: sampleDate(g),
      opponent: OPPONENTS[g % OPPONENTS.length],
      site,
      ourScore,
      oppScore,
      players,
      opponentTotals,
      // The sample team starts slowly and fouls more as the game goes on.
      ourPeriods: periods(ourScore, ourFouls, [0.8, 1, 1.1, 1.1, 1.1], [0.7, 0.9, 1, 1.2, 1.4]),
      oppPeriods: periods(oppScore, opponentTotals.fouls, [1.1, 1, 1, 0.95, 0.95], [0.9, 1, 1, 1, 1.1]),
    });
  }
  return games;
}

function sampleDate(i: number): string {
  const d = new Date(Date.UTC(2027, 0, 8 + i * 5));
  return d.toISOString().slice(0, 10);
}

const SINGLE = ['2', '3', '5', '10', '11', '12', '20', '22', '24', '30', '33'];
const HOME = ['4', '10', '12', '14', '20', '21', '22', '24', '30', '32', '40'];
const AWAY = ['5', '11', '13', '15', '23', '25', '31', '33', '35', '41', '45'];

export const SAMPLE_TEAMS: readonly Team[] = [
  {
    slug: 'sample',
    name: 'Sample Team',
    jerseyMode: 'single',
    playerLinks: [],
    sample: true,
    // Games 1-9 come with invented action-tracker records (the points-only game 10 has none, like a real paper game).
    seasons: [{ id: '2026-27', label: '2026–27', games: [...[...makeGames(2027, SINGLE, SINGLE), sampleLiveGame('g9', '2027-02-18', SINGLE, 'Pine Ridge')].map(g => ({ ...g, track: sampleTrack(g, 'Sample Team', !!g.sheet) })), samplePointsOnlyGame('g10', '2027-02-23', SINGLE, 'Oak Park')] }],
  },
  {
    slug: 'sample-home-away',
    name: 'Sample Team (home/away numbers)',
    jerseyMode: 'home-away',
    playerLinks: HOME.map((home, i) => ({ home, away: AWAY[i] })),
    sample: true,
    seasons: [{ id: '2026-27', label: '2026–27', games: makeGames(4242, HOME, AWAY) }],
  },
];
