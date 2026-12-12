// Basketball action tracker (/track): the model. Ben, 2026-12-09.
// Every tap is an event; the game state, the stats and the time with the ball are worked out by replaying the
// events, so Undo just drops the last one. Pure: no React, browser or network code. Players are jersey numbers only.

import { regulation, rulesFor, trackPeriodName, trackPeriodShort, type RuleProfile, type RulesKey } from '../rules/profiles.ts';

export type Team = 'us' | 'them';
type B = { id: number; at?: number };
export type TEvent = B & (
  | { t: 'jump'; j: string } | { t: 'tipWon'; j: string } | { t: 'oppTip' } | { t: 'oppBall' }
  | { t: 'held'; side: 'd' | 'o' | 'r' | null; by: string | null; to: Team }
  | { t: 'pass'; j: string } | { t: 'shot'; x: number; y: number; v: 2 | 3 } | { t: 'moveShot'; x: number; y: number; v: 2 | 3 }
  | { t: 'value'; v: 2 | 3 } | { t: 'air' } | { t: 'oblk' } | { t: 'shotFoul' } | { t: 'make' }
  | { t: 'miss'; reb?: string } | { t: 'ftMiss' } | { t: 'ftFoot' } | { t: 'ftRim' }
  | { t: 'fouled'; k: 'shoot' | 'bonus' | 'oob'; n: number }
  | { t: 'to'; k: string } | { t: 'defl' } | { t: 'recover'; j: string } | { t: 'inbound'; j: string; spot: string }
  | { t: 'opp'; pts: number } | { t: 'def'; j: string; k: DefKind } | { t: 'dbRec'; j: string } | { t: 'dbTheirs' } | { t: 'dbOut'; to: Team }
  | { t: 'oppTO'; k: string } | { t: 'sub'; in: string; out: string } | { t: 'weFoul'; j: string } | { t: 'end' }
  | { t: 'fixValue'; sid: number; v: number } | { t: 'fixShooter'; sid: number; j: string } | { t: 'addBasket'; per: number; j: string; v: number }
  | { t: 'void'; sid: number } | { t: 'oppAdj'; per: number; pts: number } | { t: 'keep'; key: string }
);
/** An event before it gets its id and time. */
export type NewEvent = TEvent extends infer E ? E extends TEvent ? Omit<E, 'id' | 'at'> : never : never;
export type DefKind = 'reb' | 'steal' | 'loose' | 'charge' | 'defl' | 'block';
/** Corrections made at the end-of-period check: they don't copy into anything else. */
export const FIX = new Set(['fixValue', 'fixShooter', 'addBasket', 'void', 'oppAdj', 'keep']);

