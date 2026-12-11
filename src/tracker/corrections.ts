// Automatic corrections after the game (Ben, 2026-12-10). The scorebook is the book of record: wherever the tracker's
// scoring disagrees with the submitted scoresheet, the scoresheet wins, and each change is listed as a note. Nothing
// is asked and nothing is saved: the corrections are worked out again whenever the numbers are shown, from the
// tracker's original taps (kept as they were) and the scoresheet, so a better rule here fixes old games too.
// Pure: no React, browser or network code. Players are jersey numbers only.
import { diffs, FIX, pshort, replay, type BookItem, type TEvent, type TrackRecord } from './track.ts';

/** A hold this short or shorter before "his" shot means the wrong number was tapped when he got the ball. */
export const QUICK_MS = 3000;

export type NoteKind = 'catch' | 'pass' | 'shooter' | 'value' | 'removed' | 'added' | 'opp';
export interface Note { per: number; kind: NoteKind; text: string; noSub?: boolean }
export interface Corrected { rec: TrackRecord; notes: Note[] }

/** The scoresheet's points (both teams) from a saved sheet's marks (period 0-5 → 1-6). */
export function bookScoring(marks: readonly { id?: number; side: string; period: number; kind: string; jersey?: string; value?: number; made?: boolean }[]): BookItem[] {
  return marks.flatMap((m, i) => {
    if (m.side !== 'us' && m.side !== 'them') return [];
    const pts = m.kind === 'fg' ? m.value ?? 0 : m.kind === 'ft' && m.made ? 1 : 0;
    return pts ? [{ id: `m${m.id ?? i}`, per: m.period + 1, team: m.side, j: m.jersey ?? null, pts }] : [];
  });
}

/** Events that hand the ball to a named player, and how to rename that player. */
const GAINS: Partial<Record<TEvent['t'], (e: TEvent, j: string) => TEvent>> = {
  pass: (e, j) => ({ ...e, j }) as TEvent,
  miss: (e, j) => ({ ...e, reb: j }) as TEvent,
  def: (e, j) => ({ ...e, j }) as TEvent,
  recover: (e, j) => ({ ...e, j }) as TEvent,
  dbRec: (e, j) => ({ ...e, j }) as TEvent,
  tipWon: (e, j) => ({ ...e, j }) as TEvent,
};
const gainWord: Partial<Record<TEvent['t'], string>> = { pass: 'pass to', miss: 'rebound by', def: 'ball won by', recover: 'loose ball to', dbRec: 'rebound by', tipWon: 'tip won by' };
const what = (v: number) => (v === 1 ? 'free throw' : `${v}`);

/**
 * The tracker's record made to agree with the scoresheet, with a note for each change. Corrections made during the
 * game (fix / keep at the end of a period) are set aside and worked out again here against the final scoresheet.
 */
