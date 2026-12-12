import { parseTrackRecord, replay, type TrackRecord } from '../tracker/track.ts';
import type { Kept, PeriodLine, PlayerLine, TeamTotals } from '../stats/types.ts';
import { BONUS_FOUL, TEAM_FOUL_BOXES } from '../stats/types.ts';
import type { Draft } from '../scan/draft.ts';
import {
  fullClock as profileClock, isOvertime, maxPeriods, minutesOf, periodLabel, periodSlot, regulation, rulesOf, timeoutBoxCount,
  DEFAULT_RULES, isRulesKey, type RuleProfile, type RulesKey,
} from '../rules/profiles.ts';

/**
 * A game kept live on the scorekeeper's laptop: a list of taps ("marks"), from
 * which every total is worked out. Pure functions only; the screen saves the
 * whole game to the laptop after every change.
 *
 * Player names typed before the game stay on the laptop. Exporting a game for
 * the website keeps jersey numbers only, and only team totals for the opponent.
 */

export type Side = 'us' | 'them';
/**
 * A period, counted from 0: regulation periods first, then the overtime columns
 * (COMSAC: 0-4 are periods 1-5, 5 is overtime). The game's rule profile says how many
 * of each (`src/rules/profiles.ts`).
 */
export type Period = number;
export const MAX_PERSONAL = 5;
export const MAX_TECHS = 2;
export const COACH_TECHS = 3;

/** The game's rule profile: its `rules` key, or COMSAC for a game without one. */
export const rulesOfGame = (g: Pick<LiveGame, 'rules'>): RuleProfile => rulesOf(g);
/** Short label of a period ("1st", "OT") under the game's rules; "OT" while only one overtime of several is shown. */
export const periodName = (g: LiveGame, p: Period) =>
  (rulesOf(g).overtime.slots > 1 && isOvertime(rulesOf(g), p) && overtimesShown(g) === 1 ? 'OT' : periodLabel(rulesOf(g), p));
/** True for an overtime period under the game's rules. */
export const inOvertime = (g: Pick<LiveGame, 'rules'>, p: Period = (g as LiveGame).period) => isOvertime(rulesOf(g), p);
/** Regulation periods under the game's rules (COMSAC: 5). */
export const regulationOf = (g: Pick<LiveGame, 'rules'>) => regulation(rulesOf(g));

export interface RosterEntry {
  jersey: string;
  /** Local only; never exported. */
  name: string;
  /** Not here today (absent or injured before the game): off the game-day roster. */
  absent?: boolean;
}

/** `at`: when it was clicked (this laptop's clock), for the action tracker; kept on the laptop, left out when submitting. */
interface Base { id: number; side: Side; period: Period; at?: number }
export type Mark =
  | (Base & { kind: 'fg'; jersey: string; value: 2 | 3 })
  /**
   * `trip`: free throws awarded together (NFHS: two or three drawn as linked circles) share the id of the trip's
   * first circle. No `trip` = a single free throw (and every free throw in games kept before trips).
   */
  | (Base & { kind: 'ft'; jersey: string; made: boolean; trip?: number })
  | (Base & { kind: 'foul'; jersey: string })
  | (Base & { kind: 'tech'; jersey: string })
  | (Base & { kind: 'played'; jersey: string })
  /** `len`: 60 or 30 seconds, under rules that split time-outs (high school); absent otherwise. */
  | (Base & { kind: 'timeout'; clock?: string; len?: 60 | 30 })
  | (Base & { kind: 'coachTech' })
  /** Injured during the game: off the roster from the next period on (COMSAC: injuries relax the limits). */
  | (Base & { kind: 'injury'; jersey: string })
  | (Base & { kind: 'pob'; clock: string; ap?: PossessionKind });

/**
 * Possession entries, all recorded in the POB strip:
 * - tip:   who won the opening jump (and the jump starting each overtime);
 * - start: the team that in-bounded to start periods 2-5;
 * - jump:  the team that in-bounded after a held ball (jump ball).
 */
export type PossessionKind = 'tip' | 'start' | 'jump';

export interface LiveGame {
  id: string;
  /** The rule profile this game is kept under (`src/rules/profiles.ts`); none = COMSAC. */
  rules?: RulesKey;
  /** Overtime columns opened with "+" (rules with several overtimes; at least 1 shown). */
  overtimes?: number;
  createdAt: string;
  date: string;
  site: 'home' | 'away';
  usName: string;
  themName: string;
  rosters: Record<Side, RosterEntry[]>;
  period: Period;
  marks: Mark[];
  nextId: number;
  submittedAt?: string;
  /** Database id of the saved game, for its shareable page. */
  submittedGameId?: string;
  /** A jump ball has been called and the in-bound has not been recorded yet. */
  jumpPending?: boolean;
  /** Names for the sheet's header. Never sent to the website. */
  coaches?: Record<Side, string>;
  scorer?: string;
  timer?: string;
  /** Each team's mascot and uniform color, typed in setup (the school is usName / themName). */
  teamWords?: Partial<Record<'color' | 'mascot', Record<Side, string>>>;
  /** The scorekeeper's locked-in choice for the POB strip's team letters, and the letters. */
  teamIdBy?: TeamIdBy;
  letters?: Record<Side, string>;
  /** The saved team we keep the book for (see OurTeam), if this game uses one. */
  ourTeam?: { id: string; name: string; season?: string; program?: Program; level?: Level };
  /** A new school year started since the last team was used: setup asks whether this is a new team. */
  needsTeam?: boolean;
  /** 8-10 player teams: extenuating circumstances explained to the opposing coach before the game. */
  extenuating?: Partial<Record<Side, boolean>>;
  /** Alerts the scorekeeper has dealt with ("Officials told" / "Done"). */
  acked?: string[];
  /** The warnings demo: shows the trigger buttons. */
  demo?: boolean;
  /** Our team's home and away uniform colors; the game's color follows Home/Away. */
  ourColors?: { home: string; away: string };
  /** A past game entered from a paper sheet (see PastSheet); absent for live games. */
  past?: PastSheet;
  /** The code the action tracker types to link to this game (/track), while linking is on. */
  linkCode?: string;
  /** The action tracker's record for this game, as last sent by the tracker (numbers only; laptop only for now). */
  track?: TrackRecord;
}

/**
 * A past game, recreated from a paper scoresheet after the fact. Player marks are
 * still marks (baskets and free throws by period, periods played), entered in any
 * order. What a paper sheet keeps apart from the player rows is kept here as
 * written: the running score (the numbers slashed) and team fouls by period
 * (player fouls on paper have no period). The opponent is team totals only.
 */
export interface PastSheet {
  /** Our running score: each slashed number. */
  running: number[];
  /** Our team fouls in each period column (COMSAC: periods 1-5 and overtime), as kept on paper. */
  teamFouls: number[];
  opp: { score: number; totals: TeamTotals | null };
  /**
   * What the paper sheet kept. 'full' (the default): marks by period as above.
   * 'totals': each player's totals only, with nothing by period (no periods
   * played, team fouls or running score); `kept` says which totals beyond points
   * the sheet has, and `totals` holds them by jersey. Marks typed in full mode are
   * kept on the laptop but not used. (Older laptops may hold mode 'points' with a
   * `points` map: `upgradePast` turns that into totals with nothing kept.)
   */
  mode?: 'full' | 'totals';
  /** Totals sheets: which stats beyond total points the paper kept. */
  kept?: Kept;
  /** Totals sheets: each roster player's totals, by jersey. A player with no entry played and has zeros. */
  totals?: Record<string, PastTotals>;
}

/** One player's totals on a totals sheet. Stats the sheet didn't keep are ignored. */
export interface PastTotals {
  /** Didn't play (everyone on the roster is assumed to have played). */
  out?: boolean;
  fg2?: number; fg3?: number; fta?: number; ftm?: number;
  fouls?: number; techs?: number;
  /** Total points, used when the sheet didn't keep 2s, 3s and free throws. */
  points?: number;
}

export const NO_KEPT: Kept = { shooting: false, fouls: false };

/**
 * Bring a past game saved by an older version up to date: a points-only sheet
 * (mode 'points', `points` by jersey; no entry = didn't play) becomes a totals
 * sheet that kept nothing beyond points. Anything else is returned unchanged.
 */
export function upgradePast(g: LiveGame): LiveGame {
  const old = g.past as (Omit<PastSheet, 'mode'> & { mode?: string; points?: Record<string, number> }) | undefined;
  if (!old || old.mode !== 'points') return g;
  const { points = {}, mode: _mode, ...rest } = old;
  const totals: Record<string, PastTotals> = {};
  for (const r of g.rosters.us) totals[r.jersey] = points[r.jersey] === undefined ? { out: true } : { points: points[r.jersey] };
  return { ...g, past: { ...rest, mode: 'totals', kept: NO_KEPT, totals } };
}

export const blankPast = (rules: RuleProfile = rulesOf(null)): PastSheet =>
  ({ running: [], teamFouls: Array(maxPeriods(rules)).fill(0), opp: { score: 0, totals: null } });

/**
 * A team we keep the book for, saved on this laptop with its roster (names never
 * leave the laptop). Picking it in setup fills in our side; the uniform color
 * follows Home/Away. A new season is a new team, e.g. "Norup Hawks Boys BBall 26-27".
 */
