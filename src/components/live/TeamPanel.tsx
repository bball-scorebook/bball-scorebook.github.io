import { useCallback, useEffect, useState } from 'react';
import { TimeoutDialog } from './Possession.tsx';
import { disqualified, eligibility, foulCount, violations } from '../../live/rules.ts';
import type { LiveGame, Mark, Period, Side } from '../../live/game.ts';
import * as G from '../../live/game.ts';
import {
  COACH_TECHS, MAX_PERSONAL, MAX_TECHS, bonusFouls, canTakeTimeout, inBonusAgainst, lineFor, marksFor, timeoutBoxes,
} from '../../live/game.ts';
import { BONUS_FOUL, TEAM_FOUL_BOXES } from '../../stats/types.ts';
import { isOvertime, periodSlot, regulation, regulationPeriods } from '../../rules/profiles.ts';

export interface PanelActions {
  addFieldGoal: (side: Side, jersey: string) => void;
  cycleFieldGoal: (id: number) => void;
  addFreeThrow: (side: Side, jersey: string) => void;
  cycleFreeThrow: (id: number) => void;
  addFoul: (side: Side, jersey: string) => void;
  addTech: (side: Side, jersey: string) => void;
  togglePlayed: (side: Side, jersey: string) => void;
  addTimeout: (side: Side, clock: string, len?: 60 | 30) => void;
  toggleInjured: (side: Side, jersey: string) => void;
  addCoachTech: (side: Side) => void;
  removeMark: (id: number) => void;
}

function Boxes({ marks, max, onAdd, onRemove, label, shadeLast, P }: {
  marks: Mark[]; max: number; onAdd: () => void; onRemove: (id: number) => void; label: string; shadeLast?: boolean;
  /** A period's label under the game's rules. */
  P: (p: Period) => string;
}) {
  return (
    <div className="flex gap-0.5">
      {Array.from({ length: max }, (_, i) => {
        const m = marks[i];
        const isNext = i === marks.length;
        const shaded = shadeLast && i === max - 1;
        return m ? (
          <button key={i} type="button" title={`${label} ${i + 1} (${P(m.period)}). Click to remove.`} onClick={() => onRemove(m.id)}
            className="h-7 w-6 rounded border border-zinc-800 bg-zinc-800 text-[10px] font-bold text-white hover:bg-red-700">
            {P(m.period).replace(/(st|nd|rd|th)$/, '')}
          </button>
        ) : (
          <button key={i} type="button" disabled={!isNext} title={isNext ? `Add ${label.toLowerCase()} ${i + 1}` : undefined} onClick={onAdd}
            className={`h-7 w-6 rounded border text-[10px] ${shaded ? 'border-zinc-500 bg-zinc-200' : 'border-zinc-300 bg-white'} ${isNext ? 'hover:border-accent hover:bg-accent-soft' : 'opacity-60'}`}>
            {shaded ? 'OT' : ''}
          </button>
        );
      })}
    </div>
  );
}

/** PROTOTYPE: the two time-out layouts Ben is choosing between; the choice is kept on this device. */
type Layout = 'A' | 'B';
const LAYOUT_KEY = 'scorebook-hs-timeout-layout';
const readLayout = (): Layout => { try { return localStorage.getItem(LAYOUT_KEY) === 'A' ? 'A' : 'B'; } catch { return 'B'; } };

/**
 * Time-outs under split rules (high school): 60-second and 30-second boxes plus one 60-second box per overtime.
 * The box clicked gives the length. Layout A: labeled groups; layout B: one row of boxes printed 60 or 30.
 */
