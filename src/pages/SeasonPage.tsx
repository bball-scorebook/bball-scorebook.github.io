import { useEffect, useMemo, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { getTeam } from '../data/teams.ts';
import type { Team } from '../stats/types.ts';
import { missingStats, periodSummary, playerGameLog, playerTotals, teamSummary, type PlayerTotals } from '../stats/season.ts';
import { PlayersTab } from '../components/PlayersTab.tsx';
import { TeamTab } from '../components/TeamTab.tsx';
import { VersusTab } from '../components/VersusTab.tsx';
import { PeriodTab } from '../components/PeriodTab.tsx';
import { GameLogDialog } from '../components/GameLogDialog.tsx';
import { TrackerTab } from '../components/TrackerTab.tsx';

const TABS = [
  { id: 'players', label: 'Players' },
  { id: 'team', label: 'Team' },
  { id: 'versus', label: 'vs. Opponents' },
  { id: 'periods', label: 'By Period' },
  { id: 'tracker', label: 'Tracker' },
] as const;
type TabId = (typeof TABS)[number]['id'];

export function SeasonPage() {
  const { slug = '' } = useParams();
  const [params, setParams] = useSearchParams();
  const [team, setTeam] = useState<Team | null | undefined>(undefined);
  const [openPlayer, setOpenPlayer] = useState<PlayerTotals | null>(null);

  useEffect(() => {
    let live = true;
    setTeam(undefined);
    getTeam(slug).then(t => { if (live) setTeam(t ?? null); });
    return () => { live = false; };
  }, [slug]);

  const tab: TabId = (TABS.find(t => t.id === params.get('tab'))?.id) ?? 'players';
  const seasonId = params.get('season');
  const season = team ? (team.seasons.find(s => s.id === seasonId) ?? team.seasons[team.seasons.length - 1]) : undefined;

  const players = useMemo(() => (team && season ? playerTotals(season, team.jerseyMode, team.playerLinks) : []), [team, season]);
  const summary = useMemo(() => (season ? teamSummary(season) : undefined), [season]);
  const periods = useMemo(() => (season ? periodSummary(season) : { rows: [], games: 0 }), [season]);
  const log = useMemo(
    () => (team && season && openPlayer ? playerGameLog(season, openPlayer.key, team.jerseyMode, team.playerLinks) : []),
    [team, season, openPlayer],
  );

  const set = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    next.set(key, value);
    setParams(next, { replace: true });
  };

  if (team === undefined) return <main className="mx-auto max-w-5xl px-4 py-10 text-zinc-500">Loading…</main>;
  if (team === null || !season || !summary) {
    return (
      <main className="mx-auto max-w-2xl px-4 py-10">
        <h1 className="text-2xl font-bold">Team not found</h1>
        <p className="mt-2 text-zinc-700">Check the link with your scorekeeper.</p>
        <Link to="/" className="mt-4 inline-block text-accent underline underline-offset-4">Scorebook home</Link>
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-5xl px-3 pb-16 sm:px-6">
      <header className="pt-6 pb-4 sm:pt-10">
        <Link to="/" className="text-sm font-medium text-zinc-500 hover:text-zinc-800">Scorebook</Link>
        <div className="mt-1 flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">{team.name}</h1>
          <div className="flex items-center gap-3 text-sm">
            {team.seasons.length > 1 ? (
              <label className="flex items-center gap-2">
                <span className="text-zinc-500">Season</span>
                <select value={season.id} onChange={e => set('season', e.target.value)} className="rounded-md border border-zinc-300 bg-white px-2 py-1">
                  {team.seasons.map(s => <option key={s.id} value={s.id}>{s.label}</option>)}
                </select>
              </label>
            ) : <span className="text-zinc-500">{season.label} season</span>}
            <span className="num rounded-full bg-zinc-900 px-3 py-1 font-semibold text-white">{summary.wins}–{summary.losses}</span>
          </div>
        </div>
        {team.sample && (
          <p className="mt-3 rounded-lg bg-accent-soft px-3 py-2 text-sm text-orange-950">
            Sample page: the team, opponents and every number here are invented.
          </p>
        )}
      </header>

      <nav aria-label="Season views" className="sticky top-0 z-20 -mx-3 border-b border-zinc-200 bg-zinc-50/95 px-3 backdrop-blur sm:-mx-6 sm:px-6">
        <div role="tablist" className="flex gap-1 overflow-x-auto">
          {TABS.map(t => (
            <button
              key={t.id}
              role="tab"
              aria-selected={tab === t.id}
              onClick={() => set('tab', t.id)}
              className={`whitespace-nowrap border-b-2 px-3 py-3 text-sm font-semibold transition-colors ${tab === t.id ? 'border-accent text-zinc-900' : 'border-transparent text-zinc-500 hover:text-zinc-800'}`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </nav>

      <div className="pt-5">
        {season.games.length === 0 ? (
          <p className="text-zinc-600">No games recorded yet this season.</p>
        ) : tab === 'players' ? (
          <PlayersTab players={players} games={season.games.length} missing={missingStats(season.games)} onPlayer={setOpenPlayer} />
        ) : tab === 'team' ? (
          <TeamTab team={team} season={season} summary={summary} />
        ) : tab === 'versus' ? (
          <VersusTab summary={summary} />
        ) : tab === 'periods' ? (
          <PeriodTab rows={periods.rows} games={periods.games} totalGames={season.games.length} />
        ) : (
          <TrackerTab team={team} games={season.games} />
        )}
      </div>
      <GameLogDialog player={openPlayer} log={log} onClose={() => setOpenPlayer(null)} />
    </main>
  );
}