export type Program = 'Boys' | 'Girls';
/**
 * Team level: middle-school grade 7 or 8 (COMSAC) or high-school varsity (MHSAA, Ben 2026-12-11: "varsity first";
 * freshman/JV later, their quarter lengths unknown). The level picks the game's rule profile.
 */
export type Level = '7' | '8' | 'V';
export const LEVELS: { value: Level; label: string }[] = [{ value: '7', label: '7th Grade' }, { value: '8', label: '8th Grade' }, { value: 'V', label: 'Varsity' }];
export const levelLabel = (l?: Level) => LEVELS.find(x => x.value === l)?.label ?? '';
/** The rules a level plays under: varsity = MHSAA; grades 7 and 8 (and none) = COMSAC, which is a game without a key. */
export const levelRules = (l?: Level): RulesKey | undefined => (l === 'V' ? 'mhsaa-26-27' : undefined);
/** Set a game's rules (before any click is recorded; afterwards the game keeps the rules it was scored under). */
export function setRules(g: LiveGame, rules: RulesKey | undefined): LiveGame {
  if (g.marks.length) return g;
  const { rules: _old, overtimes: _ot, ...rest } = g;
  const next: LiveGame = rules && rules !== DEFAULT_RULES ? { ...rest, rules, period: 0 } : { ...rest, period: 0 };
  // A past game's team-foul boxes follow the new rules' columns.
  return next.past ? { ...next, past: { ...next.past, teamFouls: Array.from({ length: maxPeriods(rulesOf(next)) }, (_, i) => next.past!.teamFouls[i] ?? 0) } } : next;
}

export interface OurTeam {
  id: string;
  /** Built from the details, e.g. "Norup Hawks Boys BBall 26-27". */
  name: string;
  season?: string;
  program?: Program;
  level?: Level;
  school: string;
  mascot: string;
  colors: { home: string; away: string };
  roster: RosterEntry[];
  /** The website team and season this team's games were last saved to, preselected at submit. */
  link?: { teamId: string; seasonId: string };
  usedAt: string;
}

// ------------------------------------------------------------------ our team

const yy = (y: number) => String(y % 100).padStart(2, '0');

/** The school year a date falls in, by its starting year: August-December is that year, January-July the year before. */
export function schoolYearOf(dateISO: string): number {
  const [y, m] = dateISO.slice(0, 10).split('-').map(Number);
  return m >= 8 ? y : y - 1;
}

/**
 * The two season labels offered for a game on this date: Aug-Dec 2026 -> "26" or "26-27";
 * Jan-Jul 2027 -> "26-27" or "27".
 */
export function seasonChoices(dateISO: string): [string, string] {
  const [y, m] = dateISO.slice(0, 10).split('-').map(Number);
  return m >= 8 ? [yy(y), `${yy(y)}-${yy(y + 1)}`] : [`${yy(y - 1)}-${yy(y)}`, yy(y)];
}

/** A saved team counts as current only if it was last used in the same school year as this game. */
export const isCurrentTeam = (t: Pick<OurTeam, 'usedAt'>, gameDate: string) =>
  !!t.usedAt && schoolYearOf(t.usedAt) === schoolYearOf(gameDate);

/** e.g. "Norup Hawks 8th Grade Boys BBall 26-27". */
export const ourTeamName = (p: { school: string; mascot: string; level?: Level; program?: Program; season?: string }) =>
  [p.school.trim(), p.mascot.trim(), levelLabel(p.level), p.program ? `${p.program} BBall` : 'BBall', p.season ?? ''].filter(Boolean).join(' ');

/** Our side is ready to score: a practice game, or a team with every detail filled in. */
export function ourTeamReady(g: LiveGame): boolean {
  if (g.needsTeam) return false;
  if (!g.ourTeam) return true;
  return !!(g.usName.trim() && g.teamWords?.mascot?.us?.trim() && g.ourColors?.home.trim() && g.ourColors?.away.trim() && g.ourTeam.season && g.ourTeam.program && g.ourTeam.level);
}

const withOurColor = (g: LiveGame, color: string): LiveGame =>
  ({ ...g, teamWords: { ...g.teamWords, color: { us: color, them: g.teamWords?.color?.them ?? '' } } });

/** Fill in our side from a saved team. The POB letter choice is not carried over. */
export function applyOurTeam(g: LiveGame, t: OurTeam): LiveGame {
  let next: LiveGame = {
    ...setRules(g, levelRules(t.level)), needsTeam: undefined, ourTeam: { id: t.id, name: t.name, season: t.season, program: t.program, level: t.level }, usName: t.school, ourColors: { ...t.colors },
    teamWords: { ...g.teamWords, mascot: { us: t.mascot, them: g.teamWords?.mascot?.them ?? '' } },
  };
  next = withOurColor(next, t.colors[g.site]);
  return setRoster(next, 'us', t.roster.map(r => ({ jersey: r.jersey, name: r.name })));
}

/** Start our side fresh for a team that isn't saved yet. */
export function startNewOurTeam(g: LiveGame, id: string): LiveGame {
  const next: LiveGame = {
    ...g, needsTeam: undefined, ourTeam: { id, name: '' }, usName: '', ourColors: { home: '', away: '' },
    teamWords: { ...g.teamWords, mascot: { us: '', them: g.teamWords?.mascot?.them ?? '' } },
  };
  return setRoster(withOurColor(next, ''), 'us', []);
}

/** Home or Away; our uniform color switches to the matching one. */
export function setSite(g: LiveGame, site: LiveGame['site']): LiveGame {
  const next = { ...g, site };
  return g.ourColors ? withOurColor(next, g.ourColors[site]) : next;
}

/** Edit our home or away color; if it's the one worn today, the game's color changes too. */
export function setOurColor(g: LiveGame, which: 'home' | 'away', value: string): LiveGame {
  const ourColors = { home: g.ourColors?.home ?? '', away: g.ourColors?.away ?? '', [which]: value };
  const next = { ...g, ourColors };
  return which === g.site ? withOurColor(next, value) : next;
}

/** The saved team as this game now describes it (kept on the laptop when scoring starts). */
export function ourTeamFromGame(g: LiveGame, prev: OurTeam | null, now: Date): OurTeam | null {
  if (!g.ourTeam) return null;
  const school = g.usName.trim(), mascot = (g.teamWords?.mascot?.us ?? '').trim();
  const { season, program, level } = g.ourTeam;
  return {
    id: g.ourTeam.id,
    name: school && season ? ourTeamName({ school, mascot, level, program, season }) : g.ourTeam.name.trim() || school || 'Our team',
    ...(season ? { season } : {}),
    ...(program ? { program } : {}),
    ...(level ? { level } : {}),
    school,
    mascot,
    colors: { home: (g.ourColors?.home ?? '').trim(), away: (g.ourColors?.away ?? '').trim() },
    roster: g.rosters.us.map(r => ({ jersey: r.jersey, name: r.name })),
    ...(prev?.link ? { link: prev.link } : {}),
    usedAt: now.toISOString(),
  };
}

// ------------------------------------------------------------------ team letters

/** How the POB strip identifies the teams; homeVisitor is the fallback when no initial tells them apart. */
export type TeamIdBy = 'school' | 'mascot' | 'color' | 'homeVisitor';
export type TeamWordKind = Exclude<TeamIdBy, 'homeVisitor'>;
/** Setup tabs, in order: school first (the default), then mascot, then uniform color. */
export const TEAM_ID_TABS: { by: TeamWordKind; label: string; noun: string; plural: string }[] = [
  { by: 'school', label: 'School', noun: 'school', plural: 'schools' },
  { by: 'mascot', label: 'Mascot', noun: 'mascot', plural: 'mascots' },
  { by: 'color', label: 'Uniform color', noun: 'uniform color', plural: 'uniform colors' },
];

/** The two words a tab uses: the school names, or the typed mascots or uniform colors. */
export function teamIdWords(g: LiveGame, by: TeamWordKind): Record<Side, string> {
  if (by === 'school') return { us: g.usName, them: g.themName };
  return { us: g.teamWords?.[by]?.us ?? '', them: g.teamWords?.[by]?.them ?? '' };
}

export const firstLetter = (w: string) => w.toUpperCase().match(/[A-Z0-9]/)?.[0] ?? '';
export const homeVisitorLetters = (site: LiveGame['site']): Record<Side, string> =>
  site === 'home' ? { us: 'H', them: 'V' } : { us: 'V', them: 'H' };

export type LetterProblem = 'missing' | 'same';

/** The letters one choice gives, or why it can't be used (a team's word is blank, or both start alike). */
export function optionLetters(g: LiveGame, by: TeamIdBy): { letters: Record<Side, string>; problem?: LetterProblem } {
  if (by === 'homeVisitor') return { letters: homeVisitorLetters(g.site) };
  const w = teamIdWords(g, by);
  const letters = { us: firstLetter(w.us), them: firstLetter(w.them) };
  if (!letters.us || !letters.them) return { letters, problem: 'missing' };
  return letters.us === letters.them ? { letters, problem: 'same' } : { letters };
}

/** Home and Visitor is offered only when school, mascot and uniform color all start alike for both teams. */
export const allInitialsMatch = (g: LiveGame) => TEAM_ID_TABS.every(t => optionLetters(g, t.by).problem === 'same');

