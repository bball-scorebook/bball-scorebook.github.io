// Volleyball action tracker: what happened in each rally. Our players by jersey number, the
// opponent by kind of hit only. Companion to the scorebook (Ben, 2026-12-07). Pure: no React,
// browser, network or database code (see AGENTS.md); tested in tests/track.test.ts.

export type Team = 'us' | 'them';
export const otherTeam = (t: Team): Team => (t === 'us' ? 'them' : 'us');
export const ROMAN_POS = ['I', 'II', 'III', 'IV', 'V', 'VI'] as const;

export type Hit = 'serve' | 'bump' | 'set' | 'attack' | 'block' | 'touch';
/** One contact with the ball. `num` only for our players. `with`: block partners. `perfect`: graded perfect pass. */
export interface Contact { team: Team; num?: string; hit: Hit; how?: 'spike' | 'tip'; with?: string[]; perfect?: boolean }

/**
 * Places around the court, as the tracker draws it (our team on the right):
 * oob:0-2 behind the opponent's end line (top, middle, bottom), oob:3-5 behind ours,
 * oob:6-8 along the top sideline (opponent half, at the net, our half), oob:9-11 along the bottom sideline;
 * net:0-2 top/middle/bottom of the net; post:0-1 top/bottom post; 'other' = a fault with no place (foot fault).
 */
export type Place = string;
export const TMB = ['top', 'middle', 'bottom'] as const;
const SIDELINE = ['opponent half', 'at the net', 'our half'] as const;
export function placeName(p: Place): string {
  const [k, v] = p.split(':'), i = +v;
  if (k === 'oob') {
    if (i < 3) return `out past the opponent's end line (${TMB[i]})`;
    if (i < 6) return `out past our end line (${TMB[i - 3]})`;
    return `out over the ${i < 9 ? 'top' : 'bottom'} sideline (${SIDELINE[(i - 6) % 3]})`;
  }
  if (k === 'net') return `into the net (${TMB[i]})`;
  if (k === 'post') return `off the ${i ? 'bottom' : 'top'} post`;
  return 'fault (foot fault or other)';
}
/** How a missed serve went wrong, for the team that served. */
export function missKind(p: Place, server: Team): 'Long' | 'Wide' | 'Net' | 'Post' | 'Other fault' {
  const [k, v] = p.split(':'), i = +v;
  if (k === 'net') return 'Net';
  if (k === 'post') return 'Post';
  if (k !== 'oob') return 'Other fault';
  const long = server === 'us' ? i < 3 : i >= 3 && i < 6;
  return long ? 'Long' : 'Wide';
}

/** Where an untouched ball landed: which court, meters from the net and from the top sideline (court is 9 x 9 per side). */
export interface Landing { side: Team; fromNet: number; fromTop: number }

export type EndKind =
  | 'ace'   // the serve won directly: untouched landing (`land`, `re` = who should have taken it), or ACE pressed
  | 'serr'  // missed serve; `at`
  | 'dead'  // ball out, into the net or off a post during the rally; `at`
  | 'land'  // landed in, untouched; `land`
  | 'net'   // player in or under the net; `by`, `under`
  | 'bhe'   // ball-handling error called by the referee; `by`, `num` (ours), `bhe`
  | 'hand'  // point chosen by hand (nothing else recorded)
  | 'ref';  // a referee's call (REF button), or a penalty / out-of-turn point the scorebook sent; `ref`, `by`

