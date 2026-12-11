import type { LiveGame } from '../../live/game.ts';
import * as G from '../../live/game.ts';
import type { GameAlert } from '../../live/rules.ts';
import { gameAlerts, noPressLead, runningClock } from '../../live/rules.ts';

/**
 * The warnings a scorekeeper can't miss.
 * - Red bar (top, pulsing): tell the officials. Stays until "Officials told".
 * - Orange card (floating, top centre): change the scoreboard or tell the table. Stays until "Done".
 * - Badges: conditions that last (running clock, no backcourt press).
 * No sound (Ben, 2026-12-02).
 */
export function OfficialsBar({ g, onAck }: { g: LiveGame; onAck: (key: string) => void }) {
  const red = gameAlerts(g).filter(a => a.level === 'officials');
  if (!red.length) return null;
  const a = red[0];
  return (
    <div role="alert" className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border-4 border-red-700 bg-red-600 px-4 py-3 text-white shadow-lg motion-safe:animate-[officials_1.2s_ease-in-out_infinite]">
      <span aria-hidden className="text-3xl leading-none">⚠</span>
      <div className="min-w-0 flex-1">
        <p className="text-xs font-bold uppercase tracking-widest text-red-100">Tell the officials</p>
        <p className="text-2xl font-extrabold leading-tight">{a.title}</p>
        <p className="text-sm font-medium text-red-50">{a.detail}</p>
      </div>
      {red.length > 1 && <span className="rounded-full bg-red-900/60 px-2.5 py-1 text-xs font-bold">+{red.length - 1} more</span>}
      <button type="button" onClick={() => onAck(a.key)} className="rounded-lg bg-white px-4 py-2 text-base font-extrabold text-red-700 hover:bg-red-50">Officials told</button>
    </div>
  );
}

export function TableCard({ g, onAck }: { g: LiveGame; onAck: (key: string) => void }) {
  const all = gameAlerts(g);
  const orange: GameAlert[] = all.filter(a => a.level === 'table');
  // The officials come first: the orange card waits until the red bar is cleared.
  if (!orange.length || all.some(a => a.level === 'officials')) return null;
  const a = orange[0];
  return (
    <div role="status" aria-live="assertive" className="fixed left-1/2 top-28 z-40 w-[min(34rem,calc(100vw-2rem))] -translate-x-1/2 rounded-2xl border-4 border-orange-600 bg-orange-500 p-4 text-white shadow-2xl">
      <p className="text-xs font-bold uppercase tracking-widest text-orange-100">Scoreboard / table</p>
      <p className="text-2xl font-extrabold leading-tight">{a.title}</p>
      <p className="mt-1 text-base font-medium">{a.detail}</p>
      <div className="mt-3 flex items-center gap-3">
        <button type="button" onClick={() => onAck(a.key)} className="rounded-lg bg-white px-5 py-2 text-base font-extrabold text-orange-700 hover:bg-orange-50">Done</button>
        {orange.length > 1 && <span className="text-sm font-semibold text-orange-100">{orange.length - 1} more after this</span>}
      </div>
    </div>
  );
}

export function StatusBadges({ g }: { g: LiveGame }) {
  const run = runningClock(g), press = noPressLead(g);
  if (!run && !press) return null;
  const rules = G.rulesOfGame(g);
  return (
    <span className="flex flex-wrap gap-2">
      {run && <span className="rounded-full bg-orange-500 px-3 py-1 text-xs font-extrabold uppercase tracking-wide text-white" title={`Lead of ${rules.runningClock?.lead} or more (${rules.runningClock?.source})`}>⏱ Running clock</span>}
      {press && <span className="rounded-full bg-zinc-900 px-3 py-1 text-xs font-extrabold uppercase tracking-wide text-white" title={`Second half, lead of ${rules.noPress?.lead} or more (${rules.noPress?.source})`}>{`No backcourt press · ${rules.noPress?.lead}+ lead`}</span>}
    </span>
  );
}
