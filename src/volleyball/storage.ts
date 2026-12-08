import type { Match } from './match.ts';

/**
 * Volleyball matches being scored live are saved on this laptop only (browser
 * localStorage) after every press. Our team's saved rosters (jersey numbers) too.
 */
export interface VbLive {
  id: string;
  created: number;
  date: string;
  site: string;
  scorer: string;
  start: string;
  end: string;
  roster: string[];
  /** The opponent's full squad (jersey numbers), optional. */
  oppRoster?: string[];
  /** Lineup cards: each set's planned starting six per team, filled before or between sets. */
  plan?: Record<'home' | 'away', string[]>[];
  ourTeamId?: string;
  practice?: boolean;
  match: Match;
  submittedId?: string;
  /** Code for linking the action tracker (PeerJS), laptop only. */
  linkCode?: string;
  /** Serve-order check for the current service turn (`set:term`), laptop only. */
  serveCheck?: { key: string; status: 'ok' | 'other'; actual?: string };
}

export interface VbOurTeam {
  id: string;
  /** Older saved teams have only `name`; newer ones also school, mascot and an optional label like "8th Grade Girls". */
  name: string;
  school?: string;
  mascot?: string;
  label?: string;
  roster: string[]; // every uniform number seen for this team, across matches
  color?: string;
  link?: { teamId: string; seasonId: string };
}

const INDEX = 'vb-live-index', TEAMS = 'vb-our-teams';
const key = (id: string) => `vb-live:${id}`;
const read = <T,>(k: string, fallback: T): T => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) as T : fallback; } catch { return fallback; } };
const write = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } };

export const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

export function listMatches(): VbLive[] {
  return read<string[]>(INDEX, []).map(loadMatch).filter((x): x is VbLive => !!x).sort((a, b) => b.created - a.created);
}
export function loadMatch(id: string): VbLive | null {
  const v = read<VbLive | null>(key(id), null);
  return v && v.match && Array.isArray(v.match.sets) ? v : null;
}
export function saveMatch(v: VbLive): boolean {
  const ok = write(key(v.id), v);
  const idx = read<string[]>(INDEX, []);
  if (!idx.includes(v.id)) write(INDEX, [...idx, v.id]);
  return ok;
}
export function deleteMatch(id: string) {
  try { localStorage.removeItem(key(id)); } catch { /* ignore */ }
  write(INDEX, read<string[]>(INDEX, []).filter(x => x !== id));
}
export const listOurTeams = (): VbOurTeam[] => read<VbOurTeam[]>(TEAMS, []);
export function saveOurTeam(t: VbOurTeam) {
  const all = listOurTeams().filter(x => x.id !== t.id);
  write(TEAMS, [t, ...all]);
}

export function deleteOurTeam(id: string) {
  write(TEAMS, listOurTeams().filter(t => t.id !== id));
}