/** Lock in a choice; refused (game unchanged) when that choice can't tell the teams apart. */
export function lockTeamLetters(g: LiveGame, by: TeamIdBy): LiveGame {
  if (by === 'homeVisitor' && !allInitialsMatch(g)) return g;
  const o = optionLetters(g, by);
  return o.problem ? g : { ...g, teamIdBy: by, letters: o.letters };
}
export const unlockTeamLetters = (g: LiveGame): LiveGame => ({ ...g, teamIdBy: undefined, letters: undefined });

/** Locked in, and still what the chosen option gives (a school, mascot or color edited afterwards needs a new lock). */
export function teamLettersLocked(g: LiveGame): boolean {
  if (!g.teamIdBy || !g.letters) return false;
  const o = optionLetters(g, g.teamIdBy);
  return !o.problem && o.letters.us === g.letters.us && o.letters.them === g.letters.them
    && (g.teamIdBy !== 'homeVisitor' || allInitialsMatch(g));
}

/** The letters shown in each POB box, on the laptop and on the PDF. */
export function teamLetters(g: LiveGame): Record<Side, string> {
  if (g.letters) return g.letters;
  const school = optionLetters(g, 'school');
  return school.problem ? homeVisitorLetters(g.site) : school.letters;
}

/** Minutes in a period under the game's rules (COMSAC: periods 1-3 run 4:00, periods 4-5 6:00, overtime 3:00). */
export const periodMinutes = (g: Pick<LiveGame, 'rules'>, p: Period) => minutesOf(rulesOf(g), p);
/** The clock at the start of a period, e.g. "4:00". */
export const fullClock = (g: Pick<LiveGame, 'rules'>, p: Period) => profileClock(rulesOf(g), p);

export function newGame(id: string, now: Date): LiveGame {
  return {
    id, createdAt: now.toISOString(), date: now.toLocaleDateString('en-CA'), site: 'home',
    usName: '', themName: '', rosters: { us: [], them: [] }, period: 0, marks: [], nextId: 1,
  };
}

// ------------------------------------------------------------------ changes

type NewMark = Mark extends infer M ? M extends Mark ? Omit<M, 'id' | 'period'> : never : never;

const push = (g: LiveGame, m: NewMark): LiveGame =>
  ({ ...g, marks: [...g.marks, { ...m, id: g.nextId, period: g.period } as Mark], nextId: g.nextId + 1 });

/** Like push, in a chosen period (past games are entered in any order). */
const pushAt = (g: LiveGame, period: Period, m: NewMark): LiveGame =>
  ({ ...g, marks: [...g.marks, { ...m, id: g.nextId, period } as Mark], nextId: g.nextId + 1 });

const without = (g: LiveGame, id: number): LiveGame => ({ ...g, marks: g.marks.filter(m => m.id !== id) });

/** Anything a player does in a period also marks them as having played in it. */
const ensurePlayed = (g: LiveGame, side: Side, jersey: string): LiveGame =>
  g.marks.some(m => m.kind === 'played' && m.side === side && m.jersey === jersey && m.period === g.period)
    ? g
    : push(g, { kind: 'played', side, jersey });

export const setPeriod = (g: LiveGame, period: Period): LiveGame => ({ ...g, period });

/** Tap above the line: a new 2. */
export const addFieldGoal = (g: LiveGame, side: Side, jersey: string): LiveGame =>
  push(ensurePlayed(g, side, jersey), { kind: 'fg', side, jersey, value: 2 });

/** Tap a field goal: 2 → 3 → gone. */
export function cycleFieldGoal(g: LiveGame, id: number): LiveGame {
  const m = g.marks.find(x => x.id === id);
  if (!m || m.kind !== 'fg') return g;
  if (m.value === 2) return { ...g, marks: g.marks.map(x => (x.id === id ? { ...m, value: 3 } : x)) };
  return without(g, id);
}

/** Tap below the line: a new free-throw attempt (open circle). */
export const addFreeThrow = (g: LiveGame, side: Side, jersey: string): LiveGame =>
  push(ensurePlayed(g, side, jersey), { kind: 'ft', side, jersey, made: false });

/** Tap a free throw: O (missed) → ⊗ (made) → gone. */
export function cycleFreeThrow(g: LiveGame, id: number): LiveGame {
  const m = g.marks.find(x => x.id === id);
  if (!m || m.kind !== 'ft') return g;
  if (!m.made) return { ...g, marks: g.marks.map(x => (x.id === id ? { ...m, made: true } : x)) };
  return without(g, id);
}

// ------------------------------------------------------------------ free-throw trips (Ben, 2026-12-12)
//
// One click in the free-throw area awards a whole trip, drawn as linked circles like the NFHS symbol. How many:
// - linked to the action tracker (our team): the tracker's own trip (fouled on a made shot = 1, on a missed 2 or 3 =
//   2 or 3, bonus = its count), matched in order with this player's trips here;
// - otherwise 1 when this player scored the last basket of the game within `andOneMs` (an and-one), else 2
//   (NFHS has no one-and-one since 2023-24, so 2 is every other trip: missed 2, bonus, technical, intentional);
// - clicking the same free-throw area again within `extendMs` of the trip's newest circle adds a circle (up to 3):
//   2 → 3 for a missed three, or 1 → 2 when the and-one guess was wrong.

export type FtMark = Extract<Mark, { kind: 'ft' }>;
export interface TripTiming { andOneMs: number; extendMs: number }
export const TRIP_TIMING: TripTiming = { andOneMs: 30_000, extendMs: 2_000 };
export const MAX_TRIP = 3;
export interface TripGuess { shots: 1 | 2 | 3; why: 'and-one' | 'usual' | 'tracker'; ago?: number }

const tripKey = (m: FtMark) => m.trip ?? m.id;

/** Free throws grouped into trips, in the order given; a free throw without a trip is a trip of its own. */
export function ftTrips(marks: readonly Mark[]): FtMark[][] {
  const out = new Map<number, FtMark[]>();
  for (const m of marks) if (m.kind === 'ft') { const k = tripKey(m); out.set(k, [...(out.get(k) ?? []), m]); }
  return [...out.values()];
}

/** The tracker's free-throw trips for one of our players, in order: how many shots each. */
export function trackerTrips(track: TrackRecord, jersey: string): number[] {
  const out: number[] = [];
  const starts = new Set(['make', 'miss', 'fouled']);
  replay({ events: track.events, roster: track.roster, us: track.us, them: track.them }, [], s => {
    const p = s.st.pending;
    if (starts.has(s.e.t) && s.before.phase !== 'ft' && p?.kind === 'ft' && p.n === 1 && p.j === jersey) out.push(p.total);
  });
  return out;
}

/** How many shots a new trip for this player should have, and why. Pure: `now` is the click time. */
export function tripGuess(g: LiveGame, side: Side, jersey: string, now: number, t: TripTiming = TRIP_TIMING): TripGuess {
  if (side === 'us' && g.track) {
    const theirs = trackerTrips(g.track, jersey);
    const mine = ftTrips(g.marks.filter(m => m.side === side && m.kind === 'ft' && m.jersey === jersey)).length;
    const n = theirs[mine];
    if (n) return { shots: Math.max(1, Math.min(MAX_TRIP, n)) as 1 | 2 | 3, why: 'tracker' };
  }
  let last: Mark | undefined;
  for (const m of g.marks) if ((m.kind === 'fg' || m.kind === 'ft') && (!last || m.id > last.id)) last = m;
  if (last?.kind === 'fg' && last.side === side && last.jersey === jersey && last.period === g.period && last.at != null) {
    const ago = now - last.at;
    if (ago >= 0 && ago <= t.andOneMs) return { shots: 1, why: 'and-one', ago };
  }
  return { shots: 2, why: 'usual' };
}

/** A new trip of `shots` linked circles (all still open: each is an attempt until marked made). */
export function addFreeThrowTrip(g: LiveGame, side: Side, jersey: string, shots: number): LiveGame {
  let out = ensurePlayed(g, side, jersey);
  const trip = out.nextId;
  for (let i = 0; i < Math.max(1, Math.min(MAX_TRIP, shots)); i++) out = push(out, { kind: 'ft', side, jersey, made: false, trip });
  return out;
}

/**
 * The trip that a click now in this player's free-throw area should add to: their newest trip in this period, if
 * nothing has been scored since, it has room, and its newest circle is less than `extendMs` old. Else null.
 */
export function extendableTrip(g: LiveGame, side: Side, jersey: string, now: number, t: TripTiming = TRIP_TIMING): number | null {
  let newest = -1;
  for (const m of g.marks) if (m.kind === 'fg' || m.kind === 'ft') newest = Math.max(newest, m.id);
  const trips = ftTrips(g.marks.filter(m => m.kind === 'ft' && m.side === side && m.jersey === jersey && m.period === g.period));
  const trip = trips[trips.length - 1];
  if (!trip || trip.length >= MAX_TRIP || trip.some(m => m.made)) return null;
  if (Math.max(...trip.map(m => m.id)) !== newest) return null;
  const at = Math.max(...trip.map(m => m.at ?? -Infinity));
  return now - at >= 0 && now - at <= t.extendMs ? tripKey(trip[0]) : null;
}

