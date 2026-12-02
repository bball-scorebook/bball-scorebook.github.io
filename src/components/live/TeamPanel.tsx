import { useCallback, useState } from 'react';
import { TimeoutDialog } from './Possession.tsx';
import type { LiveGame, Mark, Period, Side } from '../../live/game.ts';
import {
  COACH_TECHS, MAX_PERSONAL, MAX_TECHS, PERIOD_LABELS, bonusFouls, canTakeTimeout, inBonusAgainst, lineFor, marksFor, timeoutBoxes,
} from '../../live/game.ts';
import { BONUS_FOUL, TEAM_FOUL_BOXES } from '../../stats/types.ts';

export interface PanelActions {
  addFieldGoal: (side: Side, jersey: string) => void;
  cycleFieldGoal: (id: number) => void;
  addFreeThrow: (side: Side, jersey: string) => void;
  cycleFreeThrow: (id: number) => void;
  addFoul: (side: Side, jersey: string) => void;
  addTech: (side: Side, jersey: string) => void;
  togglePlayed: (side: Side, jersey: string) => void;
  addTimeout: (side: Side, clock: string) => void;
  addCoachTech: (side: Side) => void;
  removeMark: (id: number) => void;
}

const P = (p: Period) => PERIOD_LABELS[p];

function Boxes({ marks, max, onAdd, onRemove, label, shadeLast }: {
  marks: Mark[]; max: number; onAdd: () => void; onRemove: (id: number) => void; label: string; shadeLast?: boolean;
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

export function TeamPanel({ g, side, act }: { g: LiveGame; side: Side; act: PanelActions }) {
  const name = side === 'us' ? (g.usName || 'Our team') : (g.themName || 'Opponent');
  const tf = bonusFouls(g, side, g.period);
  const bonus = inBonusAgainst(g, side);
  const timeouts = timeoutBoxes(g, side);
  const canTimeout = canTakeTimeout(g, side);
  const coach = g.marks.filter(m => m.kind === 'coachTech' && m.side === side);
  const [askClock, setAskClock] = useState(false);
  const closeClock = useCallback(() => setAskClock(false), []);

  return (
    <section aria-label={name} className="rounded-xl border border-zinc-200 bg-white">
      {askClock && <TimeoutDialog g={g} team={name} onCancel={closeClock} onRecord={clock => { act.addTimeout(side, clock); setAskClock(false); }} />}
      {/* Fixed grid: every item keeps its place for both teams, and the bonus
          message has its own reserved slot under the 5th team-foul box, so
          nothing shifts when it appears. */}
      <header className="grid grid-cols-[minmax(0,10rem)_auto_auto] items-start justify-start gap-x-5 gap-y-1 border-b border-zinc-100 px-3 py-2">
        <h2 className="col-start-1 row-start-1 self-center truncate text-lg font-bold" title={name}>{name}</h2>
        <div className="col-start-2 row-start-1" aria-label={`Team fouls this period: ${tf}`}>
          <div className="mb-0.5 text-[11px] font-semibold uppercase text-zinc-500">Team fouls · {g.period === 5 ? '5th + OT' : P(g.period)}</div>
          <div className="flex gap-0.5">
            {Array.from({ length: TEAM_FOUL_BOXES }, (_, i) => (
              <span key={i} className={`num flex h-5 w-4 items-center justify-center rounded-sm border text-[9px] ${i < tf ? 'border-zinc-800 bg-zinc-800 text-white' : 'border-zinc-300 text-zinc-400'} ${i === BONUS_FOUL - 1 ? 'ring-2 ring-zinc-800' : ''}`}>{i + 1}</span>
            ))}
          </div>
        </div>
        <div className="col-start-3 row-start-1">
          <div className="mb-0.5 text-[11px] font-semibold uppercase text-zinc-500">Time-outs</div>
          <div className="flex gap-0.5">
            {timeouts.map((m, i) => {
              const ot = i === timeouts.length - 1;
              return m ? (
                <button key={i} type="button" title={`Time-out (${P(m.period)}${m.clock ? `, ${m.clock} left` : ''}). Click to remove.`} onClick={() => act.removeMark(m.id)}
                  className="h-7 w-6 rounded border border-zinc-800 bg-zinc-800 text-[10px] font-bold text-white hover:bg-red-700">{P(m.period).replace(/(st|nd|rd|th)$/, '')}</button>
              ) : (
                <button key={i} type="button" disabled={!canTimeout || (ot && g.period !== 5)} onClick={() => setAskClock(true)}
                  title={ot ? 'Overtime only' : canTimeout ? `Add time-out ${i + 1}` : undefined}
                  className={`h-7 w-6 rounded border text-[10px] ${ot ? 'border-zinc-500 bg-zinc-200' : 'border-zinc-300 bg-white'} enabled:hover:border-accent enabled:hover:bg-accent-soft disabled:opacity-60`}>{ot ? 'OT' : ''}</button>
              );
            })}
          </div>
        </div>
        <div className="col-start-1 row-start-2 flex items-center gap-1.5">
          <span className="text-[11px] font-semibold uppercase text-zinc-500">Coach T</span>
          <Boxes marks={coach} max={COACH_TECHS} label="Coach technical" onAdd={() => act.addCoachTech(side)} onRemove={act.removeMark} />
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
            {g.rosters[side].map(r => {
              const line = lineFor(g, side, r.jersey);
              const ms = marksFor(g, side, r.jersey);
              const here = ms.filter(m => m.period === g.period);
              const fgs = here.filter((m): m is Extract<Mark, { kind: 'fg' }> => m.kind === 'fg');
              const fts = here.filter((m): m is Extract<Mark, { kind: 'ft' }> => m.kind === 'ft');
              const out = line.fouls >= MAX_PERSONAL;
              const playedNow = line.playedIn.includes(g.period);
              return (
                <tr key={r.jersey} className={out ? 'bg-zinc-100 text-zinc-500' : ''}>
                  <th scope="row" className="px-2 py-1 text-left align-middle">
                    <div className="text-base font-bold leading-tight">#{r.jersey}</div>
                    {r.name && <div className="max-w-[6.5rem] truncate text-[11px] font-normal text-zinc-500">{r.name}</div>}
                  </th>
                  <td className="px-1 py-1 align-middle">
                    <button type="button" onClick={() => act.togglePlayed(side, r.jersey)} aria-pressed={playedNow}
                      title={playedNow ? `Played in the ${P(g.period)}. Click to unmark.` : `Mark as played in the ${P(g.period)}`}
                      className="flex gap-0.5 rounded p-0.5 hover:bg-zinc-100">
                      {[0, 1, 2, 3, 4].map(p => (
                        <span key={p} className={`flex h-5 w-4 items-center justify-center rounded-sm border text-[9px] ${line.playedIn.includes(p as Period) ? 'border-zinc-800 bg-zinc-800 text-white' : 'border-zinc-300 text-zinc-400'} ${p === g.period ? 'ring-2 ring-accent' : ''}`}>{p + 1}</span>
                      ))}
                    </button>
                  </td>
                  <td className="px-1 py-1 align-middle">
                    <Boxes marks={ms.filter(m => m.kind === 'foul')} max={MAX_PERSONAL} label="Foul" onAdd={() => act.addFoul(side, r.jersey)} onRemove={act.removeMark} />
                  </td>
                  <td className="px-1 py-1 align-middle">
                    <Boxes marks={ms.filter(m => m.kind === 'tech')} max={MAX_TECHS} label="Technical" onAdd={() => act.addTech(side, r.jersey)} onRemove={act.removeMark} />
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
