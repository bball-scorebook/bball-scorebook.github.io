/**
 * Rule profiles: everything about a league's rules that the scorebook, the filled-in
 * sheets, the coach pages and the tracker depend on, in one object per rule set.
 * Pure data and small pure helpers (no React, browser or network code), so the
 * stats, live and tracker code can all use it.
 *
 * Period numbers are counted from 0: regulation periods are 0 .. regulation-1
 * (`periodMinutes.length`), and the overtime columns come after them. A profile
 * keeps `overtime.slots` overtime columns; the last one holds every later
 * overtime too (e.g. OT1, OT2, OT3+).
 *
 * Each game carries a rules key (`rules`); a game without one is a COMSAC game,
 * which is how every game saved before rule profiles reads. Rule changes get a new,
 * dated key, so games kept under the old rules keep reading the same way.
 *
 * Profiles: COMSAC (middle school) and MHSAA varsity (Berkley Bears first; plan in
 * `claude/basketball-mhsaa-hs-version-plan.md`). A team's level picks the profile
 * (`levelRules` in src/live/game.ts).
 */

export type RulesKey = 'comsac-26-27' | 'mhsaa-26-27';

/** COMSAC playing-time tier for the players on the game-day roster (see `PlayingTime`). */
export interface Tier {
  key: string;
  /** At most this many first-half periods. */
  firstHalf: number;
  /** At most this many periods in the game. */
  game: number;
  /** A player who played the 1st period may not play the 3rd. */
  p1NotP3: boolean;
  label: string;
}

/** The tier of a profile without playing-time rules: nothing limits anyone. */
export const NO_LIMITS: Tier = { key: 'none', firstHalf: Infinity, game: Infinity, p1NotP3: false, label: 'No playing-time limits' };

/** A league's playing-time limits (COMSAC 5d, 5e, 6b). Null in a profile without them (high school). */
export interface PlayingTime {
  /** The tier for a number of players here today; `extenuating` = explained to the opposing coach (8-10 players). */
  tierFor(players: number, extenuating: boolean): Tier;
  /** Rosters this small or smaller offer the "extenuating circumstances" checkbox in setup. */
  extenuatingMax: number;
  /** An injury takes the player off the roster from the next period, which can relax the limits. */
  injuryRelief: boolean;
  /** The two periods a player may not both play when `p1NotP3` holds. */
  notBoth: readonly [number, number];
}

export interface TimeoutRules {
  /** Time-outs for regulation (boxes 1 .. regulation). */
  regulation: number;
  /** Extra time-outs for each overtime period (shaded boxes, usable only in overtime). Unused regulation ones carry over. */
  perOvertime: number;
  /**
   * Full and short time-outs, when the league has both (MHSAA: three 60-second and two 30-second, plus one
   * 60-second in each overtime). Null when time-outs aren't split (COMSAC). Not used by the screens yet.
   */
  lengths: { long: number; short: number; longSeconds: number; shortSeconds: number } | null;
}

export interface RunningClockRule {
  /** The clock runs once the lead reaches this many points... */
  lead: number;
  /** ...in this period or later (0 = any time). */
  fromPeriod: number;
  /** It stops again when the lead drops below this; null = it keeps running once started. */
  stopsBelow: number | null;
  /** Where the rule comes from, shown on the badge, e.g. "COMSAC 6f". */
  source: string;
}

export interface RuleProfile {
  key: RulesKey;
  /** Short name for screens, e.g. "COMSAC 2026-27". */
  name: string;
  /** What a period is called in sentences: "the 3rd period". */
  periodWord: 'period' | 'quarter';
  /** Minutes in each regulation period; its length is the number of regulation periods. */
  periodMinutes: readonly number[];
  /** The last period of the first half (counted from 0): halftime comes after it. */
  halftimeAfter: number;
  overtime: {
    minutes: number;
    /** Overtime columns kept on the sheet and in the stats; the last holds any later overtime too. */
    slots: number;
    /** Team fouls carry over from the last regulation period into overtime (MHSAA) instead of starting at 0 (COMSAC 6e). */
    foulsCarryOver: boolean;
  };
  /** Short labels for every period column, regulation then overtime: "1st" ... "OT". */
  labels: readonly string[];
  timeouts: TimeoutRules;
  /** Running clock (COMSAC 6f), or null for none. */
  runningClock: RunningClockRule | null;
  /** No backcourt press in the second half with this lead or more (COMSAC 6c), or null. */
  noPress: { lead: number; source: string } | null;
  playingTime: PlayingTime | null;
  /** Which printed book and filled-in sheet layout the game uses. */
  book: 'middle-school' | 'high-school';
}

/** COMSAC basketball, 2026-27 (project file "COMSAC Basketball rules 26-27.pdf"). */
export const COMSAC: RuleProfile = {
  key: 'comsac-26-27',
  name: 'COMSAC 2026-27',
  periodWord: 'period',
  periodMinutes: [4, 4, 4, 6, 6],
  halftimeAfter: 2,
  overtime: { minutes: 3, slots: 1, foulsCarryOver: false },
  labels: ['1st', '2nd', '3rd', '4th', '5th', 'OT'],
  timeouts: { regulation: 4, perOvertime: 1, lengths: null },
  runningClock: { lead: 20, fromPeriod: 0, stopsBelow: 20, source: 'COMSAC 6f' },
  noPress: { lead: 15, source: 'COMSAC 6c' },
  playingTime: {
    tierFor(players, extenuating) {
      if (players >= 15) return { key: '15+', firstHalf: 1, game: 3, p1NotP3: true, label: '15+ players: 1 first-half period, 3 in the game' };
      if (players >= 11) return { key: '11-14', firstHalf: 2, game: 3, p1NotP3: true, label: '11-14 players: 2 first-half periods, 3 in the game, no 1st-period player in the 3rd' };
      return {
        key: '8-10', firstHalf: 2, game: 4, p1NotP3: !extenuating,
        label: `${players < 8 ? 'Under 8 players (8-10 limits)' : '8-10 players'}: 2 first-half periods, 4 in the game${extenuating ? ' (extenuating: 1st-period players may play the 3rd)' : ', no 1st-period player in the 3rd'}`,
      };
    },
    extenuatingMax: 10,
    injuryRelief: true,
    notBoth: [0, 2],
  },
  book: 'middle-school',
};