export function correctRecord(rec: TrackRecord, book: BookItem[]): Corrected {
  const events = rec.events.filter(e => !FIX.has(e.t));
  const base = { roster: rec.roster, us: rec.us, them: rec.them };
  // Who had the ball after each event, and who was on the floor.
  const after = new Map<number, { handler: string | null; active: string[]; before: string | null }>();
  const st = replay({ ...base, events }, [], ({ e, before, st: s }) => after.set(e.id, { handler: s.handler, active: [...s.active], before: before.handler }));
  const notes: Note[] = [];
  const rename = new Map<number, TEvent | null>(); // event id → replacement (null = drop)
  const inserts = new Map<number, TEvent[]>(); // shot event id → events to put just before it
  const tail: TEvent[] = [];
  let nextId = Math.max(0, ...rec.events.map(e => e.id)) + 1;
  const byId = new Map(events.map((e, i) => [e.id, i]));

  /** Our basket `sid` (a field goal) belongs to `j`, not the tracker's shooter. */
  const moveShot = (sid: number, from: string, j: string, per: number, v: number): void => {
    const i = byId.get(sid);
    const shot = i == null ? undefined : events[i];
    const onFloor = after.get(sid)?.active.includes(j) ?? true;
    const tag = `${pshort(per)}: the tracker had #${from} scoring ${v}; the scoresheet has #${j}.`;
    const noSub = onFloor ? '' : ` #${j} wasn't on the floor in the tracker, so a sub was probably missed: minutes and +/- in ${pshort(per)} may be off.`;
    // Find how the shooter got the ball: the latest event before the shot after which the tracker's shooter had it.
    let g = -1;
    if (i != null) for (let k = i - 1; k >= 0; k--) { const a = after.get(events[k].id); if (a?.handler === from && a.before !== from) { g = k; break; } if (events[k].t === 'end') break; }
    const gain = g >= 0 ? events[g] : undefined;
    const hold = gain?.at && shot?.at ? shot.at - gain.at : null;
    const rn = gain ? GAINS[gain.t] : undefined;
    if (gain && rn && hold != null && hold <= QUICK_MS) {
      // Caught and shot at once: the wrong number was tapped when he got the ball.
      const passer = gain.t === 'pass' ? after.get(gain.id)?.before ?? null : null;
      if (passer === j) {
        rename.set(gain.id, null);
        notes.push({ per, kind: 'catch', noSub: !onFloor, text: `${tag} The pass #${j} → #${from} just before the shot probably wasn't one: #${j} keeps the ball.${noSub}` });
      } else {
        rename.set(gain.id, rn(gain, j));
        notes.push({ per, kind: 'catch', noSub: !onFloor, text: `${tag} The ${gainWord[gain.t]} #${from} ${(hold / 1000).toFixed(1)} s before the shot was probably #${j}: #${j} gets that touch${passer ? `; the assist stays with #${passer}` : ''}.${noSub}` });
      }
      return;
    }
    // Held it a while (or no times): a pass to the scorer probably wasn't tapped. Add it halfway; the assist counts.
    const mid = gain?.at && shot?.at ? Math.round((gain.at + shot.at) / 2) : undefined;
    const pass = { id: nextId++, t: 'pass', j, ...(mid ? { at: mid } : {}) } as TEvent;
    inserts.set(sid, [...(inserts.get(sid) ?? []), pass]);
    notes.push({ per, kind: 'pass', noSub: !onFloor, text: `${tag} #${from} had the ball${hold != null ? ` ${(hold / 1000).toFixed(1)} s` : ''} before the shot, so a pass #${from} → #${j} probably wasn't tapped: added${mid ? ' halfway, the time split between them' : ''}, with the assist to #${from}.${noSub}` });
  };
  const fix = (e: Record<string, unknown>) => tail.push({ id: nextId++, ...e } as TEvent);

  const ds = diffs({ ...st, keeps: new Set() }, book);
  // Baskets each side has alone in the same period (both field goals): the same basket, different shooter and value.
  const lone = ds.filter(d => d.type === 'trackerOnly' && d.t.v > 1);
  const bookLone = ds.filter(d => d.type === 'bookOnly' && d.b.pts > 1);
  const paired = new Set<string>();
  for (const t of lone) {
    if (t.type !== 'trackerOnly') continue;
    const b = bookLone.find(x => x.type === 'bookOnly' && x.per === t.per && !paired.has(x.key));
    if (!b || b.type !== 'bookOnly') continue;
    paired.add(t.key); paired.add(b.key);
    if (b.b.j && b.b.j !== t.t.j) moveShot(t.t.id, t.t.j, b.b.j, t.per, t.t.v);
    fix({ t: 'fixValue', sid: t.t.id, v: b.b.pts });
    notes.push({ per: t.per, kind: 'value', text: `${pshort(t.per)}: #${b.b.j ?? t.t.j}'s basket was a ${b.b.pts} in the scoresheet, not a ${t.t.v}.` });
  }
  for (const d of ds) {
    if (paired.has(d.key)) continue;
    switch (d.type) {
      case 'value':
        fix({ t: 'fixValue', sid: d.t.id, v: d.b.pts });
        notes.push({ per: d.per, kind: 'value', text: `${pshort(d.per)}: #${d.t.j}'s basket was a ${d.b.pts} in the scoresheet, not a ${d.t.v}.` });
        break;
      case 'shooter':
        if (d.t.v > 1 && d.b.j) moveShot(d.t.id, d.t.j, d.b.j, d.per, d.t.v);
        else {
          fix({ t: 'fixShooter', sid: d.t.id, j: d.b.j ?? '' });
          notes.push({ per: d.per, kind: 'shooter', text: `${pshort(d.per)}: the tracker had #${d.t.j} making a ${what(d.t.v)}; the scoresheet has #${d.b.j}.` });
        }
        break;
      case 'trackerOnly':
        fix({ t: 'void', sid: d.t.id });
        notes.push({ per: d.per, kind: 'removed', text: `${pshort(d.per)}: removed #${d.t.j}'s ${d.t.v === 1 ? 'free throw' : `${d.t.v}-pointer`}; it isn't in the scoresheet.` });
        break;
      case 'bookOnly':
        fix({ t: 'addBasket', per: d.per, j: d.b.j ?? '', v: d.b.pts });
        notes.push({ per: d.per, kind: 'added', text: `${pshort(d.per)}: added #${d.b.j}'s ${d.b.pts === 1 ? 'free throw' : `${d.b.pts}-pointer`} from the scoresheet; the tracker missed it.` });
        break;
      case 'opp':
        fix({ t: 'oppAdj', per: d.per, pts: d.d });
        notes.push({ per: d.per, kind: 'opp', text: `${pshort(d.per)}: their points ${d.d > 0 ? '+' : ''}${d.d} to match the scoresheet.` });
        break;
    }
  }
  if (!notes.length) return { rec: { ...rec, events }, notes };
  const out: TEvent[] = [];
  for (const e of events) {
    out.push(...(inserts.get(e.id) ?? []));
    const r = rename.has(e.id) ? rename.get(e.id) : e;
    if (r) out.push(r);
  }
  out.push(...tail);
  notes.sort((a, b) => a.per - b.per);
  return { rec: { ...rec, events: out }, notes };
}
