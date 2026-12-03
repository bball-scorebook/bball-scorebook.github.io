import { useMemo, useState, type ReactNode } from 'react';
import type { PlayerTotals } from '../stats/season.ts';
import { pct } from './format.ts';

type Key = 'player' | 'points' | 'ppg' | 'pointsPerPeriod' | 'games' | 'periods' | 'fouls' | 'foulsPerPeriod'
  | 'foulTroubleGames' | 'techs' | 'fg2' | 'fg3' | 'ftm' | 'fta' | 'ftPct';

const rate = (v: number | null) => (v === null ? '—' : v.toFixed(1));

const COLS: { key: Key; label: string; title: string; cell: (p: PlayerTotals) => ReactNode; strong?: boolean }[] = [
  { key: 'points', label: 'PTS', title: 'Total points', cell: p => p.points, strong: true },
  { key: 'ppg', label: 'PPG', title: 'Points per game', cell: p => p.ppg.toFixed(1) },
  { key: 'pointsPerPeriod', label: 'PTS/PER', title: 'Points per period played', cell: p => rate(p.pointsPerPeriod) },
  { key: 'games', label: 'GP', title: 'Games played', cell: p => p.games },
  { key: 'periods', label: 'PER', title: 'Periods played', cell: p => p.periods },
  { key: 'fouls', label: 'PF', title: 'Personal fouls', cell: p => p.fouls },
  { key: 'foulsPerPeriod', label: 'PF/PER', title: 'Personal fouls per period played', cell: p => rate(p.foulsPerPeriod) },
  { key: 'foulTroubleGames', label: '4+ PF', title: 'Games with 4 or more personal fouls', cell: p => p.foulTroubleGames },
  { key: 'techs', label: 'T', title: 'Technical fouls', cell: p => p.techs },
  { key: 'fg2', label: '2-PT', title: 'Two-point field goals made', cell: p => p.fg2 },
  { key: 'fg3', label: '3-PT', title: 'Three-point field goals made', cell: p => p.fg3 },
  { key: 'ftm', label: 'FTM', title: 'Free throws made', cell: p => p.ftm },
  { key: 'fta', label: 'FTA', title: 'Free throws attempted', cell: p => p.fta },
  { key: 'ftPct', label: 'FT%', title: 'Free-throw percentage', cell: p => pct(p.ftPct) },
];

const value = (p: PlayerTotals, k: Key): number => {
  if (k === 'player') return p.sortNumber;
  const v = p[k];
  return v === null ? -1 : v;
};

export function PlayersTab({ players, games, missing = { totalsOnly: 0, noShooting: 0, noFouls: 0 }, onPlayer }: { players: PlayerTotals[]; games: number; missing?: { totalsOnly: number; noShooting: number; noFouls: number }; onPlayer: (p: PlayerTotals) => void }) {
  const [sort, setSort] = useState<{ key: Key; desc: boolean }>({ key: 'points', desc: true });

  const rows = useMemo(() => [...players].sort((a, b) => {
    const d = value(a, sort.key) - value(b, sort.key);
    return (sort.desc ? -d : d) || a.sortNumber - b.sortNumber;
  }), [players, sort]);

  const click = (key: Key) => setSort(s => (s.key === key ? { key, desc: !s.desc } : { key, desc: key !== 'player' }));
  const arrow = (key: Key) => (sort.key === key ? (sort.desc ? ' ↓' : ' ↑') : '');
  const aria = (key: Key) => (sort.key === key ? (sort.desc ? 'descending' : 'ascending') : 'none');

  return (
    <section>
      <p className="mb-3 text-sm text-zinc-600">
        Season totals through {games} {games === 1 ? 'game' : 'games'}. Tap a column to sort, or a player for their game-by-game log.
      </p>
      {missing.totalsOnly > 0 && (
        <p className="mb-3 rounded-lg bg-zinc-100 px-3 py-2 text-sm text-zinc-700">
          {missing.totalsOnly === 1 ? '1 game was' : `${missing.totalsOnly} games were`} copied from a paper sheet with player totals only.
          {' '}{missing.totalsOnly === 1 ? 'It counts' : 'They count'} in PTS, PPG and GP, and in shooting and fouls when the sheet kept them, but never in periods or per-period rates.
        </p>
      )}
      <div className="overflow-x-auto rounded-xl border border-zinc-200 bg-white">
        <table className="num w-full min-w-[860px] text-sm">
          <thead className="bg-zinc-100 text-xs uppercase tracking-wide text-zinc-600">
            <tr>
              <th aria-sort={aria('player')} className="sticky left-0 z-10 bg-zinc-100 px-3 py-2 text-left">
                <button onClick={() => click('player')} className="font-semibold uppercase">Player{arrow('player')}</button>
              </th>
              {COLS.map(c => (
                <th key={c.key} aria-sort={aria(c.key)} className={`px-2 py-2 text-right whitespace-nowrap ${c.strong ? 'bg-zinc-200' : ''}`}>
                  <button onClick={() => click(c.key)} title={c.title} className="font-semibold uppercase">{c.label}{arrow(c.key)}</button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-100">
            {rows.map(p => (
              <tr key={p.key} className="hover:bg-zinc-50">
                <th scope="row" className="sticky left-0 z-10 bg-white px-3 py-2 text-left whitespace-nowrap">
                  <button onClick={() => onPlayer(p)} className="font-semibold text-accent underline decoration-orange-300 underline-offset-4 hover:decoration-accent">
                    {p.label}
                  </button>
                </th>
                {COLS.map(c => (
                  <td key={c.key} className={`px-2 py-2 text-right ${c.strong ? 'bg-zinc-50 font-bold' : ''} ${c.key === 'foulTroubleGames' && p.foulTroubleGames > 0 ? 'font-semibold text-orange-800' : ''}`}>
                    {c.cell(p)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1 text-xs text-zinc-500 sm:grid-cols-3 lg:grid-cols-4">
        {COLS.map(c => <div key={c.key}><dt className="inline font-semibold">{c.label}</dt> <dd className="inline">{c.title}</dd></div>)}
      </dl>
    </section>
  );
}
