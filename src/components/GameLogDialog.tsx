import { useEffect, useRef } from 'react';
import type { GameLogEntry, PlayerTotals } from '../stats/season.ts';
import { result } from '../stats/season.ts';
import { shortDate } from './format.ts';
import { isTotalsOnly, keptFouls, keptShooting } from '../stats/types.ts';

const DASH = <span className="text-zinc-400" title="Not kept: this game's sheet has total points only">—</span>;

export function GameLogDialog({ player, log, onClose }: { player: PlayerTotals | null; log: GameLogEntry[]; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (player && !d.open) d.showModal();
    if (!player && d.open) d.close();
  }, [player]);

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onClick={e => { if (e.target === ref.current) onClose(); }}
      aria-labelledby="game-log-title"
      className="m-auto w-[min(44rem,calc(100vw-1rem))] rounded-2xl bg-white p-0 shadow-xl backdrop:bg-zinc-900/50"
    >
      {player && (
        <div className="p-3 sm:p-5">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h2 id="game-log-title" className="text-xl font-bold">{player.label}</h2>
              <p className="num text-sm text-zinc-600">
                {player.points} pts in {player.games} {player.games === 1 ? 'game' : 'games'} · {player.ppg.toFixed(1)} per game
              </p>
            </div>
            <button onClick={onClose} className="rounded-lg px-3 py-1.5 text-sm font-semibold text-zinc-600 hover:bg-zinc-100" autoFocus>
              Close
            </button>
          </div>
          <div className="mt-4 overflow-x-auto rounded-xl border border-zinc-200">
            <table className="num w-full text-sm">
              <thead className="bg-zinc-100 text-xs uppercase tracking-wide text-zinc-600">
                <tr>
                  <th className="px-1.5 py-2 sm:px-2 text-left">Game</th>
                  <th className="px-1.5 py-2 sm:px-2 text-right" title="Periods played">PER</th>
                  <th className="bg-zinc-200 px-1.5 py-2 sm:px-2 text-right" title="Points">PTS</th>
                  <th className="px-1.5 py-2 sm:px-2 text-right" title="Two-point field goals">2-PT</th>
                  <th className="px-1.5 py-2 sm:px-2 text-right" title="Three-point field goals">3-PT</th>
                  <th className="px-1.5 py-2 sm:px-2 text-right" title="Free throws made / attempted">FT</th>
                  <th className="px-1.5 py-2 sm:px-2 text-right" title="Personal fouls">PF</th>
                  <th className="hidden px-1.5 py-2 text-right sm:table-cell sm:px-2" title="Technical fouls">T</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {log.map(({ game, line, points }) => {
                  const np = isTotalsOnly(line), ns = !keptShooting(line), nf = !keptFouls(line);
                  return (
                  <tr key={game.id}>
                    <td className="px-1.5 py-2 sm:px-2">
                      <span className="block text-xs text-zinc-500 sm:inline sm:text-sm">{shortDate(game.date)} · {result(game)}</span>{' '}
                      <span>{game.site === 'away' ? '@' : 'vs.'} {game.opponent}</span>
                    </td>
                    <td className="px-1.5 py-2 sm:px-2 text-right">{np ? DASH : line.periods}</td>
                    <td className="bg-zinc-50 px-1.5 py-2 sm:px-2 text-right font-bold">{points}</td>
                    <td className="px-1.5 py-2 sm:px-2 text-right">{ns ? DASH : line.fg2}</td>
                    <td className="px-1.5 py-2 sm:px-2 text-right">{ns ? DASH : line.fg3}</td>
                    <td className="px-1.5 py-2 sm:px-2 text-right whitespace-nowrap">{ns ? DASH : `${line.ftm}/${line.fta}`}</td>
                    <td className={`px-1.5 py-2 sm:px-2 text-right ${line.fouls >= 4 ? 'font-semibold text-orange-800' : ''}`}>{nf ? DASH : line.fouls}</td>
                    <td className="hidden px-1.5 py-2 text-right sm:table-cell sm:px-2">{nf ? DASH : line.techs}</td>
                  </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {log.some(e => isTotalsOnly(e.line)) && (
            <p className="mt-2 text-xs text-zinc-500">— = not kept: that game's paper scoresheet has player totals only. What it kept counts in the season numbers; what it didn't (always periods played) is left out, not counted as zero.</p>
          )}
        </div>
      )}
    </dialog>
  );
}