export interface TrackPoint {
  t: 'pt';
  srv: Team;
  /** Our six on the court at the serve, court positions I-VI. */
  on: string[];
  /** Which of our serving-order spots (I-VI, as on the lineup card) stands in position I: the rotation. */
  rot: number;
  rally: Contact[];
  end: EndKind;
  win: Team;
  at?: Place;
  land?: Landing;
  by?: Team;
  num?: string;
  under?: boolean;
  bhe?: 'held' | 'double';
  /** Our reception error on an opponent's untouched ace: a jersey number or 'team' (between two players). */
  re?: string;
  /** REF calls (Ben, 2026-12-08): overlap, four hits, back-row attack/block, other; from the linked scorebook: penalty, order. */
  ref?: RefCall;
  /** The scorebook's rally number this point matches (penalty / out-of-turn points sent over the link). */
  bk?: number;
  /** Score after this point. */
  sc: Record<Team, number>;
}
export type RefCall = 'overlap' | 'four' | 'backrow' | 'other' | 'penalty' | 'order';
export const REF_TEXT: Record<RefCall, string> = {
  overlap: 'overlap (position fault)', four: 'four hits', backrow: 'back-row attack or block', other: 'referee call',
  penalty: 'penalty point (from the scorebook)', order: 'served out of turn (from the scorebook)',
};
export interface TrackSub { t: 'sub'; pos: number; inN: string }
export type TrackEvent = TrackPoint | TrackSub;
export interface TrackSet {
  /** Our serving order I-VI, as on the lineup card (the scorebook's order). */
  lineup: string[];
  first: Team;
  events: TrackEvent[];
  done: boolean;
  /** View only: our team drawn on the left (Flip sides). Off by default (Ben); a new set keeps the last set's choice. */
  flip?: boolean;
}
export interface TrackMatch {
  id: string;
  created: number;
  date: string;
  ours: string;
  opp: string;
  roster: string[];
  /** Setup option: a PERFECT button on serve receive (Ben, 2026-12-08). Pass ratings only count matches with it on. */
  gradePerfect: boolean;
  sets: TrackSet[];
  ourTeamId?: string;
  practice?: boolean;
  /** Linked scorebook: its link code and its match id (one tracked match per scorebook match). */
  link?: string;
  liveId?: string;
}

export interface TrackState { on: string[]; serving: Team; rot: number; score: Record<Team, number> }

/**
 * Replays a set: who is on the court in positions I-VI, who serves, the rotation and the score.
 * A team receiving first rotates before its first serve, so its first server (card I) starts in position II.
 */
export function replaySet(s: TrackSet): TrackState {
  const L = s.lineup;
  const st: TrackState = { on: s.first === 'us' ? [...L] : [L[5], ...L.slice(0, 5)], serving: s.first, rot: s.first === 'us' ? 0 : 5, score: { us: 0, them: 0 } };
  for (const e of s.events) {
    if (e.t === 'sub') { st.on[e.pos] = e.inN; continue; }
    st.score = { ...e.sc };
    if (e.win === 'us' && st.serving === 'them') { st.on = [...st.on.slice(1), st.on[0]]; st.rot = (st.rot + 1) % 6; }
    st.serving = e.win;
  }
  return st;
}

/** Front-row positions II, III, IV (indexes 1-3) can block; partners are the neighbours. */
export const isFront = (pos: number) => pos >= 1 && pos <= 3;
export const blockNeighbours = (pos: number): number[] => (pos === 2 ? [1, 3] : pos === 1 || pos === 3 ? [2] : []);

/** Index of the contact that won a dead ball or landing for `w`, walking back past the loser's touches; -1 if none. */
function winnerContact(p: TrackPoint): number {
  if (p.end !== 'dead' && p.end !== 'land') return -1;
  let i = p.rally.length - 1;
  while (i >= 0 && p.rally[i].team !== p.win && p.rally[i].hit === 'touch') i--;
  return i >= 0 && p.rally[i].team === p.win ? i : -1;
}
/**
 * Kill (Ben, 2026-12-07): an attack (spike or tip) that wins the point, landing in untouched or after the
 * other team only touched it (in or out). Returns the attack's index in the rally, or -1.
 */
export function killIndex(p: TrackPoint): number {
  const i = winnerContact(p);
  return i >= 0 && p.rally[i].hit === 'attack' ? i : -1;
}
/** Block point: same, but the winner's last contact was a block. */
export function blockIndex(p: TrackPoint): number {
  const i = winnerContact(p);
  return i >= 0 && p.rally[i].hit === 'block' ? i : -1;
}

/**
 * Whether the serve was an ace, and who is charged with the reception error. An ace is ACE pressed, or the
 * receiving team losing the rally before sending the ball back when its first contact was an uncontrolled TOUCH,
 * or a ball-handling error on that first contact (a reception error, not a BHE). `re`: our jersey, 'team', or
 * undefined for the opponent (no numbers).
 */
export function serveAce(p: TrackPoint): { ace: boolean; re?: string } {
  const rcv = otherTeam(p.srv);
  if (p.end === 'ace') return { ace: true, re: rcv === 'us' ? p.re ?? 'team' : undefined };
  // The receiving team overlapping: an ace for the server and a team reception error.
  if (p.end === 'ref') return p.ref === 'overlap' && p.by === rcv ? { ace: true, re: rcv === 'us' ? 'team' : undefined } : { ace: false };
  if (p.win !== p.srv || p.end === 'serr' || p.end === 'hand') return { ace: false };
  if (p.end === 'bhe' && p.by === rcv && p.rally.length === 1) return { ace: true, re: rcv === 'us' ? p.num ?? 'team' : undefined };
  const r = p.rally;
  if (r.length < 2 || r[1].team !== rcv || r[1].hit !== 'touch') return { ace: false };
  if (r.slice(1).some(c => c.team !== rcv)) return { ace: false }; // the ball came back over
  return { ace: true, re: rcv === 'us' ? r[1].num : undefined };
}