/** One more linked circle on a trip (up to three). */
export function extendTrip(g: LiveGame, trip: number): LiveGame {
  const ms = g.marks.filter((m): m is FtMark => m.kind === 'ft' && tripKey(m) === trip);
  if (!ms.length || ms.length >= MAX_TRIP) return g;
  const first = ms[0];
  return pushAt(g, first.period, { kind: 'ft', side: first.side, jersey: first.jersey, made: false, trip: first.trip ?? first.id });
}

/** A click in a player's free-throw area: add to a trip just started, or start a new one (how many: `tripGuess`). */
export function clickFreeThrowArea(g: LiveGame, side: Side, jersey: string, now: number, t: TripTiming = TRIP_TIMING): { g: LiveGame; guess?: TripGuess; extended?: number } {
  const ext = extendableTrip(g, side, jersey, now, t);
  if (ext != null) {
    const out = extendTrip(g, ext);
    return { g: out, extended: out.marks.filter(m => m.kind === 'ft' && tripKey(m) === ext).length };
  }
  const guess = tripGuess(g, side, jersey, now, t);
  return { g: addFreeThrowTrip(g, side, jersey, guess.shots), guess };
}

export function addFoul(g: LiveGame, side: Side, jersey: string): LiveGame {
  if (count(g, side, jersey, 'foul') >= MAX_PERSONAL) return g;
  return push(ensurePlayed(g, side, jersey), { kind: 'foul', side, jersey });
}

export function addTech(g: LiveGame, side: Side, jersey: string): LiveGame {
  if (count(g, side, jersey, 'tech') >= MAX_TECHS) return g;
  // A technical can happen on the bench, so it doesn't mark the player as having played.
  return push(g, { kind: 'tech', side, jersey });
}

/** Mark or clear an injury: the player leaves the roster from the next period on. */
export function toggleInjured(g: LiveGame, side: Side, jersey: string): LiveGame {
  const m = g.marks.find(x => x.kind === 'injury' && x.side === side && x.jersey === jersey);
  return m ? without(g, m.id) : push(g, { kind: 'injury', side, jersey });
}

export const ackAlert = (g: LiveGame, key: string): LiveGame =>
  (g.acked?.includes(key) ? g : { ...g, acked: [...(g.acked ?? []), key] });

/** Players on the game-day roster (here today). */
export const present = (g: LiveGame, side: Side) => g.rosters[side].filter(r => !r.absent);

/** Tap PLAYED: mark or unmark the player as having played in the current period. */
export function togglePlayed(g: LiveGame, side: Side, jersey: string): LiveGame {
  const m = g.marks.find(x => x.kind === 'played' && x.side === side && x.jersey === jersey && x.period === g.period);
  return m ? without(g, m.id) : push(g, { kind: 'played', side, jersey });
}

export type TimeoutMark = Extract<Mark, { kind: 'timeout' }>;

/**
 * Time-outs placed as on the sheet: regulation time-outs fill the regulation boxes
 * (COMSAC: 1-4); each overtime adds its own shaded box(es), for overtime only (COMSAC:
 * the 5th). In overtime the team's own overtime boxes are used first (that overtime's,
 * then any earlier overtime's left empty), then any regulation box left empty.
 */
export function timeoutBoxes(g: LiveGame, side: Side): (TimeoutMark | null)[] {
  const r = rulesOf(g), reg = regulation(r), n = r.timeouts.regulation, per = r.timeouts.perOvertime;
  const ts = g.marks.filter((m): m is TimeoutMark => m.kind === 'timeout' && m.side === side);
  const boxes: (TimeoutMark | null)[] = Array(timeoutBoxCount(r)).fill(null);
  ts.filter(m => m.period < reg).slice(0, n).forEach((m, i) => { boxes[i] = m; });
  for (const m of ts.filter(m => m.period >= reg)) {
    const slot = periodSlot(r, m.period) - reg;
    const own = Array.from({ length: per }, (_, k) => n + slot * per + k);
    const earlier = Array.from({ length: slot * per }, (_, k) => n + k);
    const i = [...own, ...earlier].find(k => !boxes[k]) ?? boxes.findIndex((b, k) => !b && k < n);
    if (i !== undefined && i >= 0) boxes[i] = m;
  }
  return boxes;
}

/** Whether the team can take a time-out now (COMSAC: four in regulation; overtime adds the 5th box). */
export function canTakeTimeout(g: LiveGame, side: Side): boolean {
  const r = rulesOf(g), reg = regulation(r), b = timeoutBoxes(g, side);
  const usable = isOvertime(r, g.period) ? r.timeouts.regulation + (periodSlot(r, g.period) - reg + 1) * r.timeouts.perOvertime : r.timeouts.regulation;
  return b.slice(0, usable).some(x => !x);
}

/** Record a time-out with the time left on the clock when it was called (e.g. "2:41"); `len` under split rules. */
export function addTimeout(g: LiveGame, side: Side, clock?: string, len?: 60 | 30): LiveGame {
  const split = !!rulesOf(g).timeouts.lengths;
  if (split ? !len || !canTakeTimeoutLen(g, side, len) : !canTakeTimeout(g, side)) return g;
  const ok = clock !== undefined && validClock(g.period, clock, rulesOf(g));
  const base = ok ? { kind: 'timeout' as const, side, clock } : { kind: 'timeout' as const, side };
  return push(g, split ? { ...base, len } : base);
}

/** One time-out box under split rules: its length, whether it is an overtime box (and for which overtime), and the time-out in it. */
export interface LenBox { len: 60 | 30; ot: number | null; mark: TimeoutMark | null }

/** Overtime columns to show: those opened with "+", the current one, and any with marks (at least 1). */
export function overtimesShown(g: LiveGame): number {
  const r = rulesOf(g), reg = regulation(r);
  const used = Math.max(0, g.period - reg + 1, ...g.marks.map(m => m.period - reg + 1));
  return Math.min(r.overtime.slots, Math.max(1, g.overtimes ?? 1, used));
}

/** Open the next overtime column and move to it ("+"). */
export function addOvertime(g: LiveGame): LiveGame {
  const r = rulesOf(g), n = overtimesShown(g);
  if (n >= r.overtime.slots) return g;
  return { ...g, overtimes: n + 1, period: regulation(r) + n };
}

/**
 * Split time-outs as boxes (high school): the 60-second boxes, the 30-second boxes, then one 60-second box for each
 * overtime shown. A time-out fills a box of its own length; in overtime its own overtime box first, then an earlier
 * overtime's, then an unused regulation box of that length (unused time-outs carry over).
 */
export function lenTimeoutBoxes(g: LiveGame, side: Side): LenBox[] {
  const r = rulesOf(g), L = r.timeouts.lengths, reg = regulation(r);
  if (!L) return [];
  const boxes: LenBox[] = [
    ...Array.from({ length: L.long }, (): LenBox => ({ len: 60, ot: null, mark: null })),
    ...Array.from({ length: L.short }, (): LenBox => ({ len: 30, ot: null, mark: null })),
    ...Array.from({ length: overtimesShown(g) * r.timeouts.perOvertime }, (_, k): LenBox => ({ len: 60, ot: Math.floor(k / r.timeouts.perOvertime), mark: null })),
  ];
  const ts = g.marks.filter((m): m is TimeoutMark => m.kind === 'timeout' && m.side === side);
  for (const m of ts) {
    const len = m.len ?? 60, otNow = m.period >= reg ? m.period - reg : null;
    const order = [
      ...boxes.filter(b => otNow !== null && b.ot === otNow && b.len === len),
      ...boxes.filter(b => otNow !== null && b.ot !== null && b.ot < otNow && b.len === len),
      ...boxes.filter(b => b.ot === null && b.len === len),
    ];
    const free = order.find(b => !b.mark);
    if (free) free.mark = m;
  }
  return boxes;
}

/** Under split rules: can the team take a time-out of this length now? */
export function canTakeTimeoutLen(g: LiveGame, side: Side, len: 60 | 30): boolean {
  const reg = regulationOf(g), otNow = g.period >= reg ? g.period - reg : null;
  return lenTimeoutBoxes(g, side).some(b => !b.mark && b.len === len && (b.ot === null || (otNow !== null && b.ot <= otNow)));
}

/** A clock reading that fits the period (0:00 up to the full period) under the rules (COMSAC when none are given). */
export function validClock(period: Period, clock: string, rules: RuleProfile = rulesOf(null)): boolean {
  const secs = clockSeconds(clock);
  return secs !== null && secs <= minutesOf(rules, period) * 60;
}

/**
 * The most recent clock time entered this period (possession entries and time-outs),
 * used to start the clock wheels near the right time and to warn if time goes up.
 */
export function lastClockThisPeriod(g: LiveGame): string | undefined {
  for (let i = g.marks.length - 1; i >= 0; i--) {
    const m = g.marks[i];
    if (m.period !== g.period) continue;
    if ((m.kind === 'pob' || m.kind === 'timeout') && m.clock) return m.clock;
  }
  return undefined;
}

export function addCoachTech(g: LiveGame, side: Side): LiveGame {
  if (g.marks.filter(m => m.kind === 'coachTech' && m.side === side).length >= COACH_TECHS) return g;
  return push(g, { kind: 'coachTech', side });
}

// ------------------------------------------------------------------ possession