function LenTimeouts({ g, side, P, onAsk, onRemove }: { g: LiveGame; side: Side; P: (p: Period) => string; onAsk: (len: 60 | 30) => void; onRemove: (id: number) => void }) {
  const [layout, setLayoutState] = useState<Layout>(readLayout);
  const setLayout = (l: Layout) => { setLayoutState(l); try { localStorage.setItem(LAYOUT_KEY, l); } catch { /* this visit only */ } window.dispatchEvent(new Event('hs-layout')); };
  useEffect(() => { const on = () => setLayoutState(readLayout()); window.addEventListener('hs-layout', on); return () => window.removeEventListener('hs-layout', on); }, []);
  const boxes = G.lenTimeoutBoxes(g, side);
  const reg = G.regulationOf(g), otNow = g.period >= reg ? g.period - reg : null;
  const none60 = !G.canTakeTimeoutLen(g, side, 60), none30 = !G.canTakeTimeoutLen(g, side, 30);
  const box = (b: G.LenBox, i: number, wide: boolean) => {
    const usable = b.ot === null || (otNow !== null && b.ot <= otNow);
    const label = b.ot === null ? String(b.len) : `OT${G.overtimesShown(g) > 1 ? b.ot + 1 : ''} 60`;
    const size = wide ? 'h-9 w-10' : 'h-7 w-7';
    if (b.mark) {
      const m = b.mark;
      return (
        <button key={i} type="button" title={`${m.len ?? 60}-second time-out (${P(m.period)}${m.clock ? `, ${m.clock} left` : ''}). Click to remove.`} onClick={() => onRemove(m.id)}
          className={`${size} flex flex-col items-center justify-center rounded border border-zinc-800 bg-zinc-800 text-[10px] font-bold leading-tight text-white hover:bg-red-700`}>
          {wide && <span className="text-[9px] font-medium opacity-80">{m.len ?? 60}</span>}
          <span>{P(m.period).replace(/(st|nd|rd|th)$/, '')}</span>
        </button>
      );
    }
    return (
      <button key={i} type="button" disabled={!usable} onClick={() => onAsk(b.len)}
        title={b.ot !== null && !usable ? 'Overtime only' : `Add a ${b.len}-second time-out`}
        className={`${size} relative rounded border text-[9px] font-semibold text-zinc-500 ${b.ot !== null ? 'border-zinc-500 bg-zinc-200' : 'border-zinc-300 bg-white'} enabled:hover:border-accent enabled:hover:bg-accent-soft disabled:opacity-60`}>
        {wide ? <span className="absolute left-1 top-0.5">{label}</span> : b.ot !== null ? 'OT' : ''}
      </button>
    );
  };
  const groups: [string, G.LenBox[], number][] = [
    ['60-sec', boxes.filter(b => b.ot === null && b.len === 60), 0],
    ['30-sec', boxes.filter(b => b.ot === null && b.len === 30), 10],
    ['OT', boxes.filter(b => b.ot !== null), 20],
  ];
  return (
    <div>
      <div className="mb-0.5 flex items-center gap-1.5 text-[11px] font-semibold uppercase text-zinc-500">Time-outs
        {none60 && none30 && <span className="rounded bg-red-600 px-1.5 py-0.5 text-[10px] font-extrabold text-white">None left</span>}
        {!(none60 && none30) && (none60 || none30) && <span className="rounded bg-amber-200 px-1.5 py-0.5 text-[10px] font-extrabold normal-case text-amber-900">No {none60 ? '60s' : '30s'} left</span>}
        <span className="ml-1 inline-flex overflow-hidden rounded border border-dashed border-accent text-[10px] normal-case" title="Prototype: switch layouts">
          {(['A', 'B'] as Layout[]).map(l => <button key={l} type="button" onClick={() => setLayout(l)} className={`px-1.5 ${layout === l ? 'bg-accent text-white' : 'bg-white text-accent'}`}>{l}</button>)}
        </span>
      </div>
      {layout === 'A' ? (
        <div className="flex gap-2">
          {groups.map(([lab, bs, off]) => (
            <div key={lab}>
              <div className="mb-0.5 text-center text-[9px] font-semibold uppercase text-zinc-500">{lab}</div>
              <div className="flex gap-0.5">{bs.map((b, k) => box(b, off + k, false))}</div>
            </div>
          ))}
        </div>
      ) : (
        <div className="flex gap-0.5">
          {groups.map(([lab, bs, off]) => <div key={lab} className="flex gap-0.5 pr-1">{bs.map((b, k) => box(b, off + k, true))}</div>)}
        </div>
      )}
    </div>
  );
}

