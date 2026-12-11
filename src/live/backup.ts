/**
 * Backups of live games in progress (Ben, 2026-12-11): every 2 minutes, and at each period change and time-out, the
 * laptop sends a copy to the website, so a broken laptop doesn't lose the game. Pure functions only (the sending is in
 * `src/data/backup.ts`, the timing in the live page).
 *
 * Numbers only, like a submitted game: the copy is the saved sheet record (jersey numbers, plus coach, scorer and
 * timer) and the game's state (period, possession step, warnings dealt with, absent players by number, POB letter
 * choice, our team's name and colors). Player names stay on the laptop; restoring on another laptop fills them in
 * from that laptop's saved team where the number matches.
 */
import type { Level, LiveGame, OurTeam, Program, RosterEntry, Side, TeamIdBy } from './game.ts';
import { fromSheetRecord, parseSheetRecord, toSheetRecord, type SheetRecord } from './game.ts';
import { PRACTICE_THEM, PRACTICE_US } from './samples.ts';

/** How often a game in progress is backed up when nothing forces it sooner. */
export const BACKUP_EVERY_MS = 2 * 60 * 1000;

export interface BackupState {
  v: 1;
  date: string;
  site: 'home' | 'away';
  createdAt: string;
  period: number;
  jumpPending?: boolean;
  acked?: string[];
  teamWords?: Partial<Record<'color' | 'mascot', Record<Side, string>>>;
  teamIdBy?: TeamIdBy;
  extenuating?: Partial<Record<Side, boolean>>;
  /** Jersey numbers marked not here today. */
  absent?: Record<Side, string[]>;
  ourTeam?: { id: string; name: string; season?: string; program?: Program; level?: Level };
  ourColors?: { home: string; away: string };
  /** Overtime columns opened with "+" (rules with several overtimes). */
  overtimes?: number;
}

export interface Backup { id: string; sheet: SheetRecord; state: BackupState }

/** Practice games, the warnings demo and past games (copied from paper afterwards) aren't backed up. */
export const backsUp = (g: LiveGame): boolean =>
  !g.demo && !g.past && !(g.usName === PRACTICE_US && g.themName === PRACTICE_THEM);

const text = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : '');
const pair = (v: Record<Side, string> | undefined, max: number) => (v ? { us: text(v.us, max), them: text(v.them, max) } : undefined);

/** The copy sent to the website, or null for a game that isn't backed up. */
export function backupOf(g: LiveGame): Backup | null {
  if (!backsUp(g)) return null;
  const absent = { us: g.rosters.us.filter(r => r.absent).map(r => r.jersey), them: g.rosters.them.filter(r => r.absent).map(r => r.jersey) };
  const words: BackupState['teamWords'] = {};
  if (g.teamWords?.mascot) words.mascot = pair(g.teamWords.mascot, 40);
  if (g.teamWords?.color) words.color = pair(g.teamWords.color, 40);
  const state: BackupState = {
    v: 1, date: g.date, site: g.site, createdAt: g.createdAt, period: g.period,
    ...(g.jumpPending ? { jumpPending: true } : {}),
    ...(g.acked?.length ? { acked: g.acked.filter(k => ACK.test(k)).slice(0, 300) } : {}),
    ...(Object.keys(words).length ? { teamWords: words } : {}),
    ...(g.teamIdBy ? { teamIdBy: g.teamIdBy } : {}),
    ...(g.extenuating && (g.extenuating.us || g.extenuating.them) ? { extenuating: { ...(g.extenuating.us ? { us: true } : {}), ...(g.extenuating.them ? { them: true } : {}) } } : {}),
    ...(absent.us.length || absent.them.length ? { absent } : {}),
    ...(g.ourTeam ? { ourTeam: {
      id: text(g.ourTeam.id, 64), name: text(g.ourTeam.name, 100),
      ...(g.ourTeam.season ? { season: text(g.ourTeam.season, 10) } : {}),
      ...(g.ourTeam.program ? { program: g.ourTeam.program } : {}),
      ...(g.ourTeam.level ? { level: g.ourTeam.level } : {}),
    } } : {}),
    ...(g.ourColors ? { ourColors: { home: text(g.ourColors.home, 40), away: text(g.ourColors.away, 40) } } : {}),
    ...(g.overtimes && g.overtimes > 1 ? { overtimes: Math.min(g.overtimes, 9) } : {}),
  };
  // Injury marks stay on the laptop, as for a submitted game.
  const sheet = toSheetRecord(g);
  return { id: g.id, sheet: { ...sheet, marks: sheet.marks.filter(m => m.kind !== 'injury') }, state };
}