const other = (s: Side): Side => (s === 'us' ? 'them' : 'us');
const pobMarks = (g: LiveGame) => g.marks.filter((m): m is Extract<Mark, { kind: 'pob' }> => m.kind === 'pob');
export const possessionEntries = pobMarks;

/** The team the arrow points to: the next alternating possession. Null before the tip-off. */
export function possessionArrow(g: LiveGame): Side | null {
  const last = pobMarks(g).at(-1);
  return last ? other(last.side) : null;
}

export type PossessionStep =
  | { kind: 'tip' }
  | { kind: 'start'; side: Side }
  | { kind: 'jump'; side: Side }
  | { kind: 'idle'; side: Side };

/**
 * What the possession panel should offer now:
 * - the opening tip-off, and a new jump ball to start overtime (NFHS: each
 *   extra period starts with a jump ball, which also resets the arrow);
 * - at the start of periods 2-5, an in-bound by the arrow team at full time;
 * - after JUMP BALL is pressed, the arrow team's in-bound with a time;
 * - otherwise the JUMP BALL button.
 */
export function possessionStep(g: LiveGame): PossessionStep {
  const pobs = pobMarks(g);
  const arrow = possessionArrow(g);
  if (!pobs.some(m => (m.ap ?? 'jump') === 'tip') || !arrow) return { kind: 'tip' };
  if (inOvertime(g) && !pobs.some(m => m.period === g.period && m.ap === 'tip')) return { kind: 'tip' };
  if (g.period >= 1 && g.period < regulationOf(g) && !pobs.some(m => m.period === g.period && m.ap === 'start')) return { kind: 'start', side: arrow };
  if (g.jumpPending) return { kind: 'jump', side: arrow };
  return { kind: 'idle', side: arrow };
}

/** Tip-off (or the overtime jump ball) won by `side`: the arrow then points to the other team. */
export function recordTip(g: LiveGame, side: Side): LiveGame {
  if (possessionStep(g).kind !== 'tip') return g;
  return { ...push(g, { kind: 'pob', side, clock: fullClock(g, g.period), ap: 'tip' }), jumpPending: false };
}

export function callJumpBall(g: LiveGame): LiveGame {
  return possessionStep(g).kind === 'idle' ? { ...g, jumpPending: true } : g;
}

export const cancelJumpBall = (g: LiveGame): LiveGame => (g.jumpPending ? { ...g, jumpPending: false } : g);

/** The arrow team in-bounded after a jump ball, with `clock` left. The arrow flips. */
export function recordJumpInbound(g: LiveGame, clock: string): LiveGame {
  const step = possessionStep(g);
  if (step.kind !== 'jump') return g;
  return { ...push(g, { kind: 'pob', side: step.side, clock: clock.trim(), ap: 'jump' }), jumpPending: false };
}

/** The arrow team in-bounded to start the period (full time). The arrow flips. */
export function recordPeriodStart(g: LiveGame): LiveGame {
  const step = possessionStep(g);
  if (step.kind !== 'start') return g;
  return { ...push(g, { kind: 'pob', side: step.side, clock: fullClock(g, g.period), ap: 'start' }), jumpPending: false };
}

/** Seconds from an "m:ss" clock, or null. */
export const clockSeconds = (c: string): number | null => {
  const m = /^(\d{1,2}):([0-5]\d)$/.exec(c.trim());
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
};

/** Remove any single mark (a foul, a time-out...). */
export const removeMark = (g: LiveGame, id: number): LiveGame => without(g, id);

// ------------------------------------------------------------------ totals

const count = (g: LiveGame, side: Side, jersey: string, kind: 'foul' | 'tech') =>
  g.marks.filter(m => m.kind === kind && m.side === side && m.jersey === jersey).length;

export const marksFor = (g: LiveGame, side: Side, jersey: string) =>
  g.marks.filter((m): m is Extract<Mark, { jersey: string }> => 'jersey' in m && m.side === side && m.jersey === jersey);

export interface LiveLine extends PlayerLine {
  points: number;
  ftPct: number | null;
  /** Periods (0-5) the player is marked as having played. */
  playedIn: Period[];
  /** Totals sheets: what the paper kept beyond points (periods played never). Absent on a full sheet. */
  kept?: Kept;
  /** Totals sheets: the player played (not marked out). */
  inGame?: boolean;
}

export function lineFor(g: LiveGame, side: Side, jersey: string): LiveLine {
  if (side === 'us' && isTotalsSheet(g)) {
    const kept = sheetKept(g);
    const t = g.past?.totals?.[jersey] ?? {};
    const n = (v: number | undefined) => v ?? 0;
    const shoot = kept.shooting ? { fg2: n(t.fg2), fg3: n(t.fg3), fta: n(t.fta), ftm: n(t.ftm) } : { fg2: 0, fg3: 0, fta: 0, ftm: 0 };
    const fouls = kept.fouls ? { fouls: n(t.fouls), techs: n(t.techs) } : { fouls: 0, techs: 0 };
    return {
      jersey, ...shoot, ...fouls, periods: 0,
      points: kept.shooting ? shoot.fg2 * 2 + shoot.fg3 * 3 + shoot.ftm : n(t.points),
      ftPct: kept.shooting && shoot.fta ? shoot.ftm / shoot.fta : null, playedIn: [], kept,
      ...(t.out ? {} : { inGame: true }),
    };
  }
  const ms = marksFor(g, side, jersey);
  const fg2 = ms.filter(m => m.kind === 'fg' && m.value === 2).length;
  const fg3 = ms.filter(m => m.kind === 'fg' && m.value === 3).length;
  const fts = ms.filter((m): m is Extract<Mark, { kind: 'ft' }> => m.kind === 'ft');
  const ftm = fts.filter(m => m.made).length;
  const playedIn = [...new Set(ms.filter(m => m.kind === 'played').map(m => m.period))].sort() as Period[];
  return {
    jersey, fg2, fg3, fta: fts.length, ftm,
    fouls: ms.filter(m => m.kind === 'foul').length,
    techs: ms.filter(m => m.kind === 'tech').length,
    // The sheet's PERIODS PLAYED boxes are the regulation periods (COMSAC 1-5); overtime is not counted.
    periods: playedIn.filter(p => p < regulationOf(g)).length,
    points: fg2 * 2 + fg3 * 3 + ftm,
    ftPct: fts.length ? ftm / fts.length : null,
    playedIn,
  };
}

export const markPoints = (m: Mark) => (m.kind === 'fg' ? m.value : m.kind === 'ft' && m.made ? 1 : 0);

export const score = (g: LiveGame, side: Side) =>
  g.past && side === 'them' ? g.past.opp.score
    : side === 'us' && isTotalsSheet(g) ? totalsLines(g).reduce((s, l) => s + l.points, 0)
      : g.marks.filter(m => m.side === side).reduce((s, m) => s + markPoints(m), 0);

/** Periods to show: the regulation periods, plus each overtime column once anything happens in it or it is selected. */
export function periodCount(g: LiveGame): number {
  const r = rulesOf(g);
  return Math.min(maxPeriods(r), Math.max(regulation(r), g.period + 1, ...g.marks.map(m => m.period + 1)));
}

export const periodPoints = (g: LiveGame, side: Side): number[] =>
  Array.from({ length: periodCount(g) }, (_, p) => g.marks.filter(m => m.side === side && m.period === p).reduce((s, m) => s + markPoints(m), 0));

/**
 * Team fouls: every personal and technical foul charged to a player in the period,
 * plus coach and bench technicals (NFHS 4-8-2, 4-19-13: technical fouls count as
 * team fouls toward the bonus). Past games use the team fouls kept on paper.
 */
export const teamFouls = (g: LiveGame, side: Side, period: Period) =>
  g.past ? (side === 'us' && !isTotalsSheet(g) ? g.past.teamFouls[period] ?? 0 : 0)
    : g.marks.filter(m => m.side === side && m.period === period && (m.kind === 'foul' || m.kind === 'tech' || m.kind === 'coachTech')).length;

/**
 * Team fouls toward the bonus: every period starts at zero (COMSAC 6e: "Fouls reset", overtime too). Under rules
 * where they carry over (MHSAA), overtime keeps counting from the last regulation period.
 */
export function bonusFouls(g: LiveGame, side: Side, period: Period = g.period): number {
  const r = rulesOf(g);
  if (!r.overtime.foulsCarryOver || !isOvertime(r, period)) return teamFouls(g, side, period);
  let n = 0;
  for (let p = regulation(r) - 1; p <= period; p++) n += teamFouls(g, side, p);
  return n;
}

/** True when the side has reached the 5th team foul this period, so the other team shoots two. */
export const inBonusAgainst = (g: LiveGame, side: Side, period: Period = g.period) => bonusFouls(g, side, period) >= BONUS_FOUL;

/** Running score: the score after each point, oldest first, with who scored. */
export function runningScore(g: LiveGame, side: Side): { total: number; jersey: string; period: Period }[] {
  let total = 0;
  const out: { total: number; jersey: string; period: Period }[] = [];
  for (const m of g.marks) {
    if (m.side !== side) continue;
    const p = markPoints(m);
    if (p > 0 && 'jersey' in m) { total += p; out.push({ total, jersey: m.jersey, period: m.period }); }
  }
  return out;
}

// ------------------------------------------------------------------ export