/** Whether a BHE is charged as a ball-handling error (not on serve receive, where it is a reception error). */
export const isBhe = (p: TrackPoint) => p.end === 'bhe' && !(p.rally.length === 1 && p.by === otherTeam(p.srv));

/**
 * Serve-receive grade for the receiving team's first contact (Ben, 2026-12-08): 0 = reception error (ace),
 * 1 = no attack came from it (sent back as a free ball, or lost), 2 = led to a set and an attack ("good"),
 * 3 = good and marked PERFECT. null when the serve was missed or nothing was received.
 */
export function passGrade(p: TrackPoint): { num?: string; team: Team; grade: 0 | 1 | 2 | 3 } | null {
  const rcv = otherTeam(p.srv), a = serveAce(p);
  if (a.ace) return { team: rcv, num: rcv === 'us' ? a.re : undefined, grade: 0 };
  const r = p.rally;
  if (p.end === 'serr' || r.length < 2 || r[1].team !== rcv) return null;
  let j = 1;
  while (j < r.length && r[j].team === rcv) j++;
  const attacked = r.slice(1, j).some(c => c.hit === 'attack');
  return { team: rcv, num: r[1].num, grade: attacked ? (r[1].perfect ? 3 : 2) : 1 };
}

/** Indexes of free balls: a team's bump or set that the other team plays next, or that lands in on their side. */
export function freeBalls(p: TrackPoint): number[] {
  const out: number[] = [], r = p.rally;
  r.forEach((c, j) => {
    if (c.hit !== 'bump' && c.hit !== 'set') return;
    const nx = r[j + 1];
    if (nx ? nx.team !== c.team && nx.hit !== 'block' : p.end === 'land' && p.land?.side === otherTeam(c.team)) out.push(j);
  });
  return out;
}

/** Index of the receiving team's first attack before the ball first goes back over (first-ball attack), or -1. */
export function firstBallAttack(p: TrackPoint): number {
  const rcv = otherTeam(p.srv), r = p.rally;
  if (r.length < 2 || r[1].team !== rcv) return -1;
  for (let j = 1; j < r.length && r[j].team === rcv; j++) if (r[j].hit === 'attack') return j;
  return -1;
}

/** Short description of a contact: "#7 spike", "OPP bump". */
export const contactText = (c: Contact) => (c.team === 'us' ? `#${c.num} ${c.how ?? c.hit}` : `OPP ${c.how ?? (c.hit === 'bump' ? 'received' : c.hit)}`);