/**
 * MHSAA varsity basketball, 2026-27: four 8:00 quarters, 4:00 overtimes added with "+" as needed (up to 4 kept
 * apart; paper and PDF use one OT column), three 60-second + two 30-second time-outs and one 60-second per overtime, team fouls
 * carrying from the 4th quarter into overtime, running clock from a 40-point lead after halftime (stays on; verify
 * the 2026-27 handbook), no playing-time rules, no no-press rule.
 */
export const MHSAA: RuleProfile = {
  key: 'mhsaa-26-27',
  name: 'MHSAA varsity 2026-27',
  periodWord: 'quarter',
  periodMinutes: [8, 8, 8, 8],
  halftimeAfter: 1,
  overtime: { minutes: 4, slots: 4, foulsCarryOver: true },
  labels: ['1st', '2nd', '3rd', '4th', 'OT1', 'OT2', 'OT3', 'OT4'],
  timeouts: { regulation: 5, perOvertime: 1, lengths: { long: 3, short: 2, longSeconds: 60, shortSeconds: 30 } },
  runningClock: { lead: 40, fromPeriod: 2, stopsBelow: null, source: 'MHSAA' },
  noPress: null,
  playingTime: null,
  book: 'high-school',
};

const PROFILES: Record<RulesKey, RuleProfile> = { 'comsac-26-27': COMSAC, 'mhsaa-26-27': MHSAA };

/** The rules every game without a key is read under. */
export const DEFAULT_RULES: RulesKey = COMSAC.key;

export const isRulesKey = (v: unknown): v is RulesKey => typeof v === 'string' && Object.hasOwn(PROFILES, v);

/** The profile for a rules key; a missing or unknown key reads as COMSAC. */
export const rulesFor = (key?: string | null): RuleProfile => (isRulesKey(key) ? PROFILES[key] : COMSAC);

/** The profile of anything that may carry a rules key (a live game, a saved sheet, a website game). */
export const rulesOf = (x?: { rules?: string | null } | null): RuleProfile => rulesFor(x?.rules);

// ------------------------------------------------------------------ periods (counted from 0)

/** Number of regulation periods. */
export const regulation = (r: RuleProfile) => r.periodMinutes.length;
/** Every period column: regulation plus the overtime slots. */
export const maxPeriods = (r: RuleProfile) => regulation(r) + r.overtime.slots;
export const allPeriods = (r: RuleProfile): number[] => Array.from({ length: maxPeriods(r) }, (_, i) => i);
export const regulationPeriods = (r: RuleProfile): number[] => Array.from({ length: regulation(r) }, (_, i) => i);
export const isOvertime = (r: RuleProfile, period: number) => period >= regulation(r);
/** Second half: after halftime, overtime included. */
export const isSecondHalf = (r: RuleProfile, period: number) => period > r.halftimeAfter;
/** Minutes in a period (overtime included). */
export const minutesOf = (r: RuleProfile, period: number) => (isOvertime(r, period) ? r.overtime.minutes : r.periodMinutes[period]);
/** The clock at the start of a period, e.g. "4:00". */
export const fullClock = (r: RuleProfile, period: number) => `${minutesOf(r, period)}:00`;
/** Short label of a period column ("1st", "OT"); a period past the last slot shares the last label. */
export const periodLabel = (r: RuleProfile, period: number) => r.labels[Math.min(period, r.labels.length - 1)];
/** The column a period belongs in: overtimes past the last slot share the last slot. */
export const periodSlot = (r: RuleProfile, period: number) => Math.min(period, maxPeriods(r) - 1);
/** Total time-out boxes on the sheet: regulation plus the overtime ones. */
export const timeoutBoxCount = (r: RuleProfile) => r.timeouts.regulation + r.timeouts.perOvertime * r.overtime.slots;
/** The running score's last number on the book's sheet: 1-90 in the middle-school book, 1-120 in the high-school one. */
export const runningMax = (r: RuleProfile) => (r.book === 'high-school' ? 120 : 90);

// ------------------------------------------------------------------ the tracker counts periods from 1

/** A tracker period (1 = the first period) in sentences: "period 2", "overtime", "OT 2". */
export const trackPeriodName = (r: RuleProfile, p: number) =>
  p <= regulation(r) ? `${r.periodWord} ${p}` : p === regulation(r) + 1 ? 'overtime' : `OT ${p - regulation(r)}`;
/** A tracker period, short: "P2", "OT", "OT2". */
export const trackPeriodShort = (r: RuleProfile, p: number) =>
  p <= regulation(r) ? `${r.periodWord === 'quarter' ? 'Q' : 'P'}${p}` : p === regulation(r) + 1 ? 'OT' : `OT${p - regulation(r)}`;
/** Minutes in a tracker period (1 = the first period). */
export const trackPeriodMinutes = (r: RuleProfile, p: number) => (p >= 1 && p <= regulation(r) ? r.periodMinutes[p - 1] : r.overtime.minutes);
