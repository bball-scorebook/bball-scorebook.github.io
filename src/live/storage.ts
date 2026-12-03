import { upgradePast, type LiveGame, type OurTeam } from './game.ts';

/**
 * Live games are saved on this laptop only (browser localStorage), after every
 * tap, so closing the tab or losing Wi-Fi loses nothing. Player names typed
 * before the game live here and nowhere else.
 */
const INDEX = 'scorebook-live-index';
const key = (id: string) => `scorebook-live:${id}`;

function readIndex(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(INDEX) ?? '[]');
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch { return []; }
}

export function listGames(): LiveGame[] {
  return readIndex().map(loadGame).filter((g): g is LiveGame => !!g).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function loadGame(id: string): LiveGame | null {
  try {
    const g = JSON.parse(localStorage.getItem(key(id)) ?? 'null');
    return g && typeof g === 'object' && Array.isArray(g.marks) ? upgradePast(g as LiveGame) : null;
  } catch { return null; }
}

/** Returns false if the browser refused to save (storage full or blocked). */
export function saveGame(g: LiveGame): boolean {
  try {
    localStorage.setItem(key(g.id), JSON.stringify(g));
    const idx = readIndex();
    if (!idx.includes(g.id)) localStorage.setItem(INDEX, JSON.stringify([...idx, g.id]));
    return true;
  } catch { return false; }
}

export function deleteGame(id: string) {
  try {
    localStorage.removeItem(key(id));
    localStorage.setItem(INDEX, JSON.stringify(readIndex().filter(x => x !== id)));
  } catch { /* nothing to do */ }
}

export const newId = () => (crypto.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`);

/**
 * The teams we keep the book for, with rosters, on this laptop only. Most
 * recently used first; new games start with that one.
 */
const OUR_TEAMS = 'scorebook-our-teams';

export function listOurTeams(): OurTeam[] {
  try {
    const v = JSON.parse(localStorage.getItem(OUR_TEAMS) ?? '[]');
    return (Array.isArray(v) ? v : [])
      .filter((t): t is OurTeam => !!t && typeof t === 'object' && typeof t.id === 'string' && typeof t.name === 'string' && Array.isArray(t.roster))
      .sort((a, b) => (b.usedAt ?? '').localeCompare(a.usedAt ?? ''));
  } catch { return []; }
}

export const loadOurTeam = (id: string) => listOurTeams().find(t => t.id === id) ?? null;

export function saveOurTeam(t: OurTeam): boolean {
  try {
    localStorage.setItem(OUR_TEAMS, JSON.stringify([t, ...listOurTeams().filter(x => x.id !== t.id)]));
    return true;
  } catch { return false; }
}

/** Remember which website team and season this team's games go to. */
export function linkOurTeam(id: string, link: { teamId: string; seasonId: string }) {
  const t = loadOurTeam(id);
  if (t) saveOurTeam({ ...t, link });
}

export function forgetOurTeam(id: string) {
  try { localStorage.setItem(OUR_TEAMS, JSON.stringify(listOurTeams().filter(x => x.id !== id))); } catch { /* nothing to do */ }
}