export const TOS: [string, string][] = [['control', 'Lost control'], ['oob', 'Out of bounds'], ['travel', 'Travel'], ['double', 'Double dribble'], ['three', '3 seconds'], ['back', 'Backcourt'], ['five', '5 seconds'], ['other', 'Other']];
export const TOL: Record<string, string> = { ...Object.fromEntries(TOS), dribble: 'Stolen (dribble)', pass: 'Pass stolen', charge: 'Offensive charge', loose: 'Their loose ball' };
export const VIOL: [string, string][] = [['travel', 'Travel'], ['double', 'Double dribble'], ['three', '3 seconds'], ['five', '5 seconds'], ['ten', '10 seconds'], ['back', 'Backcourt'], ['kick', 'Kicked ball']];
export const OTOL: Record<string, string> = { oob: 'Out of bounds', other: 'Other', steal: 'Steal', charge: 'Charge', ...Object.fromEntries(VIOL) };
export const DEF: Record<DefKind, [string, string]> = {
  reb: ['Defensive rebound', 'Who got the defensive rebound?'], steal: ['Steal', 'Who got the steal?'], loose: ['Loose ball', 'Who came up with the loose ball?'],
  charge: ['Charge taken', 'Who took the charge?'], defl: ['Deflection', 'Who got the deflection?'], block: ['Blocked shot', 'Who blocked the shot?'],
};
/** Inbound spots around the court, in court units (10 = 1 ft; basket end at y = 0, half court at y = 420). */
export const SPOTS = [
  { k: 'baseL', name: 'the baseline (left of the basket)', x: 120, y: -20 }, { k: 'baseR', name: 'the baseline (right of the basket)', x: 380, y: -20 },
  { k: 'sL1', name: 'the left sideline, near the baseline', x: -20, y: 90 }, { k: 'sL2', name: 'the left sideline, wing', x: -20, y: 240 }, { k: 'sL3', name: 'the left sideline, near half court', x: -20, y: 385 },
  { k: 'sR1', name: 'the right sideline, near the baseline', x: 520, y: 90 }, { k: 'sR2', name: 'the right sideline, wing', x: 520, y: 240 }, { k: 'sR3', name: 'the right sideline, near half court', x: 520, y: 385 },
  { k: 'bL', name: 'the left sideline, backcourt', x: -20, y: 462 }, { k: 'bR', name: 'the right sideline, backcourt', x: 520, y: 462 },
  { k: 'end', name: 'the far endline', x: 250, y: 592 },
];
export const spotName = (k: string) => SPOTS.find(s => s.k === k)?.name ?? 'out of bounds';
/** NFHS 3-point line: 19'9" from the centre of the basket (5'3" from the baseline). */
export const shotValue = (x: number, y: number): 2 | 3 => y <= 52.5 ? (x < 52.5 || x > 447.5 ? 3 : 2) : (Math.hypot(x - 250, y - 52.5) > 197.5 ? 3 : 2);
/** A period (1 = the first) in sentences, under the rules (COMSAC when none are given): "period 2", "overtime", "OT 2". */
export const pname = (p: number, rules: RuleProfile = rulesFor()) => trackPeriodName(rules, p);
/** A period, short: "P2", "OT", "OT2". */
export const pshort = (p: number, rules: RuleProfile = rulesFor()) => trackPeriodShort(rules, p);
export const ord = (n: number) => ['1st', '2nd', '3rd'][n - 1] ?? `${n}th`;
export const jsort = (a: string, b: string) => (parseInt(a, 10) - parseInt(b, 10)) || (a.length - b.length);

export type Phase = 'pregame' | 'tip' | 'ours' | 'loose' | 'shot' | 'ft' | 'theirs' | 'needIn' | 'dblock';
export const OFF: Phase[] = ['ours', 'loose', 'shot', 'ft'];
export interface Shot { id: number; per: number; j: string; x?: number; y?: number; v: number; made: boolean; air?: boolean; fouled?: boolean; blocked?: boolean; ast?: string | null; added?: boolean; fixed?: boolean; void?: boolean }
export interface Pending { kind: 'shot'; id: number; j: string; x: number; y: number; v: 2 | 3; air: boolean; fouled: boolean; blocked?: boolean; ast: string | null }
export interface PendingFT { kind: 'ft'; j: string; total: number; n: number }
export interface PlayerCounts { oreb: number; dreb: number; stl: number; to: number; pass: number; fd: number; pf: number; jump: number; loose: number; defl: number; blk: number; chg: number; hbF: number; hbL: number; hbR: number }
export interface TimeTotals { us: number; them: number; hold: Record<string, number>; touch: Record<string, number>; longest: Record<string, number> }
export interface LogLine { id: number; per: number; t: string; at?: number }
export interface TrackState {
  period: number; phase: Phase; handler: string | null; lastHandler: string | null; inbounding: string | null;
  pending: Pending | PendingFT | null; jumper: string | null; blocker: string | null; needSpot: string | null;
  lastPass: { from: string; to: string } | null; arrow: Team | null;
  active: string[]; bench: string[]; shots: Shot[]; fts: Shot[]; opp: { id: number; per: number; pts: number; adj?: boolean }[];
  log: LogLine[]; tf: Record<Team, Record<number, number>>; m: Record<string, PlayerCounts>; keeps: Set<string>;
  toKinds: Record<string, number>; oppTO: Record<string, number>; defl: number; time: TimeTotals; curHold: number;
  /** Their and-one (Ben, 2026-12-12): our foul right after their basket gives them 1 free throw; shots left. */
  theirFT: number; /** Their basket was the last thing tapped (subs aside): an Our foul now is an and-one. */ andOneOpen: boolean;
}
/** `rules`: the game's rule profile (COMSAC when left out). */
export interface Replay { events: TEvent[]; roster: string[]; us: string; them: string; rules?: RuleProfile }