/** One line for the rally log: how the point ended, kills, blocks and aces. */
export function pointText(p: TrackPoint): string {
  const last = p.rally[p.rally.length - 1], who = (t?: Team) => (t === 'us' ? 'US' : 'OPP');
  const after = last && last.hit !== 'serve' ? ` after ${contactText(last)}` : '';
  let s: string;
  switch (p.end) {
    case 'ace': s = p.srv === 'us' ? `#${p.on[0]} ace` : `Opponent ace${p.re ? (p.re === 'team' ? ' (between players)' : ` on #${p.re}`) : ''}`; break;
    case 'serr': s = `${p.srv === 'us' ? `#${p.on[0]}` : 'Opponent'} serve error: ${placeName(p.at ?? 'other')}`; break;
    case 'dead': s = `Ball ${placeName(p.at ?? 'other')}${after}`; break;
    case 'land': s = `Landed in on ${p.land?.side === 'us' ? 'our' : 'their'} court${after}`; break;
    case 'net': s = `Player ${p.under ? 'under' : 'in'} the net: ${who(p.by)}`; break;
    case 'bhe': s = `Ball-handling error (${p.bhe === 'double' ? 'double contact' : 'held ball'}): ${p.by === 'us' ? `#${p.num}` : 'OPP'}`; break;
    case 'ref': s = p.ref === 'penalty' ? `Penalty point against ${who(p.by)} (from the scorebook)` : p.ref === 'order' ? `${who(p.by)} served out of turn (from the scorebook)` : `Referee: ${REF_TEXT[p.ref ?? 'other']} by ${who(p.by)}`; break;
    default: s = 'Point entered by hand';
  }
  const k = killIndex(p), b = blockIndex(p), a = serveAce(p);
  if (k >= 0) s += `. KILL: ${contactText(p.rally[k])}`;
  if (b >= 0) { const c = p.rally[b]; s += `. BLOCK: ${c.team === 'us' ? `#${[c.num, ...(c.with ?? [])].join(' + #')}` : 'OPP'}`; }
  if (a.ace && p.end !== 'ace') s += `. ACE${a.re === 'team' ? ' (team reception error)' : a.re ? ` (reception error #${a.re})` : ''}`;
  return `${s}. Point ${who(p.win)}`;
}

/**
 * The tracker's data as saved with the scorebook's match on the website (`record.track`): jersey numbers and
 * fixed words only, no team names. Built by `trackRecord`, which keeps only known keys and values.
 */
export interface TrackRecord { version: 1; graded: boolean; sets: TrackSet[] }

const HITS: Hit[] = ['serve', 'bump', 'set', 'attack', 'block', 'touch'];
const ENDS: EndKind[] = ['ace', 'serr', 'dead', 'land', 'net', 'bhe', 'hand', 'ref'];
const REFS: RefCall[] = ['overlap', 'four', 'backrow', 'other', 'penalty', 'order'];
const jersey = (n: unknown): n is string => typeof n === 'string' && /^\d{1,2}$/.test(n);
const team = (t: unknown): t is Team => t === 'us' || t === 'them';
const place = (p: unknown): p is Place => typeof p === 'string' && /^(oob:([0-9]|1[01])|net:[012]|post:[01]|other)$/.test(p);
const meters = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(9, Math.round(v * 10) / 10)) : 0);
const count = (v: unknown) => (typeof v === 'number' && Number.isInteger(v) && v >= 0 && v < 100 ? v : 0);

export function trackRecord(m: Pick<TrackMatch, 'gradePerfect' | 'sets'>): TrackRecord {
  return {
    version: 1, graded: !!m.gradePerfect,
    sets: m.sets.filter(s => s.lineup.length === 6 && s.lineup.every(jersey) && team(s.first)).map(s => ({
      lineup: [...s.lineup], first: s.first, done: !!s.done, ...(s.flip ? { flip: true } : {}),
      events: s.events.flatMap((e): TrackEvent[] => {
        if (e.t === 'sub') return jersey(e.inN) && Number.isInteger(e.pos) && e.pos >= 0 && e.pos < 6 ? [{ t: 'sub', pos: e.pos, inN: e.inN }] : [];
        if (!team(e.srv) || !team(e.win) || !ENDS.includes(e.end) || !Array.isArray(e.on) || e.on.length !== 6 || !e.on.every(jersey)) return [];
        const p: TrackPoint = {
          t: 'pt', srv: e.srv, on: [...e.on], rot: count(e.rot) % 6, end: e.end, win: e.win, sc: { us: count(e.sc?.us), them: count(e.sc?.them) },
          rally: (e.rally ?? []).filter(c => team(c.team) && HITS.includes(c.hit)).slice(0, 60).map(c => ({
            team: c.team, hit: c.hit,
            ...(c.team === 'us' && jersey(c.num) ? { num: c.num } : {}),
            ...(c.how === 'spike' || c.how === 'tip' ? { how: c.how } : {}),
            ...(c.team === 'us' && Array.isArray(c.with) && c.with.length ? { with: c.with.filter(jersey).slice(0, 2) } : {}),
            ...(c.perfect ? { perfect: true } : {}),
          })),
        };
        if (place(e.at)) p.at = e.at;
        if (e.land && team(e.land.side)) p.land = { side: e.land.side, fromNet: meters(e.land.fromNet), fromTop: meters(e.land.fromTop) };
        if (team(e.by)) p.by = e.by;
        if (e.by === 'us' && jersey(e.num)) p.num = e.num;
        if (e.under) p.under = true;
        if (e.bhe === 'held' || e.bhe === 'double') p.bhe = e.bhe;
        if (jersey(e.re) || e.re === 'team') p.re = e.re;
        if (e.ref && REFS.includes(e.ref)) p.ref = e.ref;
        if (Number.isInteger(e.bk) && (e.bk as number) >= 0 && (e.bk as number) < 1000) p.bk = e.bk;
        return [p];
      }),
    })),
  };
}