/** Acknowledged-warning keys look like "bonus:us:2" or "illegal:them:12:3": lower-case words and numbers only. */
const ACK = /^[a-z]+(:[a-z0-9]+){0,4}$/;

/**
 * A game rebuilt from a backup, for continuing on this laptop. Names come from `team` (this laptop's saved team with
 * the backup's team id) where the jersey matches; the opponent's names are not kept anywhere, so they come back blank.
 */
export function restoreFrom(b: { id: string; sheet: unknown; state: unknown }, team?: OurTeam | null): LiveGame | null {
  const sheet = parseSheetRecord(b.sheet);
  const s = b.state as Partial<BackupState> | null;
  if (!sheet || !s || typeof s !== 'object' || s.v !== 1) return null;
  const site = s.site === 'away' ? 'away' : 'home';
  const date = typeof s.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s.date) ? s.date : '';
  const g = fromSheetRecord(sheet, { id: b.id, date, site });
  const names = new Map((team?.roster ?? []).filter(r => r.name).map(r => [r.jersey, r.name]));
  const absent = (side: Side) => new Set(Array.isArray(s.absent?.[side]) ? s.absent![side] : []);
  const roster = (side: Side, list: RosterEntry[]) => list.map(r => ({
    ...r, name: side === 'us' ? names.get(r.jersey) ?? '' : '', ...(absent(side).has(r.jersey) ? { absent: true } : {}),
  }));
  const period = Number.isInteger(s.period) && (s.period as number) >= 0 && (s.period as number) < 20 ? s.period as number : 0;
  return {
    ...g,
    createdAt: typeof s.createdAt === 'string' ? s.createdAt : new Date().toISOString(),
    period,
    rosters: { us: roster('us', g.rosters.us), them: roster('them', g.rosters.them) },
    ...(s.jumpPending === true ? { jumpPending: true } : {}),
    ...(Array.isArray(s.acked) ? { acked: s.acked.filter((k): k is string => typeof k === 'string' && ACK.test(k)) } : {}),
    ...(s.teamWords ? { teamWords: s.teamWords } : {}),
    ...(s.teamIdBy ? { teamIdBy: s.teamIdBy } : {}),
    ...(s.extenuating ? { extenuating: s.extenuating } : {}),
    ...(s.ourTeam ? { ourTeam: s.ourTeam } : {}),
    ...(s.ourColors ? { ourColors: s.ourColors } : {}),
    ...(Number.isInteger(s.overtimes) && (s.overtimes as number) > 1 ? { overtimes: s.overtimes } : {}),
  };
}

/**
 * Whether to send a backup now: never when nothing changed since the last one; at once after a period change or a
 * new time-out; otherwise once BACKUP_EVERY_MS has passed since the last one.
 */
export function backupDue(payload: string, last: { payload: string; at: number; period: number; timeouts: number } | null, g: LiveGame, now: number): boolean {
  if (!last) return true;
  if (payload === last.payload) return false;
  if (g.period !== last.period) return true;
  if (g.marks.filter(m => m.kind === 'timeout').length > last.timeouts) return true;
  return now - last.at >= BACKUP_EVERY_MS;
}