const totalsFor = (g: LiveGame, side: Side): TeamTotals => {
  const lines = g.rosters[side].map(r => lineFor(g, side, r.jersey));
  const sum = (k: keyof TeamTotals) => lines.reduce((s, l) => s + l[k], 0);
  return { fg2: sum('fg2'), fg3: sum('fg3'), fta: sum('fta'), ftm: sum('ftm'), fouls: sum('fouls'), techs: sum('techs') };
};

const periodsFor = (g: LiveGame, side: Side): PeriodLine => ({
  points: periodPoints(g, side),
  teamFouls: Array.from({ length: periodCount(g) }, (_, p) => Math.min(TEAM_FOUL_BOXES, teamFouls(g, side, p as Period))),
});

/**
 * The game as the website stores it: our players by jersey number (no names),
 * the opponent as team totals only, and both teams' period numbers.
 */
export function toDraft(g: LiveGame): Draft {
  if (isTotalsSheet(g)) {
    // Totals: players who played, with what the sheet kept (the rest 0); no period numbers.
    return {
      date: g.date, opponent: g.themName.trim(), site: g.site,
      ourScore: score(g, 'us'), oppScore: score(g, 'them'),
      players: totalsLines(g).map(totalsPlayerLine),
      oppTotals: g.past!.opp.totals, ourPeriods: null, oppPeriods: null,
      sheet: toSheetRecord(g),
    };
  }
  return {
    date: g.date,
    opponent: g.themName.trim(),
    site: g.site,
    ourScore: score(g, 'us'),
    oppScore: score(g, 'them'),
    players: present(g, 'us')
      .map(r => lineFor(g, 'us', r.jersey))
      .map(({ jersey, periods, fouls, techs, fg2, fg3, fta, ftm }) => ({ jersey, periods, fouls, techs, fg2, fg3, fta, ftm })),
    oppTotals: g.past ? g.past.opp.totals : totalsFor(g, 'them'),
    ourPeriods: periodsFor(g, 'us'),
    oppPeriods: g.past ? null : periodsFor(g, 'them'),
    sheet: toSheetRecord(g),
  };
}

/** Jersey order: 0, 00, 1, 2 ... 99 (by number; "0" before "00"). */
export const byJersey = (a: { jersey: string }, b: { jersey: string }) =>
  Number(a.jersey) - Number(b.jersey) || a.jersey.length - b.jersey.length;

/** A roster in jersey order. */
export const sortRoster = <T extends { jersey: string }>(roster: T[]): T[] => [...roster].sort(byJersey);

/**
 * Past games: copy a saved team's roster without losing players already added
 * (e.g. a player who has since left the saved roster). A number on both keeps
 * the saved team's entry, or the typed name if the saved one is blank. Jersey order.
 */
export function mergeRoster(current: RosterEntry[], team: RosterEntry[]): RosterEntry[] {
  const mine = new Map(current.map(r => [r.jersey, r]));
  const fromTeam = team.map(r => ({ jersey: r.jersey, name: r.name || mine.get(r.jersey)?.name || '' }));
  const extra = current.filter(r => !team.some(t => t.jersey === r.jersey));
  return sortRoster([...fromTeam, ...extra]);
}

/** Roster edits: keep numbers unique and digits only. Marks for a removed number stay until the number is re-added or the game is reset. */
export function setRoster(g: LiveGame, side: Side, roster: RosterEntry[]): LiveGame {
  const seen = new Set<string>();
  const clean = roster
    .map(r => ({ jersey: r.jersey.replace(/\D/g, '').slice(0, 2), name: r.name.slice(0, 40), ...(r.absent ? { absent: true } : {}) }))
    .filter(r => r.jersey && !seen.has(r.jersey) && (seen.add(r.jersey), true));
  return { ...g, rosters: { ...g.rosters, [side]: clean } };
}

// ------------------------------------------------------------------ saved record

/**
 * The full click record saved with a submitted game, so coach pages can draw
 * the filled-in sheets. Players by jersey number only, never by name. The adults
 * typed in live setup (each team's coach, the scorer, the timer) are kept in
 * `staff` so the website's sheets match the laptop's. Version 1.
 */
export interface SheetRecord {
  version: 1;
  usName: string;
  themName: string;
  rosters: Record<Side, { jersey: string }[]>;
  marks: Mark[];
  /** The POB strip's team letters (one or two capital letters or digits). */
  letters?: Record<Side, string>;
  /**
   * Past games (entered from a paper sheet): our running score and team fouls as
   * written; for a points-only sheet, each player's total points instead.
   */
  past?: { running: number[]; teamFouls: number[]; totals?: SheetTotals };
  /** Adults only, as typed in live setup: each team's coach, the scorer and the timer. Left out when all blank. */
  staff?: Staff;
  /** The action tracker's record for this game (numbers only), when a tracker was linked (2026-12-09). */
  track?: TrackRecord;
  /**
   * The rule profile, written only for games not kept under COMSAC (a record without it is COMSAC); the database's
   * sheet check allows the known keys (since 2026-12-11).
   */
  rules?: RulesKey;
}

/** A totals sheet in the saved record: what it kept, and the players who played (stats not kept are left out). */
export interface SheetTotals {
  kept: Kept;
  players: ({ jersey: string } & Partial<Record<'fg2' | 'fg3' | 'fta' | 'ftm' | 'fouls' | 'techs' | 'points', number>>)[];
}

export interface Staff { coaches?: Partial<Record<Side, string>>; scorer?: string; timer?: string }

const STAFF_MAX = 60;

/** The coach, scorer and timer names worth saving with a submitted sheet (trimmed; blanks dropped). */
export function staffOf(g: Pick<LiveGame, 'coaches' | 'scorer' | 'timer'>): Staff | undefined {
  const clean = (v: unknown) => (typeof v === 'string' ? v.trim().slice(0, STAFF_MAX) : '');
  const us = clean(g.coaches?.us), them = clean(g.coaches?.them), scorer = clean(g.scorer), timer = clean(g.timer);
  const staff: Staff = {
    ...(us || them ? { coaches: { ...(us ? { us } : {}), ...(them ? { them } : {}) } } : {}),
    ...(scorer ? { scorer } : {}),
    ...(timer ? { timer } : {}),
  };
  return Object.keys(staff).length ? staff : undefined;
}

export function toSheetRecord(g: LiveGame): SheetRecord {
  return {
    version: 1,
    usName: g.usName.trim(),
    themName: g.themName.trim(),
    rosters: { us: g.rosters.us.map(r => ({ jersey: r.jersey })), them: g.rosters.them.map(r => ({ jersey: r.jersey })) },
    // A totals sheet keeps no marks: any typed in full mode first are left out.
    marks: isTotalsSheet(g) ? [] : g.marks.map(m => ({ ...m })),
    letters: teamLetters(g),
    ...(isTotalsSheet(g) ? { past: { running: [], teamFouls: Array(maxPeriods(rulesOf(g))).fill(0), totals: sheetTotals(g) } }
      : g.past ? { past: { running: [...g.past.running], teamFouls: [...g.past.teamFouls] } } : {}),
    ...(staffOf(g) ? { staff: staffOf(g) } : {}),
    ...(g.track && !g.past ? { track: g.track } : {}),
    ...(g.rules && g.rules !== DEFAULT_RULES ? { rules: g.rules } : {}),
  };
}

const KINDS = new Set(['fg', 'ft', 'foul', 'tech', 'played', 'timeout', 'coachTech', 'pob']);
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Accept a saved record only in the expected shape; anything else is dropped. */
export function parseSheetRecord(v: unknown): SheetRecord | undefined {
  if (!isObj(v) || v.version !== 1 || !isObj(v.rosters) || !Array.isArray(v.marks)) return undefined;
  const rules = rulesOf({ rules: isRulesKey(v.rules) ? v.rules : null });
  const roster = (x: unknown) => (Array.isArray(x) ? x : [])
    .filter(isObj).map(r => String(r.jersey ?? '')).filter(j => /^\d{1,2}$/.test(j)).map(jersey => ({ jersey }));
  const marks: Mark[] = [];
  for (const m of v.marks.slice(0, 2000)) {
    if (!isObj(m) || !KINDS.has(String(m.kind)) || (m.side !== 'us' && m.side !== 'them')) continue;
    const period = Number(m.period), id = Number(m.id);
    if (!Number.isInteger(period) || period < 0 || period >= maxPeriods(rules) || !Number.isInteger(id)) continue;
    const base = { id, side: m.side as Side, period: period as Period, ...(typeof m.at === 'number' && Number.isFinite(m.at) ? { at: m.at } : {}) };
    const jersey = typeof m.jersey === 'string' && /^\d{1,2}$/.test(m.jersey) ? m.jersey : null;
    switch (m.kind) {
      case 'fg': if (jersey && (m.value === 2 || m.value === 3)) marks.push({ ...base, kind: 'fg', jersey, value: m.value }); break;
      case 'ft': if (jersey) marks.push({ ...base, kind: 'ft', jersey, made: m.made === true, ...(Number.isInteger(m.trip) ? { trip: m.trip as number } : {}) }); break;
      case 'foul': case 'tech': case 'played': if (jersey) marks.push({ ...base, kind: m.kind, jersey }); break;
      case 'timeout': {
        const clock = typeof m.clock === 'string' && validClock(base.period, m.clock, rules) ? m.clock : null;
        const len = m.len === 60 || m.len === 30 ? { len: m.len as 60 | 30 } : {};
        marks.push(clock ? { ...base, kind: 'timeout', clock, ...len } : { ...base, kind: 'timeout', ...len });
        break;
      }
      case 'coachTech': marks.push({ ...base, kind: 'coachTech' }); break;
      case 'pob': {
        const clock = typeof m.clock === 'string' && clockSeconds(m.clock) !== null ? m.clock : null;
        const ap = m.ap === 'tip' || m.ap === 'start' || m.ap === 'jump' ? m.ap : undefined;
        if (clock) marks.push({ ...base, kind: 'pob', clock, ...(ap ? { ap } : {}) });
      }
    }
  }
  const st = isObj(v.staff) ? v.staff : {};
  const staff = staffOf({ coaches: isObj(st.coaches) ? st.coaches as Record<Side, string> : undefined, scorer: st.scorer as string, timer: st.timer as string });
  return {
    version: 1,
    usName: typeof v.usName === 'string' ? v.usName.slice(0, 80) : '',
    themName: typeof v.themName === 'string' ? v.themName.slice(0, 80) : '',
    rosters: { us: roster(v.rosters.us), them: roster(v.rosters.them) },
    marks,
    ...(validLetters(v.letters) ? { letters: { us: v.letters.us, them: v.letters.them } } : {}),
    ...(isObj(v.past) ? { past: parsePast(v.past, rules) } : {}),
    ...(staff ? { staff } : {}),
    ...(parseTrackRecord(v.track) ? { track: parseTrackRecord(v.track)! } : {}),
    ...(rules.key !== DEFAULT_RULES ? { rules: rules.key } : {}),
  };
}

