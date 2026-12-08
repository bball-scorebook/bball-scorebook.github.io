// Messages between the scorebook laptop (/vb/live, the host) and the action tracker (/vb/track) over PeerJS
// (Ben, 2026-12-08). Pure: no browser or network code (that is in src/components/vb/useLink.ts).
import { onCourt, other, playSet, type Match } from './match.ts';
import { otherTeam, replaySet, type Team, type TrackMatch, type TrackPoint, type TrackRecord } from './track.ts';

export interface LinkSet { lineup: string[]; first: Team | null; started: boolean; done: boolean }
/** What the tracker needs from the scorebook: our lineups, who is on the court and serving, and the official score. */
export interface LinkState {
  k: 'state'; v: 1;
  matchId: string; ours: string; opp: string; date: string; roster: string[];
  sets: LinkSet[];
  /** The set in play: our six in court positions I-VI, the serving team, the rotation (serving-order spot in I), the score. */
  cur: { set: number; on: string[]; serving: Team; rot: number; score: Record<Team, number>; hist?: Spot[] } | null;
  /** This set's points with no rally (penalty points, out-of-turn serves), so the tracker can add them itself. */
  book: BookPoint[];
  done: boolean;
}
/** Our six, the server and the rotation before one rally. `cur.hist[k]` = before the set's rally k (k points played). */
export interface Spot { on: string[]; serving: Team; rot: number }
export interface BookPoint { i: number; kind: 'pen' | 'rot'; win: Team; srv: Team; on: string[]; rot: number; sc: Record<Team, number> }
export type HostMsg = LinkState | { k: 'got'; pts: number };
export type TrackerMsg = { k: 'track'; v: 1; data: TrackRecord } | { k: 'hello' };

export function linkState(v: { id: string; date: string; roster: string[]; match: Match }): LinkState {
  const m = v.match, us = m.our, them = other(us), t = (s: typeof us): Team => (s === us ? 'us' : 'them');
  const sets = m.sets.map(s => ({ lineup: [...s.lineup[us]], first: s.first ? t(s.first) : null, started: s.started, done: s.done }));
  const i = m.sets.length - 1, s = m.sets[i];
  let cur: LinkState['cur'] = null;
  const book: BookPoint[] = [];
  // The scorebook keeps the NEXT server's spot; while receiving, that player still stands in position II.
  const six = (oc: string[], ridx: number, serving: Team) => { const base = serving === 'us' ? ridx : (ridx + 5) % 6; return { on: [0, 1, 2, 3, 4, 5].map(k => oc[(base + k) % 6]), rot: base }; };
  if (s && s.started && s.first && !s.done) {
    const d = playSet(m, i), serving = t(d.serving);
    // Before every rally of the set too, so a tracker that is behind still shows who served the rally it has yet to
    // record (Ben, 2026-12-08: a missed serve tapped on the scorebook first must not move the tracker on).
    const hist = d.rallies.map(r => { const sv = t(r.srv); return { ...six(r.on[us], r.rot[us], sv), serving: sv }; });
    cur = { set: i, ...six(onCourt(d, us), d.ridx[us], serving), serving, score: { us: d.score[us], them: d.score[them] }, hist };
    d.rallies.forEach((r, ri) => {
      if (r.kind !== 'pen' && r.kind !== 'rot') return;
      const win = t(r.w), sc = { us: r.sb[us], them: r.sb[them] };
      sc[win]++;
      book.push({ i: ri, kind: r.kind, win, srv: t(r.srv), ...six(r.on[us], r.rot[us], t(r.srv)), sc });
    });
  }
  return { k: 'state', v: 1, matchId: v.id, ours: m.names[us], opp: m.names[them], date: v.date, roster: [...v.roster], sets, cur, book, done: m.done };
}

/**
 * Who the tracker shows on court and serving: the scorebook's six, server and rotation at the tracker's OWN point count
 * in the set, so it can catch up rally by rally when the scorebook is ahead. The scorebook's current state when the
 * tracker has caught up (or is ahead), or when the scorebook sent no history.
 */
export function linkSpot(cur: NonNullable<LinkState['cur']>, score: Record<Team, number>): Spot {
  const h = cur.hist?.[score.us + score.them];
  return h ?? { on: cur.on, serving: cur.serving, rot: cur.rot };
}

/** Six letters and digits that are easy to read aloud (no 0/O, 1/I). */
export function linkCode(rand: () => number = Math.random): string {
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return Array.from({ length: 6 }, () => A[Math.floor(rand() * A.length)]).join('');
}

/**
 * Brings a tracked match up to date with the scorebook: team names and date (once), roster, and one tracker set per
 * started scorebook set with the scorebook's lineup and first server. Sets that already have rallies keep their own
 * lineup. Returns null when nothing changed. A new set keeps the last set's Flip sides (our team on the right by default).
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
      n.sets.push({ lineup: [...h.lineup], first: h.first, events: [], done: h.done, ...(prev?.flip ? { flip: true } : {}) });
    } else {
      if (!mine.events.length) { mine.lineup = [...h.lineup]; mine.first = h.first; }
      mine.done = h.done;
    }
  });
  return JSON.stringify(n) === JSON.stringify(t) ? null : n;
}

/**
 * Adds the scorebook's no-rally points (penalty points, out-of-turn serves) to the tracker's current set, so the two
 * scores stay aligned without extra taps (Ben, 2026-12-08). A tracker point already recorded for the same score and
 * winner (e.g. SERVE FAULT for an out-of-turn serve) is matched instead of doubled. A point waits until the tracker has
 * recorded the rallies before it. Returns null when nothing changed.
 */
export function applyBookPoints(t: TrackMatch, s: LinkState): TrackMatch | null {
  if (!s.cur || !s.book?.length || !t.sets[s.cur.set]) return null;
  const n: TrackMatch = structuredClone(t), set = n.sets[s.cur.set];
  let changed = false;
  for (const b of s.book) {
    const pts = set.events.filter((e): e is TrackPoint => e.t === 'pt');
    if (pts.some(p => p.bk === b.i)) continue;
    if (pts.length < b.i) break; // the tracker hasn't recorded the rallies before it yet: keep the points in order
    const same = pts.find(p => p.bk == null && p.win === b.win && p.sc.us === b.sc.us && p.sc.them === b.sc.them && (p.end === 'serr' || p.end === 'ref'));
    if (same) { same.bk = b.i; changed = true; continue; }
    const sc = { ...replaySet(set).score }; sc[b.win]++;
    set.events.push({ t: 'pt', srv: b.srv, on: [...b.on], rot: b.rot, rally: [], end: 'ref', ref: b.kind === 'pen' ? 'penalty' : 'order', by: otherTeam(b.win), win: b.win, sc, bk: b.i });
    changed = true;
  }
  return changed ? n : null;
}
