import { newGame, setRoster, type LiveGame, type RosterEntry } from './game.ts';

/**
 * Invented practice teams for trying live scoring before a real game. The
 * names are made up; like any roster names, they stay on the laptop.
 */
export const PRACTICE_US = 'Practice Hawks';
export const PRACTICE_THEM = 'Practice Owls';

export const PRACTICE_ROSTERS: Record<'us' | 'them', RosterEntry[]> = {
  us: [
    { jersey: '2', name: 'Avery' }, { jersey: '4', name: 'Jordan' }, { jersey: '5', name: 'Riley' },
    { jersey: '10', name: 'Casey' }, { jersey: '11', name: 'Morgan' }, { jersey: '12', name: 'Quinn' },
    { jersey: '15', name: 'Taylor' }, { jersey: '20', name: 'Jamie' }, { jersey: '23', name: 'Reese' },
    { jersey: '32', name: 'Drew' },
  ],
  them: [
    { jersey: '1', name: 'Parker' }, { jersey: '3', name: 'Skyler' }, { jersey: '13', name: 'Rowan' },
    { jersey: '14', name: 'Emerson' }, { jersey: '21', name: 'Hayden' }, { jersey: '22', name: 'Finley' },
    { jersey: '24', name: 'Sage' }, { jersey: '30', name: 'Blake' }, { jersey: '33', name: 'Dakota' },
    { jersey: '44', name: 'Kendall' },
  ],
};

export function practiceGame(id: string, now: Date): LiveGame {
  let g: LiveGame = {
    ...newGame(id, now), usName: PRACTICE_US, themName: PRACTICE_THEM,
    // Both schools start with P, so the POB question has something to resolve.
    teamWords: { mascot: { us: 'Hawks', them: 'Owls' }, color: { us: 'White', them: 'Black' } },
    ourColors: { home: 'White', away: 'Navy' },
  };
  g = setRoster(g, 'us', PRACTICE_ROSTERS.us);
  return setRoster(g, 'them', PRACTICE_ROSTERS.them);
}