const ints = (x: unknown, max: number, len: number) =>
  (Array.isArray(x) ? x : []).slice(0, len).filter((n): n is number => Number.isInteger(n) && n >= 0 && n <= max);

function parsePast(p: Record<string, unknown>, rules: RuleProfile): NonNullable<SheetRecord['past']> {
  const n = maxPeriods(rules);
  const fouls = ints(p.teamFouls, 30, n);
  const totals = isObj(p.totals) ? parseTotals(p.totals)
    // Older records: a points-only list, i.e. totals that kept nothing beyond points.
    : Array.isArray(p.points) ? parseTotals({ kept: NO_KEPT, players: p.points }) : undefined;
  return {
    running: [...new Set(ints(p.running, 200, 200))].sort((a, b) => a - b), teamFouls: Array.from({ length: n }, (_, i) => fouls[i] ?? 0),
    ...(totals ? { totals } : {}),
  };
}

const TOTAL_MAX = { fg2: 100, fg3: 100, fta: 100, ftm: 100, fouls: 10, techs: 5, points: 200 } as const;

function parseTotals(t: Record<string, unknown>): SheetTotals {
  const k = isObj(t.kept) ? t.kept : {};
  const kept: Kept = { shooting: k.shooting === true, fouls: k.fouls === true };
  const fields = [...(kept.shooting ? ['fg2', 'fg3', 'fta', 'ftm'] as const : ['points'] as const), ...(kept.fouls ? ['fouls', 'techs'] as const : [])];
  const seen = new Set<string>();
  const players = (Array.isArray(t.players) ? t.players : []).slice(0, 40).filter(isObj)
    .filter(e => typeof e.jersey === 'string' && /^\d{1,2}$/.test(e.jersey) && !seen.has(e.jersey) && (seen.add(e.jersey), true))
    .map(e => {
      const out: SheetTotals['players'][number] = { jersey: e.jersey as string };
      for (const f of fields) {
        const v = e[f];
        out[f] = Number.isInteger(v) && (v as number) >= 0 && (v as number) <= TOTAL_MAX[f] ? v as number : 0;
      }
      return out;
    });
  return { kept, players };
}

const validLetters = (v: unknown): v is Record<Side, string> =>
  isObj(v) && typeof v.us === 'string' && typeof v.them === 'string'
  && /^[A-Z0-9]{1,2}$/.test(v.us) && /^[A-Z0-9]{1,2}$/.test(v.them) && v.us !== v.them;

/** Rebuild a game for drawing its sheets (no player names; coach, scorer and timer if saved). `oppScore` fills in a past game's opponent, who has no page of their own. */
export function fromSheetRecord(r: SheetRecord, meta: { id: string; date: string; site: 'home' | 'away'; oppScore?: number }): LiveGame {
  return {
    id: meta.id, createdAt: '', date: meta.date, site: meta.site, usName: r.usName, themName: r.themName,
    rosters: { us: r.rosters.us.map(x => ({ jersey: x.jersey, name: '' })), them: r.rosters.them.map(x => ({ jersey: x.jersey, name: '' })) },
    period: 0, marks: r.marks, nextId: r.marks.reduce((n, m) => Math.max(n, m.id + 1), 1),
    ...(r.rules ? { rules: r.rules } : {}),
    ...(r.letters ? { letters: r.letters } : {}),
    ...(r.staff?.coaches ? { coaches: { us: r.staff.coaches.us ?? '', them: r.staff.coaches.them ?? '' } } : {}),
    ...(r.staff?.scorer ? { scorer: r.staff.scorer } : {}),
    ...(r.staff?.timer ? { timer: r.staff.timer } : {}),
    // A past game's PDF is our page only; the opponent's final score goes in its header.
    ...(r.past ? { past: {
      running: r.past.running, teamFouls: r.past.teamFouls, opp: { score: meta.oppScore ?? 0, totals: null },
      ...(r.past.totals ? { mode: 'totals' as const, kept: r.past.totals.kept, totals: totalsFromRecord(r.rosters.us, r.past.totals) } : {}),
    } } : {}),
  };
}

// ------------------------------------------------------------------ past games (from a paper sheet)

/** A new past game: no live parts (tip-off, possession, letters); our side only, by jersey number. */
export function newPastGame(id: string, now: Date): LiveGame {
  return { ...newGame(id, now), past: blankPast() };
}

const pastOf = (g: LiveGame): PastSheet => g.past ?? blankPast(rulesOf(g));

/** Slash or un-slash a number in our running score. */
export function toggleRunning(g: LiveGame, n: number): LiveGame {
  const p = pastOf(g);
  const running = p.running.includes(n) ? p.running.filter(x => x !== n) : [...p.running, n].sort((a, b) => a - b);
  return { ...g, past: { ...p, running } };
}

/** Set our team fouls for a period (0-10 in each period column, overtime too). */
export function setPastTeamFouls(g: LiveGame, period: Period, n: number): LiveGame {
  const p = pastOf(g);
  const len = Math.max(p.teamFouls.length, maxPeriods(rulesOf(g)));
  return { ...g, past: { ...p, teamFouls: Array.from({ length: len }, (_, i) => (i === period ? Math.max(0, Math.min(TEAM_FOUL_BOXES, n)) : p.teamFouls[i] ?? 0)) } };
}

export function setPastOpponent(g: LiveGame, opp: PastSheet['opp']): LiveGame {
  return { ...g, past: { ...pastOf(g), opp } };
}

/** Set a player's personal fouls (0-5) or technicals (0-2). Paper fouls have no period, so they are kept in period 0. */
export function setFoulCount(g: LiveGame, side: Side, jersey: string, kind: 'foul' | 'tech', n: number): LiveGame {
  const max = kind === 'foul' ? MAX_PERSONAL : MAX_TECHS;
  const want = Math.max(0, Math.min(max, n));
  const mine = g.marks.filter(m => m.side === side && m.kind === kind && 'jersey' in m && m.jersey === jersey);
  if (mine.length > want) {
    const drop = new Set(mine.slice(want).map(m => m.id));
    return { ...g, marks: g.marks.filter(m => !drop.has(m.id)) };
  }
  let out = g;
  for (let i = mine.length; i < want; i++) out = pushAt(out, 0, { kind, side, jersey });
  return out;
}

/** Set the coach technicals (0-3). Past games: no period, so kept in period 0. */
export function setCoachTechCount(g: LiveGame, side: Side, n: number): LiveGame {
  const want = Math.max(0, Math.min(COACH_TECHS, n));
  const mine = g.marks.filter(m => m.side === side && m.kind === 'coachTech');
  if (mine.length > want) {
    const drop = new Set(mine.slice(want).map(m => m.id));
    return { ...g, marks: g.marks.filter(m => !drop.has(m.id)) };
  }
  let out = g;
  for (let i = mine.length; i < want; i++) out = pushAt(out, 0, { kind: 'coachTech', side });
  return out;
}

/** Tick or untick a period played. */
export function togglePlayedIn(g: LiveGame, side: Side, jersey: string, period: Period): LiveGame {
  const m = g.marks.find(x => x.kind === 'played' && x.side === side && x.jersey === jersey && x.period === period);
  return m ? without(g, m.id) : pushAt(g, period, { kind: 'played', side, jersey });
}

/** Add a basket or a free throw in a period, in any order. */
export function addPastMark(g: LiveGame, side: Side, jersey: string, period: Period, what: 2 | 3 | 'made' | 'missed'): LiveGame {
  return what === 2 || what === 3
    ? pushAt(g, period, { kind: 'fg', side, jersey, value: what })
    : pushAt(g, period, { kind: 'ft', side, jersey, made: what === 'made' });
}

