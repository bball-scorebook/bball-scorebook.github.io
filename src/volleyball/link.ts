// Messages between the scorebook laptop (/vb/live, the host) and the action tracker (/vb/track) over PeerJS
// (Ben, 2026-12-08). Pure: no browser or network code (that is in src/components/vb/useLink.ts).
import { onCourt, other, playSet, type Match } from './match.ts';
import type { Team, TrackMatch, TrackRecord } from './track.ts';

export interface LinkSet { lineup: string[]; first: Team | null; started: boolean; done: boolean }
/** What the tracker needs from the scorebook: our lineups, who is on the court and serving, and the official score. */
export interface LinkState {
  k: 'state'; v: 1;
  matchId: string; ours: string; opp: string; date: string; roster: string[];
  sets: LinkSet[];
  /** The set in play: our six in court positions I-VI, the serving team, the rotation (serving-order spot in I), the score. */
  cur: { set: number; on: string[]; serving: Team; rot: number; score: Record<Team, number> } | null;
  done: boolean;
}
export type HostMsg = LinkState | { k: 'got'; pts: number };
export type TrackerMsg = { k: 'track'; v: 1; data: TrackRecord } | { k: 'hello' };

export function linkState(v: { id: string; date: string; roster: string[]; match: Match }): LinkState {
  const m = v.match, us = m.our, them = other(us), t = (s: typeof us): Team => (s === us ? 'us' : 'them');
  const sets = m.sets.map(s => ({ lineup: [...s.lineup[us]], first: s.first ? t(s.first) : null, started: s.started, done: s.done }));
  const i = m.sets.length - 1, s = m.sets[i];
  let cur: LinkState['cur'] = null;
  if (s && s.started && s.first && !s.done) {
    const d = playSet(m, i), oc = onCourt(d, us), serving = t(d.serving);
    // The scorebook keeps the NEXT server's spot; while receiving, that player still stands in position II.
    const base = serving === 'us' ? d.ridx[us] : (d.ridx[us] + 5) % 6;
    cur = { set: i, on: [0, 1, 2, 3, 4, 5].map(k => oc[(base + k) % 6]), serving, rot: base, score: { us: d.score[us], them: d.score[them] } };
  }
  return { k: 'state', v: 1, matchId: v.id, ours: m.names[us], opp: m.names[them], date: v.date, roster: [...v.roster], sets, cur, done: m.done };
}

/** Six letters and digits that are easy to read aloud (no 0/O, 1/I). */
export function linkCode(rand: () => number = Math.random): string {
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return Array.from({ length: 6 }, () => A[Math.floor(rand() * A.length)]).join('');
}

/**
 * Brings a tracked match up to date with the scorebook: team names and date (once), roster, and one tracker set per
 * started scorebook set with the scorebook's lineup and first server. Sets that already have rallies keep their own
 * lineup. Returns null when nothing changed. Teams change ends each set, so a new set starts flipped from the last.
 */
export function applyHostState(t: TrackMatch, s: LinkState): TrackMatch | null {
  const n: TrackMatch = structuredClone(t);
  if (!n.ours) { n.ours = s.ours; n.opp = s.opp; n.date = s.date; }
  n.liveId = s.matchId;
  n.roster = [...new Set([...n.roster, ...s.roster, ...s.sets.flatMap(x => x.lineup)])].filter(x => /^\d{1,2}$/.test(x)).sort((a, b) => +a - +b);
  s.sets.forEach((h, i) => {
    if (!h.started || !h.first || h.lineup.length !== 6) return;
    const mine = n.sets[i];
    if (!mine) {
      if (i !== n.sets.length) return;
      const prev = n.sets[i - 1];
      n.sets.push({ lineup: [...h.lineup], first: h.first, events: [], done: h.done, ...(prev && !prev.flip ? { flip: true } : {}) });
    } else {
      if (!mine.events.length) { mine.lineup = [...h.lineup]; mine.first = h.first; }
      mine.done = h.done;
    }
  });
  return JSON.stringify(n) === JSON.stringify(t) ? null : n;
}