const blank = (): PlayerCounts => ({ oreb: 0, dreb: 0, stl: 0, to: 0, pass: 0, fd: 0, pf: 0, jump: 0, loose: 0, defl: 0, blk: 0, chg: 0, hbF: 0, hbL: 0, hbR: 0 });

/**
 * Replays the events. `stops` are times (on this device's clock) when play stopped for something the tracker
 * doesn't tap, such as a time-out from the scorebook: the time after one until the next tap counts for nobody.
 */
/** What the analysis sees after each event (src/tracker/analysis.ts). */
export interface Step { e: TEvent; before: { phase: Phase; period: number; active: string[]; handler: string | null; lastHandler: string | null }; st: TrackState }
export function replay(g: Replay, stops: number[] = [], observe?: (s: Step) => void): TrackState {
  const st: TrackState = {
    period: 1, phase: 'pregame', handler: null, lastHandler: null, inbounding: null, pending: null, jumper: null, blocker: null, needSpot: null,
    lastPass: null, arrow: null, active: g.roster.slice(0, 5), bench: g.roster.slice(5).sort(jsort), shots: [], fts: [], opp: [], log: [],
    tf: { us: {}, them: {} }, m: {}, keeps: new Set(), toKinds: {}, oppTO: {}, defl: 0, time: { us: 0, them: 0, hold: {}, touch: {}, longest: {} }, curHold: 0, theirFT: 0, andOneOpen: false,
  };
  const US = g.us || 'Us', THEM = g.them || 'Opponent';
  const P = (j: string) => (st.m[j] ??= blank());
  const toTheirs = () => { st.phase = 'theirs'; st.handler = null; st.pending = null; st.inbounding = null; st.lastPass = null; st.needSpot = null; };
  const needIn = (s: string | null) => { st.phase = 'needIn'; st.needSpot = s; st.handler = null; st.pending = null; st.inbounding = null; st.lastPass = null; };
  const ours = (j: string) => { st.phase = 'ours'; st.handler = j; st.pending = null; st.needSpot = null; };
  const foul = (side: Team) => { st.tf[side][st.period] = (st.tf[side][st.period] ?? 0) + 1; };
  const nextFT = () => { const p = st.pending as PendingFT; if (p.n < p.total) p.n++; else toTheirs(); };
  const find = (id: number) => st.shots.find(s => s.id === id) ?? st.fts.find(s => s.id === id);
  const R = g.rules ?? rulesFor();
  // Periods after the first start with the arrow team's throw-in; overtimes start with a jump ball.
  const startArrow = (to: Team) => { if (st.phase === 'pregame' && st.period > 1 && st.period <= regulation(R)) st.arrow = to === 'us' ? 'them' : 'us'; };
  const holder = () => st.phase === 'ours' && st.handler != null && !st.inbounding ? st.handler : null;
  const T = st.time;
  let lastAt: number | null = null;
  for (const e of g.events) {
    const before = observe ? { phase: st.phase, period: st.period, active: [...st.active], handler: st.handler, lastHandler: st.lastHandler } : null;
    const h0 = holder();
    if (e.at && lastAt) {
      const stop = stops.find(t => t > lastAt! && t < e.at!);
      const dt = Math.min((stop ?? e.at) - lastAt, 60000);
      if (h0 != null) { T.us += dt; T.hold[h0] = (T.hold[h0] ?? 0) + dt; st.curHold += dt; }
      else if (st.phase === 'loose' || st.phase === 'shot') T.us += dt;
      else if (st.phase === 'theirs' && !st.theirFT) T.them += dt; // their free throw: a dead ball, nobody's time
    }
    if (e.at) lastAt = e.at;
    const p = st.pending, per = st.period, L = (t: string) => st.log.push({ id: e.id, per, t, at: e.at });
    const ps = p?.kind === 'shot' ? p : null, pf = p?.kind === 'ft' ? p : null;
    const andOne = st.andOneOpen; st.andOneOpen = e.t === 'sub' ? andOne : false;
    const reb = (r: string | undefined) => {
      if (r === 'opp') { L(`${THEM} rebound`); toTheirs(); }
      else if (r === 'outUs') { L('Out of bounds off us — their ball'); toTheirs(); }
      else if (r === 'out') { L('Out of bounds off them — our ball'); needIn(null); }
      else if (r) { P(r).oreb++; L(`#${r} offensive rebound`); st.lastPass = null; ours(r); }
    };
    const missShot = () => { if (ps) { st.shots.push({ id: ps.id, per, j: ps.j, x: ps.x, y: ps.y, v: ps.v, made: false, air: ps.air, fouled: ps.fouled, blocked: ps.blocked }); L(`#${ps.j} misses`); } };
    switch (e.t) {
      case 'jump': st.phase = 'tip'; st.jumper = e.j; P(e.j).jump++; st.arrow = null; L(`Jump ball — #${e.j} jumping`); break;
      case 'tipWon': L(`${US} win the tip — #${e.j} has it`); st.jumper = null; st.lastPass = null; st.arrow = 'them'; ours(e.j); break;
      case 'oppTip': L(`${THEM} win the tip`); st.jumper = null; st.arrow = 'us'; toTheirs(); break;
      case 'oppBall': startArrow('them'); L(`${THEM} ball`); toTheirs(); break;
      case 'held': {
        missShot();
        const k = e.side === 'd' ? 'hbF' : e.side === 'o' ? 'hbL' : 'hbR';
        if (e.by != null) P(e.by)[k]++;
        L(`Held ball${e.by != null ? ` — #${e.by}${e.side === 'd' ? ' ties it up' : e.side === 'o' ? ' tied up' : ''}` : ''} · ${e.to === 'us' ? US : THEM} ball`);
        st.arrow = e.to === 'us' ? 'them' : 'us';
        if (e.to === 'us') needIn(null); else toTheirs();
        break;
      }
      case 'pass': {
        const f = st.handler; if (f == null) break;
        P(f).pass++; L(st.inbounding ? `Inbound pass #${f} → #${e.j}` : `Pass #${f} → #${e.j}`);
        st.lastPass = { from: f, to: e.j }; st.inbounding = null; st.handler = e.j; break;
      }
      case 'shot': if (st.handler == null) break;
        st.pending = { kind: 'shot', id: e.id, j: st.handler, x: e.x, y: e.y, v: e.v, air: false, fouled: false, ast: st.lastPass && st.lastPass.to === st.handler ? st.lastPass.from : null };
        st.phase = 'shot'; L(`#${st.handler} shoots a ${e.v}`); break;
      case 'moveShot': if (ps) { ps.x = e.x; ps.y = e.y; ps.v = e.v; } break;
      case 'value': if (ps) ps.v = e.v; break;
      case 'air': if (ps) ps.air = !ps.air; break;
      case 'oblk': if (ps) { ps.blocked = !ps.blocked; if (ps.blocked) L(`${THEM} block #${ps.j}'s shot`); } break;
      case 'shotFoul': if (ps) { ps.fouled = true; foul('them'); P(ps.j).fd++; L(`#${ps.j} fouled on the shot`); } break;
      case 'make':
        if (ps) {
          st.shots.push({ id: ps.id, per, j: ps.j, x: ps.x, y: ps.y, v: ps.v, made: true, fouled: ps.fouled, ast: ps.ast });
          L(`#${ps.j} scores ${ps.v}${ps.fouled ? ' and the foul' : ''}${ps.ast ? ` (pass from #${ps.ast})` : ''}`);
          if (ps.fouled) { st.pending = { kind: 'ft', j: ps.j, total: 1, n: 1 }; st.phase = 'ft'; } else toTheirs();
        } else if (pf) { st.fts.push({ id: e.id, per, j: pf.j, v: 1, made: true }); L(`#${pf.j} free throw ${pf.n} of ${pf.total} — good`); nextFT(); }
        break;
      case 'miss':
        if (ps) {
          st.shots.push({ id: ps.id, per, j: ps.j, x: ps.x, y: ps.y, v: ps.v, made: false, air: ps.air, fouled: ps.fouled, blocked: ps.blocked });
          if (ps.fouled) { L(`#${ps.j} misses — ${ps.v} free throws`); st.pending = { kind: 'ft', j: ps.j, total: ps.v, n: 1 }; st.phase = 'ft'; break; }
          L(`#${ps.j} misses${ps.blocked ? ' (blocked)' : ps.air ? ' (air ball)' : ''}`); reb(e.reb);
        } else if (pf) { st.fts.push({ id: e.id, per, j: pf.j, v: 1, made: false }); L(`#${pf.j} free throw ${pf.n} of ${pf.total} — missed`); reb(e.reb); }
        break;
      case 'ftMiss': if (pf) { st.fts.push({ id: e.id, per, j: pf.j, v: 1, made: false }); L(`#${pf.j} free throw ${pf.n} of ${pf.total} — missed`); nextFT(); } break;
      case 'ftFoot': if (pf) { st.fts.push({ id: e.id, per, j: pf.j, v: 1, made: false }); L(`#${pf.j} free throw ${pf.n} of ${pf.total} — foot fault`); nextFT(); } break;
      case 'ftRim': if (pf) { st.fts.push({ id: e.id, per, j: pf.j, v: 1, made: false }); L(`#${pf.j} free throw missed the rim — ${THEM} ball`); toTheirs(); } break;
      case 'fouled': {
        const j = st.handler; if (j == null) break;
        foul('them'); P(j).fd++;
        if (e.k === 'oob') { L(`#${j} fouled — our ball out of bounds`); needIn(null); }
        else { L(`#${j} fouled — shooting ${e.n}${e.k === 'bonus' ? ' (bonus)' : ''}`); st.pending = { kind: 'ft', j, total: e.n, n: 1 }; st.phase = 'ft'; st.handler = null; st.lastPass = null; }
        break;
      }
      case 'to': {
        const j = st.handler ?? st.lastHandler;
        if (j != null) P(j).to++;
        if (e.k === 'charge') { foul('us'); if (j != null) P(j).pf++; }
        st.toKinds[e.k] = (st.toKinds[e.k] ?? 0) + 1;
        L(`Turnover — ${TOL[e.k] ?? e.k}${j != null ? ` (#${j})` : ''}`); st.lastHandler = null; toTheirs(); break;
      }
      case 'defl': st.lastHandler = st.handler; st.handler = null; st.phase = 'loose'; st.defl++; L(`Pass deflected by ${THEM} — loose`); break;
      case 'recover': P(e.j).loose++; L(`#${e.j} recovers — still our ball`); st.lastHandler = null; st.lastPass = null; ours(e.j); break;
      case 'inbound': startArrow('us'); L(`#${e.j} inbounds from ${spotName(e.spot)}`); st.lastPass = null; ours(e.j); st.inbounding = e.spot; break;
      case 'opp': {
        st.pending = null; st.opp.push({ id: e.id, per, pts: e.pts }); L(`${THEM} score ${e.pts}`);
        if (e.pts === 1 && st.theirFT > 0) { st.theirFT--; if (!st.theirFT) needIn('end'); } // their and-one made: our ball
        else if (e.pts >= 2) { needIn('end'); st.andOneOpen = true; }
        break;
      }
      case 'def': {
        const s = P(e.j);
        if (e.k === 'reb') s.dreb++;
        else if (e.k === 'steal') { s.stl++; st.oppTO.steal = (st.oppTO.steal ?? 0) + 1; }
        else if (e.k === 'loose') s.loose++;
        else if (e.k === 'charge') { s.chg++; st.oppTO.charge = (st.oppTO.charge ?? 0) + 1; }
        else if (e.k === 'defl') s.defl++;
        else if (e.k === 'block') s.blk++;
        L(`#${e.j} — ${DEF[e.k][0].toLowerCase()}`);
        if (e.k === 'charge') { foul('them'); needIn(null); }
        else if (e.k === 'block') { st.phase = 'dblock'; st.blocker = e.j; st.handler = null; }
        else if (e.k !== 'defl') { st.lastPass = null; ours(e.j); }
        break;
      }
      case 'dbRec': P(e.j).dreb++; L(`#${e.j} comes up with it — defensive rebound`); st.lastPass = null; ours(e.j); break;
      case 'dbTheirs': L(`${THEM} keep it after the block`); toTheirs(); break;
      case 'dbOut': L(e.to === 'us' ? 'Out of bounds off them — our ball' : 'Out of bounds off us — their ball'); if (e.to === 'us') needIn(null); else toTheirs(); break;
      case 'oppTO': st.oppTO[e.k] = (st.oppTO[e.k] ?? 0) + 1; L(`${THEM} turnover — ${OTOL[e.k] ?? e.k}`); needIn(null); break;
      case 'sub': {
        const i = st.active.indexOf(e.out), b = st.bench.indexOf(e.in); if (i < 0 || b < 0) break;
        st.active[i] = e.in; st.bench[b] = e.out; st.bench.sort(jsort);
        if (st.handler === e.out) st.handler = e.in;
        L(`Sub — #${e.in} in for #${e.out}`); break;
      }
      case 'weFoul':
        foul('us'); P(e.j).pf++;
        if (andOne && st.phase === 'needIn') { toTheirs(); st.theirFT = 1; L(`Foul on #${e.j} on their basket — and-one: they shoot 1`); }
        else L(`Foul on #${e.j}`);
        break;
      case 'end': L(`End of ${pname(per, R)}`); st.period++; st.phase = 'pregame'; st.handler = st.inbounding = st.jumper = st.needSpot = null; st.pending = null; st.lastPass = null; break;
      case 'fixValue': { const s = find(e.sid); if (s) { L(`Fixed: #${s.j}'s basket was a ${e.v}, not a ${s.v}`); s.v = e.v; s.fixed = true; } break; }
      case 'fixShooter': { const s = find(e.sid); if (s) { L(`Fixed: basket goes to #${e.j}, not #${s.j}`); s.j = e.j; s.fixed = true; } break; }
      case 'addBasket': (e.v === 1 ? st.fts : st.shots).push({ id: e.id, per: e.per, j: e.j, v: e.v, made: true, added: true }); L(`Added from the scorebook: #${e.j} ${e.v === 1 ? 'free throw' : `${e.v}-pointer`} (${pshort(e.per, R)})`); break;
      case 'void': { const s = find(e.sid); if (s) { s.void = true; L(`Removed #${s.j}'s ${s.v === 1 ? 'free throw' : `${s.v}-pointer`} from the tracker`); } break; }
      case 'oppAdj': st.opp.push({ id: e.id, per: e.per, pts: e.pts, adj: true }); L(`${THEM} ${e.pts > 0 ? '+' : ''}${e.pts} to match the scorebook (${pshort(e.per, R)})`); break;
      case 'keep': st.keeps.add(e.key); break;
    }
    if (st.phase !== 'theirs') st.theirFT = 0;
    const h1 = holder();
    if (h1 !== h0) {
      if (h0 != null) T.longest[h0] = Math.max(T.longest[h0] ?? 0, st.curHold);
      st.curHold = 0;
      if (h1 != null) T.touch[h1] = (T.touch[h1] ?? 0) + 1;
    }
    if (observe && before) observe({ e, before, st });
  }
  return st;
}

export const madeItems = (st: TrackState) => [...st.shots, ...st.fts].filter(s => s.made && !s.void);
export function points(st: TrackState, side: Team, per?: number): number {
  return side === 'us'
    ? madeItems(st).filter(s => per == null || s.per === per).reduce((a, s) => a + s.v, 0)
    : st.opp.filter(o => per == null || o.per === per).reduce((a, o) => a + o.pts, 0);
}

/* ------------------------------------------------------------------ the scorebook's side */

/** One scoring mark from the scorebook: our baskets by jersey; theirs by team (jersey kept for later use). */
export interface BookItem { id: string; per: number; team: Team; j: string | null; pts: number }
export const bookPoints = (book: BookItem[], side: Team, per?: number) => book.filter(b => b.team === side && (per == null || b.per === per)).reduce((a, b) => a + b.pts, 0);

export type Diff =
  | { type: 'value' | 'shooter'; per: number; t: Shot; b: BookItem; key: string }
  | { type: 'trackerOnly'; per: number; t: Shot; key: string }
  | { type: 'bookOnly'; per: number; b: BookItem; key: string }
  | { type: 'opp'; per: number; d: number; key: string };

/**
 * Why the tracker and the scorebook disagree, period by period: the same basket with a different value or shooter,
 * a basket only one of them has, and the opponent's total. Pairs exact matches first. Differences the tracker
 * already kept (scorebook needs fixing) are left out.
 */
export function diffs(st: TrackState, book: BookItem[]): Diff[] {
  const out: Diff[] = [];
  const pers = new Set([...madeItems(st).map(s => s.per), ...book.map(b => b.per), ...st.opp.map(o => o.per)]);
  for (const per of [...pers].sort((a, b) => a - b)) {
    const T = madeItems(st).filter(s => s.per === per).map(s => ({ s, u: false }));
    const Bk = book.filter(b => b.team === 'us' && b.per === per).map(b => ({ b, u: false }));
    const pair = (f: (t: Shot, b: BookItem) => boolean, cb?: (t: Shot, b: BookItem) => void) => {
      for (const t of T) {
        if (t.u) continue;
        const b = Bk.find(x => !x.u && f(t.s, x.b));
        if (b) { t.u = b.u = true; cb?.(t.s, b.b); }
      }
    };
    pair((t, b) => t.j === b.j && t.v === b.pts);
    pair((t, b) => t.j === b.j && t.v > 1 && b.pts > 1, (t, b) => out.push({ type: 'value', per, t, b, key: `v${t.id}-${b.id}` }));
    pair((t, b) => t.v === b.pts, (t, b) => out.push({ type: 'shooter', per, t, b, key: `s${t.id}-${b.id}` }));
    T.filter(t => !t.u).forEach(t => out.push({ type: 'trackerOnly', per, t: t.s, key: `t${t.s.id}` }));
    Bk.filter(b => !b.u).forEach(b => out.push({ type: 'bookOnly', per, b: b.b, key: `b${b.b.id}` }));
    const d = bookPoints(book, 'them', per) - points(st, 'them', per);
    if (d) out.push({ type: 'opp', per, d, key: `o${per}:${d}` });
  }
  return out.filter(x => !st.keeps.has(x.key));
}

/** The correction event for a difference: `fix` changes the tracker; `keep` leaves it (the scorebook needs fixing). */
export function resolution(d: Diff, how: 'fix' | 'keep'): NewEvent {
  if (how === 'keep') return { t: 'keep', key: d.key };
  switch (d.type) {
    case 'value': return { t: 'fixValue', sid: d.t.id, v: d.b.pts };
    case 'shooter': return { t: 'fixShooter', sid: d.t.id, j: d.b.j ?? '' };
    case 'trackerOnly': return { t: 'void', sid: d.t.id };
    case 'bookOnly': return { t: 'addBasket', per: d.per, j: d.b.j ?? '', v: d.b.pts };
    case 'opp': return { t: 'oppAdj', per: d.per, pts: d.d };
  }
}

/* ------------------------------------------------------------------ stats */

export interface BoxRow { j: string; pts: number; fgm: number; fga: number; tpm: number; tpa: number; ftm: number; fta: number; or: number; dr: number; ast: number; stl: number; dfl: number; blk: number; chg: number; to: number; hbF: number; hbL: number; ps: number; pf: number }
/** Box score per player. FG leaves out misses that drew a shooting foul; AST = the pass right before a made basket. */
export function boxScore(st: TrackState, roster: string[]): BoxRow[] {
  return roster.map(j => {
    const sh = st.shots.filter(s => s.j === j && !s.void && !(s.fouled && !s.made)), f = st.fts.filter(s => s.j === j && !s.void), m = st.m[j] ?? blank();
    return {
      j, pts: madeItems(st).filter(s => s.j === j).reduce((a, s) => a + s.v, 0),
      fgm: sh.filter(s => s.made).length, fga: sh.length, tpm: sh.filter(s => s.made && s.v === 3).length, tpa: sh.filter(s => s.v === 3).length,
      ftm: f.filter(s => s.made).length, fta: f.length, or: m.oreb, dr: m.dreb, ast: st.shots.filter(s => s.made && !s.void && s.ast === j).length,
      stl: m.stl, dfl: m.defl, blk: m.blk, chg: m.chg, to: m.to, hbF: m.hbF, hbL: m.hbL, ps: m.pass, pf: m.pf,
    };
  });
}
export function boxTotals(rows: BoxRow[]): BoxRow {
  const t = { j: '' } as BoxRow;
  for (const r of rows) for (const k of Object.keys(r) as (keyof BoxRow)[]) if (k !== 'j') (t[k] as number) = ((t[k] as number) ?? 0) + (r[k] as number);
  return t;
}

/* ------------------------------------------------------------------ saved game */

/** A tracked game, saved on this device. `host` is the scorebook's last message, kept so the check works offline. */
export interface TrackGame {
  id: string; created: number; date: string; us: string; them: string; roster: string[];
  events: TEvent[]; seq: number;
  rot: number; shots: 'period' | 'game' | 'off'; court: 'gym' | 'lines';
  link?: string; liveId?: string; practice?: boolean;
  host?: import('./link.ts').HostState;
  /** The scorebook game's rule profile, from its messages (none = COMSAC). */
  rules?: RulesKey;
  /** The scorebook's clock minus this device's clock (ms), measured on every message. */
  offset?: number;
}
export const replayOf = (g: TrackGame): Replay => ({ events: g.events, roster: g.roster, us: g.us, them: g.them, rules: rulesFor(g.rules) });

/** Adds an event with the next id and the time. Returns a new game. */
export function addEvent(g: TrackGame, e: NewEvent, now: number): TrackGame {
  return { ...g, events: [...g.events, { ...e, id: g.seq, at: now } as TEvent], seq: g.seq + 1 };
}

/** What the tracker sends the scorebook: its whole record (numbers only), kept with the game and saved in the sheet. */
export interface TrackRecord { v: 1; id: string; date: string; us: string; them: string; roster: string[]; events: TEvent[] }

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