/** Remove the last basket or free throw entered in a period for a player. */
export function removeLastPastMark(g: LiveGame, side: Side, jersey: string, period: Period): LiveGame {
  const ms = g.marks.filter(m => (m.kind === 'fg' || m.kind === 'ft') && m.side === side && m.jersey === jersey && m.period === period);
  return ms.length ? without(g, ms[ms.length - 1].id) : g;
}

// ------------------------------------------------------------------ totals sheets

/** True when a past game's paper sheet kept player totals only (nothing by period). */
export const isTotalsSheet = (g: Pick<LiveGame, 'past'>): boolean => g.past?.mode === 'totals';

/** What a totals sheet kept beyond points. */
export const sheetKept = (g: Pick<LiveGame, 'past'>): Kept => g.past?.kept ?? NO_KEPT;

/** Totals sheets: the lines of roster players who played, in roster order. */
export const totalsLines = (g: LiveGame): LiveLine[] =>
  g.rosters.us.map(r => lineFor(g, 'us', r.jersey)).filter(l => l.inGame);

/** A totals line as the website stores it: what was kept, 0 for the rest, `points` only when shooting wasn't kept. */
const totalsPlayerLine = (l: LiveLine): PlayerLine => ({
  jersey: l.jersey, periods: 0, fouls: l.fouls, techs: l.techs, fg2: l.fg2, fg3: l.fg3, fta: l.fta, ftm: l.ftm,
  ...(l.kept!.shooting ? {} : { points: l.points }), kept: l.kept!,
});

function sheetTotals(g: LiveGame): SheetTotals {
  const kept = sheetKept(g);
  return {
    kept,
    players: totalsLines(g).map(l => ({
      jersey: l.jersey,
      ...(kept.shooting ? { fg2: l.fg2, fg3: l.fg3, fta: l.fta, ftm: l.ftm } : { points: l.points }),
      ...(kept.fouls ? { fouls: l.fouls, techs: l.techs } : {}),
    })),
  };
}

/** Rebuild a totals map from a saved record: roster players missing from it didn't play. */
function totalsFromRecord(roster: { jersey: string }[], t: SheetTotals): Record<string, PastTotals> {
  const by = new Map(t.players.map(({ jersey, ...rest }) => [jersey, rest]));
  return Object.fromEntries(roster.map(r => [r.jersey, by.get(r.jersey) ?? { out: true }]));
}

/** Switch what the paper sheet kept. Entries for the other kind are kept on the laptop but not used. */
export function setPastMode(g: LiveGame, mode: 'full' | 'totals'): LiveGame {
  return { ...g, past: { ...pastOf(g), mode } };
}

/** Totals sheets: tick or untick a stat the paper kept. Typed numbers stay on the laptop either way. */
export function setPastKept(g: LiveGame, kept: Kept): LiveGame {
  return { ...g, past: { ...pastOf(g), kept: { shooting: kept.shooting, fouls: kept.fouls } } };
}

const TOTAL_LIMIT: Record<keyof Omit<PastTotals, 'out'>, number> = { ...TOTAL_MAX, fouls: MAX_PERSONAL, techs: MAX_TECHS };

/** Totals sheets: set one of a player's totals (clamped to what the sheet allows). */
export function setPastTotal(g: LiveGame, jersey: string, field: keyof Omit<PastTotals, 'out'>, n: number): LiveGame {
  const p = pastOf(g);
  const cur = p.totals?.[jersey] ?? {};
  const v = Math.max(0, Math.min(TOTAL_LIMIT[field], Math.floor(Number.isFinite(n) ? n : 0)));
  return { ...g, past: { ...p, totals: { ...(p.totals ?? {}), [jersey]: { ...cur, [field]: v } } } };
}

/** Totals sheets: mark whether a player played (everyone is assumed to have played). */
export function setPastPlayed(g: LiveGame, jersey: string, played: boolean): LiveGame {
  const p = pastOf(g);
  const { out: _out, ...cur } = p.totals?.[jersey] ?? {};
  return { ...g, past: { ...p, totals: { ...(p.totals ?? {}), [jersey]: played ? cur : { ...cur, out: true } } } };
}

export interface PastCheck { level: 'warn'; text: string }

/**
 * Checks for a past game. Like the scoresheet checks, they flag and never fix:
 * the scorekeeper compares with the paper sheet and decides.
 */
export function pastChecks(g: LiveGame): PastCheck[] {
  const out: PastCheck[] = [];
  const p = pastOf(g);
  if (isTotalsSheet(g)) {
    const lines = totalsLines(g);
    if (g.rosters.us.length && !lines.length) out.push({ level: 'warn', text: 'No player is marked as having played.' });
    else if (lines.length && !lines.some(l => l.points)) out.push({ level: 'warn', text: 'No points entered yet.' });
    if (g.marks.some(m => m.side === 'us')) out.push({ level: 'warn', text: 'Marks entered on the full sheet are kept on this laptop but won\'t be submitted while "Player totals" is chosen.' });
    for (const l of lines) if (l.fouls >= MAX_PERSONAL || l.techs >= MAX_TECHS) out.push({ level: 'warn', text: `#${l.jersey} has ${l.fouls} fouls and ${l.techs} technicals: fouled out or ejected? Check the sheet.` });
    if (!g.themName.trim()) out.push({ level: 'warn', text: 'Opponent name is missing.' });
    return out;
  }
  const total = score(g, 'us');
  const last = p.running.at(-1) ?? 0;
  if (p.running.length && last !== total) out.push({ level: 'warn', text: `The running score ends at ${last}, but the player marks add up to ${total}.` });
  if (!p.running.length && total > 0) out.push({ level: 'warn', text: `No running score entered (the player marks add up to ${total}).` });
  let prev = 0;
  for (const n of p.running) {
    if (n - prev > 3) out.push({ level: 'warn', text: `Running score jumps from ${prev} to ${n}: a slash may be missing.` });
    prev = n;
  }
  const lines = g.rosters.us.map(r => lineFor(g, 'us', r.jersey));
  const playerFouls = lines.reduce((s, l) => s + l.fouls + l.techs, 0);
  const coachTechs = g.marks.filter(m => m.side === 'us' && m.kind === 'coachTech').length;
  const teamTotal = p.teamFouls.reduce((s, n) => s + n, 0);
  if (teamTotal !== playerFouls + coachTechs) {
    out.push({ level: 'warn', text: coachTechs
      ? `Team fouls add up to ${teamTotal}, but the players have ${playerFouls} fouls (personal and technical) plus ${coachTechs} coach technical${coachTechs > 1 ? 's' : ''} = ${playerFouls + coachTechs}.`
      : `Team fouls add up to ${teamTotal}, but the players have ${playerFouls} fouls (personal and technical).` });
  }
  for (const l of lines) {
    const did = l.points || l.fta || l.fouls || l.techs;
    if (did && !l.playedIn.length) out.push({ level: 'warn', text: `#${l.jersey} has marks but no periods played.` });
    const scored = g.marks.filter(m => (m.kind === 'fg' || m.kind === 'ft') && m.side === 'us' && m.jersey === l.jersey).map(m => m.period);
    const off = [...new Set(scored)].filter(per => per < regulationOf(g) && l.playedIn.length && !l.playedIn.includes(per));
    if (off.length) out.push({ level: 'warn', text: `#${l.jersey} has points or free throws in ${off.map(x => periodName(g, x)).join(', ')} but isn't marked as playing then.` });
  }
  const onRoster = new Set(g.rosters.us.map(r => r.jersey));
  const strays = [...new Set(g.marks.filter(m => m.side === 'us' && 'jersey' in m && !onRoster.has(m.jersey) && markPoints(m) > 0).map(m => (m as { jersey: string }).jersey))];
  for (const j of strays) out.push({ level: 'warn', text: `#${j} isn't on the roster, but their points still count in the score. Add #${j} back to see or remove them.` });
  if (!g.themName.trim()) out.push({ level: 'warn', text: 'Opponent name is missing.' });
  return out;
}

/** Gives the marks added since `prev` the time they were clicked (for the action tracker). */
export function stampMarks(prev: LiveGame, next: LiveGame, now: number): LiveGame {
  if (next.marks.every(m => m.at || m.id < prev.nextId)) return next;
  return { ...next, marks: next.marks.map(m => (m.at || m.id < prev.nextId ? m : { ...m, at: now })) };
}

/**
 * Everyone who has played for a website team this season, by jersey number (Ben, 2026-12-09: load them into a past
 * game, then add or take off who did or didn't play). With home/away jerseys, only numbers worn at the same site.
 * Names come from the laptop's saved teams where a number matches; the website has numbers only.
 */
export function seasonRoster(
  games: readonly { site: 'home' | 'away'; players: readonly { jersey: string }[] }[],
  opts: { homeAway: boolean; site: 'home' | 'away'; names?: readonly RosterEntry[] },
): RosterEntry[] {
  const nums = new Set<string>();
  for (const g of games) if (!opts.homeAway || g.site === opts.site) for (const p of g.players) if (/^\d{1,2}$/.test(p.jersey)) nums.add(p.jersey);
  const name = new Map((opts.names ?? []).filter(r => r.name).map(r => [r.jersey, r.name]));
  return sortRoster([...nums].map(jersey => ({ jersey, name: name.get(jersey) ?? '' })));
}
