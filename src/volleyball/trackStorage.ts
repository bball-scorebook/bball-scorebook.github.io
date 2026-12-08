import type { TrackMatch } from './track.ts';

/**
 * Tracked matches are saved on this device only (browser localStorage) after every tap,
 * like the scorebook's laptop storage. Players are jersey numbers only.
 */
const INDEX = 'vb-track-index', TEAMS = 'vb-track-teams';
const key = (id: string) => `vb-track:${id}`;
const read = <T,>(k: string, fallback: T): T => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) as T : fallback; } catch { return fallback; } };
const write = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } };

export function listTracks(): TrackMatch[] {
  return read<string[]>(INDEX, []).map(loadTrack).filter((x): x is TrackMatch => !!x).sort((a, b) => b.created - a.created);
}
export function loadTrack(id: string): TrackMatch | null {
  const v = read<TrackMatch | null>(key(id), null);
  return v && Array.isArray(v.sets) ? v : null;
}
export function saveTrack(v: TrackMatch): boolean {
  const ok = write(key(v.id), v);
  const idx = read<string[]>(INDEX, []);
  if (!idx.includes(v.id)) write(INDEX, [...idx, v.id]);
  return ok;
}
export function deleteTrack(id: string) {
  try { localStorage.removeItem(key(id)); } catch { /* ignore */ }
  write(INDEX, read<string[]>(INDEX, []).filter(x => x !== id));
}

/** Our teams as typed on this device: a name and every jersey number seen. */
export interface TrackTeam { name: string; roster: string[] }
export const listTrackTeams = (): TrackTeam[] => read<TrackTeam[]>(TEAMS, []);
export function rememberTrackTeam(t: TrackTeam) {
  write(TEAMS, [t, ...listTrackTeams().filter(x => x.name !== t.name)].slice(0, 12));
}
