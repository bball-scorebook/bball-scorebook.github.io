// Messages between the basketball scorebook laptop (/live, the host) and the action tracker (/track) over PeerJS
// (Ben, 2026-12-09). Pure: no browser or network code (that is in src/components/link/usePeerLink.ts).
// Players travel as jersey numbers only; names typed on the laptop stay there.
import type { LiveGame, Side } from '../live/game.ts';
import * as G from '../live/game.ts';
import { eligibility } from '../live/rules.ts';
import { jsort, type BookItem, type TEvent, type Team, type TrackGame } from './track.ts';

/** One scorebook mark, short. `p` = the scorebook's period (0-4 = 1st-5th, 5 = OT); `at` = laptop time. */
export interface HostMark { id: number; s: Team; k: 'fg' | 'ft' | 'foul' | 'tech' | 'timeout' | 'coachTech' | 'pob'; p: number; j?: string; v?: 2 | 3; made?: boolean; clock?: string; at?: number }
/** What the tracker needs from the scorebook. */
export interface HostState {
  k: 'state'; v: 1;
  gameId: string; us: string; them: string; date: string;
  /** The laptop's clock when sent, so the tracker can line up times from the two devices. */
  now: number;
  period: number;
  /** Players here today, by jersey number. */
  roster: Record<Team, string[]>;
  /** Our players who can't go in now (fouled out, ejected, injured, playing-time limits), with the reason. */
  out: { j: string; why: string }[];
  marks: HostMark[];
  arrow: Team | null;
  /** Team fouls in the current period (the bonus comes from these). */
  fouls: Record<Team, number>;
  score: Record<Team, number>;
}
/** What the tracker sends back: its whole record, kept with the game on the laptop. */
export interface TrackRecord { v: 1; id: string; date: string; us: string; them: string; roster: string[]; events: TEvent[] }
export type HostMsg = HostState | { k: 'got'; n: number };
export type TrackerMsg = { k: 'track'; v: 1; data: TrackRecord };

const KINDS = new Set(['fg', 'ft', 'foul', 'tech', 'timeout', 'coachTech', 'pob']);

/** The scorebook's state for the tracker. `now` = the laptop's clock. */
export function hostState(g: LiveGame, now: number): HostState {
  const sides: Side[] = ['us', 'them'];
  const roster = Object.fromEntries(sides.map(s => [s, G.present(g, s).map(r => r.jersey).filter(j => /^\d{1,2}$/.test(j)).sort(jsort)])) as Record<Team, string[]>;
  const out = roster.us.flatMap(j => { const e = eligibility(g, 'us', j); return e.ok ? [] : [{ j, why: e.reason }]; });
  const marks: HostMark[] = g.marks.filter(m => KINDS.has(m.kind)).map(m => {
    const b: HostMark = { id: m.id, s: m.side, k: m.kind as HostMark['k'], p: m.period, ...(m.at ? { at: m.at } : {}) };
    if ('jersey' in m) b.j = m.jersey;
    if (m.kind === 'fg') b.v = m.value;
    if (m.kind === 'ft') b.made = m.made;
    if ((m.kind === 'timeout' || m.kind === 'pob') && m.clock) b.clock = m.clock;
    return b;
  });
  return {
    k: 'state', v: 1, gameId: g.id, us: g.usName || 'Our team', them: g.themName || 'Opponent', date: g.date, now, period: g.period,
    roster, out, marks, arrow: G.possessionArrow(g),
    fouls: { us: G.teamFouls(g, 'us', g.period), them: G.teamFouls(g, 'them', g.period) },
    score: { us: G.score(g, 'us'), them: G.score(g, 'them') },
  };
}

/** The scorebook's period as the tracker counts them (1-5, 6 = overtime). */
export const trackPeriod = (p: number) => p + 1;

/** The scorebook's points as items the end-of-period check can pair with the tracker's baskets. */
export function bookItems(h: HostState | undefined): BookItem[] {
  if (!h) return [];
  return h.marks.flatMap(m => {
    const pts = m.k === 'fg' ? m.v ?? 0 : m.k === 'ft' && m.made ? 1 : 0;
    return pts ? [{ id: `m${m.id}`, per: trackPeriod(m.p), team: m.s, j: m.j ?? null, pts }] : [];
  });
}

export interface HostTimeout { id: number; team: Team; per: number; clock?: string; at?: number; n: number }
/**
 * The scorebook's time-outs, numbered per team (regulation and overtime counted apart), with their times moved
 * onto this device's clock (`offset` = laptop clock minus this device's clock).
 */
export function hostTimeouts(h: HostState | undefined, offset = 0): HostTimeout[] {
  if (!h) return [];
  const count: Record<string, number> = {};
  return h.marks.filter(m => m.k === 'timeout').map(m => {
    const key = `${m.s}${m.p >= 5 ? 'ot' : ''}`;
    count[key] = (count[key] ?? 0) + 1;
    return { id: m.id, team: m.s, per: trackPeriod(m.p), ...(m.clock ? { clock: m.clock } : {}), ...(m.at ? { at: m.at - offset } : {}), n: count[key] };
  });
}

/** Six letters and digits that are easy to read aloud (no 0/O, 1/I). */
export function linkCode(rand: () => number = Math.random): string {
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return Array.from({ length: 6 }, () => A[Math.floor(rand() * A.length)]).join('');
}

/**
 * Brings a tracked game up to date with the scorebook: names and date (once), the roster (in jersey order before the
 * first tap; afterwards new numbers only join the bench, so the replay keeps its starting five), the last state and
 * the clock difference. Returns null when nothing changed apart from the clock.
 */
export function applyHost(t: TrackGame, s: HostState, localNow: number): TrackGame {
  const n: TrackGame = { ...t, host: s, offset: s.now - localNow, liveId: s.gameId };
  if (!t.us || t.us === 'Us') n.us = s.us;
  if (!t.them || t.them === 'Opponent') n.them = s.them;
  if (!t.events.length) { n.date = s.date; n.roster = [...s.roster.us]; }
  else n.roster = [...t.roster, ...s.roster.us.filter(j => !t.roster.includes(j))];
  return n;
}

export const trackRecord = (t: TrackGame): TrackRecord => ({ v: 1, id: t.id, date: t.date, us: t.us, them: t.them, roster: [...t.roster], events: t.events });

/** Accepts tracker data only in the expected shape. */
export function parseTrackRecord(v: unknown): TrackRecord | null {
  if (!v || typeof v !== 'object') return null;
  const r = v as Record<string, unknown>;
  if (r.v !== 1 || typeof r.id !== 'string' || !Array.isArray(r.events) || !Array.isArray(r.roster)) return null;
  return {
    v: 1, id: r.id, date: String(r.date ?? ''), us: String(r.us ?? ''), them: String(r.them ?? ''),
    roster: r.roster.map(String).filter(j => /^\d{1,2}$/.test(j)),
    events: (r.events as unknown[]).filter((e): e is TEvent => !!e && typeof e === 'object' && typeof (e as TEvent).t === 'string' && typeof (e as TEvent).id === 'number').slice(0, 20000),
  };
}