export function TeamPanel({ g, side, act }: { g: LiveGame; side: Side; act: PanelActions }) {
  const name = side === 'us' ? (g.usName || 'Our team') : (g.themName || 'Opponent');
  const rules = G.rulesOfGame(g);
  const P = (p: Period) => G.periodName(g, p);
  // Time-out boxes usable now: the regulation ones, plus each overtime's box(es) up to the current overtime.
  const usableTimeouts = isOvertime(rules, g.period)
    ? rules.timeouts.regulation + (periodSlot(rules, g.period) - regulation(rules) + 1) * rules.timeouts.perOvertime
    : rules.timeouts.regulation;
  const tf = bonusFouls(g, side, g.period);
  const bonus = inBonusAgainst(g, side);
  const timeouts = timeoutBoxes(g, side);
  const canTimeout = canTakeTimeout(g, side);
  const coach = g.marks.filter(m => m.kind === 'coachTech' && m.side === side);
  const illegalSet = new Set(violations(g, side).map(v => v.jersey));
  const [askClock, setAskClock] = useState(false);
  const [askLen, setAskLen] = useState<60 | 30 | undefined>(undefined);
  const closeClock = useCallback(() => setAskClock(false), []);

  return (
    <section aria-label={name} className="rounded-xl border border-zinc-200 bg-white">
      {askClock && <TimeoutDialog g={g} team={askLen ? `${name} (${askLen}-second)` : name} onCancel={() => { setAskLen(undefined); closeClock(); }}
        onRecord={clock => { act.addTimeout(side, clock, askLen); setAskClock(false); setAskLen(undefined); }} />}
      {/* Fixed grid: every item keeps its place for both teams, and the bonus
          message has its own reserved slot under the 5th team-foul box, so
          nothing shifts when it appears. */}
      <header className="grid grid-cols-[minmax(0,10rem)_auto_auto] items-start justify-start gap-x-5 gap-y-1 border-b border-zinc-100 px-3 py-2">
        <h2 className="col-start-1 row-start-1 self-center truncate text-lg font-bold" title={name}>{name}</h2>
        <div className="col-start-2 row-start-1" aria-label={`Team fouls this period: ${tf}`}>
          <div className="mb-0.5 text-[11px] font-semibold uppercase text-zinc-500">Team fouls · {P(g.period)}</div>
          <div className="flex gap-0.5">
            {Array.from({ length: TEAM_FOUL_BOXES }, (_, i) => (
              <span key={i} className={`num flex h-5 w-4 items-center justify-center rounded-sm border text-[9px] ${i < tf ? 'border-zinc-800 bg-zinc-800 text-white' : 'border-zinc-300 text-zinc-400'} ${i === BONUS_FOUL - 1 ? 'ring-2 ring-zinc-800' : ''}`}>{i + 1}</span>
            ))}
          </div>
        </div>
        {rules.timeouts.lengths ? (
          <div className="col-start-3 row-start-1">
            <LenTimeouts g={g} side={side} P={P} onAsk={len => { setAskLen(len); setAskClock(true); }} onRemove={act.removeMark} />
          </div>
        ) : <div className="col-start-3 row-start-1">
          <div className="mb-0.5 flex items-center gap-1.5 text-[11px] font-semibold uppercase text-zinc-500">Time-outs
            {!canTimeout && <span className="rounded bg-red-600 px-1.5 py-0.5 text-[10px] font-extrabold text-white">None left</span>}</div>
          <div className="flex gap-0.5">
            {timeouts.map((m, i) => {
              const ot = i >= rules.timeouts.regulation;
              return m ? (
                <button key={i} type="button" title={`Time-out (${P(m.period)}${m.clock ? `, ${m.clock} left` : ''}). Click to remove.`} onClick={() => act.removeMark(m.id)}
                  className="h-7 w-6 rounded border border-zinc-800 bg-zinc-800 text-[10px] font-bold text-white hover:bg-red-700">{P(m.period).replace(/(st|nd|rd|th)$/, '')}</button>
              ) : (
                <button key={i} type="button" disabled={!canTimeout || (ot && i >= usableTimeouts)} onClick={() => setAskClock(true)}
                  title={ot ? 'Overtime only' : canTimeout ? `Add time-out ${i + 1}` : undefined}
                  className={`h-7 w-6 rounded border text-[10px] ${ot ? 'border-zinc-500 bg-zinc-200' : 'border-zinc-300 bg-white'} enabled:hover:border-accent enabled:hover:bg-accent-soft disabled:opacity-60`}>{ot ? 'OT' : ''}</button>
              );
            })}
          </div>
        </div>}
        <div className="col-start-1 row-start-2 flex items-center gap-1.5">
          <span className="text-[11px] font-semibold uppercase text-zinc-500">Coach T</span>
          <Boxes marks={coach} max={COACH_TECHS} label="Coach technical" onAdd={() => act.addCoachTech(side)} onRemove={act.removeMark} P={P} />
        </div>
        {/* 4 boxes x (1rem + 0.125rem gap) = 4.5rem: the message starts under box 5. */}
        {/* Positioned out of the layout so the message can never widen the column. */}
        <div className="relative col-start-2 row-start-2 h-7" aria-live="polite">
          {bonus && <span className="absolute left-[4.5rem] top-0 whitespace-nowrap rounded bg-orange-100 px-1.5 py-0.5 text-xs font-bold text-orange-900">↑ Other team shoots 2</span>}
        </div>
      </header>

      {g.rosters[side].length === 0 ? (
        <p className="p-4 text-sm text-zinc-600">No players yet. Use "Edit setup" to add jersey numbers.</p>
      ) : (
        <table className="num w-full text-sm">
          <thead className="text-[11px] uppercase tracking-wide text-zinc-500">
            <tr className="border-b border-zinc-100">
              <th className="px-2 py-1.5 text-left">No.</th>
              <th className="px-1 py-1.5 text-left" title="Periods played; click to mark this period">Played</th>
              <th className="px-1 py-1.5 text-left">Fouls</th>
              <th className="px-1 py-1.5 text-left" title="Technical fouls">T</th>
              <th className="bg-accent-soft/60 px-1 py-1.5 text-left">{P(g.period)} period</th>
              <th className="px-1 py-1.5 text-right">2s</th>
              <th className="px-1 py-1.5 text-right">3s</th>
              <th className="px-1 py-1.5 text-right">FT</th>
              <th className="px-2 py-1.5 text-right">PTS</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-100">
            {G.present(g, side).map(r => {
              const line = lineFor(g, side, r.jersey);
              const dq = disqualified(g, side, r.jersey);
              const injured = g.marks.some(m => m.kind === 'injury' && m.side === side && m.jersey === r.jersey);
              const fouls = foulCount(g, side, r.jersey);
              const illegal = illegalSet.has(r.jersey);
              const elig = eligibility(g, side, r.jersey);
              const ms = marksFor(g, side, r.jersey);
              const here = ms.filter(m => m.period === g.period);
              const fgs = here.filter((m): m is Extract<Mark, { kind: 'fg' }> => m.kind === 'fg');
              const fts = here.filter((m): m is Extract<Mark, { kind: 'ft' }> => m.kind === 'ft');
              const playedNow = line.playedIn.includes(g.period);
              const rowTone = dq ? 'bg-red-50 text-zinc-500' : injured ? 'bg-zinc-100 text-zinc-500' : fouls === MAX_PERSONAL - 1 ? 'bg-amber-50' : '';
              return (
                <tr key={r.jersey} className={`${rowTone} ${illegal ? 'outline outline-2 -outline-offset-2 outline-red-600' : ''}`}>
                  <th scope="row" className="px-2 py-1 text-left align-middle">
                    <div className={`text-base font-bold leading-tight ${dq ? 'line-through decoration-red-600 decoration-2' : ''}`}>#{r.jersey}</div>
                    {r.name && <div className="max-w-[6.5rem] truncate text-[11px] font-normal text-zinc-500">{r.name}</div>}
                    {dq && <div className="mt-0.5 inline-block rounded bg-red-600 px-1 text-[10px] font-extrabold uppercase text-white">{dq.why}</div>}
                    {!dq && fouls === MAX_PERSONAL - 1 && <div className="mt-0.5 inline-block rounded bg-amber-400 px-1 text-[10px] font-extrabold uppercase text-amber-950">{fouls} fouls</div>}
                    {illegal && <div className="mt-0.5 inline-block rounded bg-red-600 px-1 text-[10px] font-extrabold uppercase text-white">Illegal</div>}
                    <button type="button" onClick={() => { if (injured || window.confirm(`Mark #${r.jersey} injured? They leave the roster from the next period on.`)) act.toggleInjured(side, r.jersey); }}
                      className={`mt-0.5 block text-[10px] ${injured ? 'rounded bg-zinc-600 px-1 font-extrabold uppercase text-white' : 'text-zinc-400 underline hover:text-zinc-700'}`}
                      title={injured ? 'Injured: off the roster from the next period. Click to undo.' : 'Mark injured'}>{injured ? 'Injured' : 'injured?'}</button>
                  </th>
                  <td className="px-1 py-1 align-middle">
                    <button type="button" onClick={() => act.togglePlayed(side, r.jersey)} aria-pressed={playedNow}
                      title={playedNow ? `Played in the ${P(g.period)}. Click to unmark.` : `Mark as played in the ${P(g.period)}`}
                      className="flex gap-0.5 rounded p-0.5 hover:bg-zinc-100">
                      {regulationPeriods(rules).map(p => (
                        <span key={p} className={`flex h-5 w-4 items-center justify-center rounded-sm border text-[9px] ${line.playedIn.includes(p) ? 'border-zinc-800 bg-zinc-800 text-white' : 'border-zinc-300 text-zinc-400'} ${p === g.period ? 'ring-2 ring-accent' : ''}`}>{p + 1}</span>
                      ))}
                    </button>
                    {!playedNow && !elig.ok && (
                      <div className="mt-0.5 max-w-[7.5rem] text-[10px] font-bold leading-tight text-red-700" title={`Not allowed in the ${P(g.period)}: ${elig.reason}`}>✕ Not eligible: {elig.reason}</div>
                    )}
                  </td>
                  <td className="px-1 py-1 align-middle">
                    <Boxes marks={ms.filter(m => m.kind === 'foul')} max={MAX_PERSONAL} label="Foul" onAdd={() => act.addFoul(side, r.jersey)} onRemove={act.removeMark} P={P} />
                  </td>
                  <td className="px-1 py-1 align-middle">
                    <Boxes marks={ms.filter(m => m.kind === 'tech')} max={MAX_TECHS} label="Technical" onAdd={() => act.addTech(side, r.jersey)} onRemove={act.removeMark} P={P} />
                  </td>
                  <td className="bg-accent-soft/30 px-1 py-1 align-middle">
                    <div className="w-40 overflow-hidden rounded border border-zinc-300 bg-white">
                      <div role="button" tabIndex={0} aria-label={`#${r.jersey}: add a 2`}
                        onClick={() => act.addFieldGoal(side, r.jersey)}
                        onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); act.addFieldGoal(side, r.jersey); } }}
                        className="flex min-h-7 cursor-pointer flex-wrap items-center gap-1 px-1 py-0.5 hover:bg-orange-50">
                        {fgs.map(m => (
                          <button key={m.id} type="button" title="Click: 2 → 3 → remove"
                            onClick={e => { e.stopPropagation(); act.cycleFieldGoal(m.id); }}
                            className={`h-6 min-w-6 rounded px-1 text-sm font-bold ${m.value === 3 ? 'bg-accent text-white' : 'bg-zinc-800 text-white'}`}>{m.value}</button>
                        ))}
                        {fgs.length === 0 && <span className="text-[10px] text-zinc-400">click: basket</span>}
                      </div>
                      <div className="border-t border-dashed border-zinc-400" />
                      <div role="button" tabIndex={0} aria-label={`#${r.jersey}: add a free throw`}
                        onClick={() => act.addFreeThrow(side, r.jersey)}
                        onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); act.addFreeThrow(side, r.jersey); } }}
                        className="flex min-h-7 cursor-pointer flex-wrap items-center gap-1 px-1 py-0.5 hover:bg-orange-50">
                        {fts.map(m => (
                          <button key={m.id} type="button" title={m.made ? 'Made. Click to remove.' : 'Missed. Click if made.'}
                            onClick={e => { e.stopPropagation(); act.cycleFreeThrow(m.id); }}
                            aria-label={m.made ? 'Free throw made' : 'Free throw missed'}
                            className="flex h-6 w-6 items-center justify-center rounded-full border-2 border-zinc-800 text-sm font-bold leading-none">{m.made ? '✕' : ''}</button>
                        ))}
                        {fts.length === 0 && <span className="text-[10px] text-zinc-400">click: free throw</span>}
                      </div>
                    </div>
                  </td>
                  <td className="px-1 py-1 text-right align-middle">{line.fg2}</td>
                  <td className="px-1 py-1 text-right align-middle">{line.fg3}</td>
                  <td className="px-1 py-1 text-right align-middle whitespace-nowrap">{line.ftm}/{line.fta}</td>
                  <td className="px-2 py-1 text-right align-middle text-base font-bold">{line.points}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </section>
  );
}
