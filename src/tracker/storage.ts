import type { TrackGame } from './track.ts';

/**
 * Tracked games are saved on this device only (browser localStorage) after every tap, like the scorebook's laptop
 * storage. Players are jersey numbers only. A linked game's record also goes to the scorebook laptop.
 */
const INDEX = 'bb-track-index';
const key = (id: string) => `bb-track:${id}`;
const read = <T,>(k: string, fallback: T): T => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) as T : fallback; } catch { return fallback; } };
const write = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } };

export function listTrackGames(): TrackGame[] {
  return read<string[]>(INDEX, []).map(loadTrackGame).filter((x): x is TrackGame => !!x).sort((a, b) => b.created - a.created);
}
export function loadTrackGame(id: string): TrackGame | null {
  const v = read<TrackGame | null>(key(id), null);
  return v && Array.isArray(v.events) && Array.isArray(v.roster) ? v : null;
}
/** Returns false if the browser refused to save (storage full or blocked). */
export function saveTrackGame(v: TrackGame): boolean {
  const ok = write(key(v.id), v);
  const idx = read<string[]>(INDEX, []);
  if (!idx.includes(v.id)) write(INDEX, [...idx, v.id]);
  return ok;
}
export function deleteTrackGame(id: string) {
  try { localStorage.removeItem(key(id)); } catch { /* ignore */ }
  write(INDEX, read<string[]>(INDEX, []).filter(x => x !== id));
}
