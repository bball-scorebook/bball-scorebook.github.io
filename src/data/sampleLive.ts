import * as G from '../live/game.ts';
import type { Game } from '../stats/types.ts';
import { draftToGame } from '../scan/draft.ts';

/**
 * An invented game kept with live scoring, so the sample coach page can show
 * the filled-in scoresheets. Deterministic: the same clicks every time.
 */
export function sampleLiveGame(id: string, date: string, ours: string[], opponent: string): Game {
  let seed = 11;
  const r = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const theirs = ['1', '3', '13', '14', '21', '22', '24', '30', '33', '44'];
  let g = G.newGame(id, new Date(`${date}T18:00:00`));
  g = { ...g, date, site: 'home', usName: 'Sample Team', themName: opponent };
  g = G.setRoster(g, 'us', ours.map(jersey => ({ jersey, name: '' })));
  g = G.setRoster(g, 'them', theirs.map(jersey => ({ jersey, name: '' })));
  g = G.recordTip(g, 'us');
  const last = () => g.marks[g.marks.length - 1].id;
  for (let p = 0; p < 5; p++) {
    g = G.setPeriod(g, p as G.Period);
    if (p >= 1) g = G.recordPeriodStart(g);
    for (let i = 0; i < 12; i++) {
      for (const side of ['us', 'them'] as const) {
        const roster = g.rosters[side];
        const j = roster[Math.floor(r() * (i % 3 === 0 ? roster.length : 6))].jersey;
        const x = r();
        if (x < 0.38) { g = G.addFieldGoal(g, side, j); if (r() < 0.22) g = G.cycleFieldGoal(g, last()); }
        else if (x < 0.52) { g = G.addFreeThrow(g, side, j); if (r() < 0.62) g = G.cycleFreeThrow(g, last()); }
        else if (x < 0.63) g = G.addFoul(g, side, j);
        else if (x < 0.65 && p === 3) g = G.addTimeout(g, side, `${5 - Math.floor(i / 3)}:${String((i * 17) % 60).padStart(2, '0')}`);
      }
      if (i === 6) { g = G.callJumpBall(g); g = G.recordJumpInbound(g, `${G.periodMinutes(g, p) - 2}:${String(12 + p * 7).padStart(2, '0')}`); }
    }
  }
  // Basketball games do not end tied: one more made free throw for the home team if needed.
  if (G.score(g, 'us') === G.score(g, 'them')) { g = G.addFreeThrow(g, 'us', ours[0]); g = G.cycleFreeThrow(g, last()); }
  return { id, ...draftToGame(G.toDraft(g)) };
}

/**
 * An invented away game whose scorekeeper kept only each player's total points,
 * entered as a player-totals past game that kept nothing else, so the sample pages show how those look.
 */
export function samplePointsOnlyGame(id: string, date: string, ours: string[], opponent: string): Game {
  const points = [11, 0, 6, 4, 2, 0, 7, 3];
  let g = G.newPastGame(id, new Date(`${date}T18:00:00`));
  g = { ...g, date, site: 'away', usName: 'Sample Team', themName: opponent };
  g = G.setRoster(g, 'us', ours.map(jersey => ({ jersey, name: '' })));
  g = G.setPastMode(g, 'totals');
  points.forEach((p, i) => { g = G.setPastTotal(g, ours[i], 'points', p); });
  ours.slice(points.length).forEach(j => { g = G.setPastPlayed(g, j, false); });
  g = G.setPastOpponent(g, { score: 29, totals: null });
  return { id, ...draftToGame(G.toDraft(g)) };
}
