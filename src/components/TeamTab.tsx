import type { Season, Team } from '../stats/types.ts';
import { Link } from 'react-router-dom';
import { gamePageId } from '../data/games.ts';
import { byDate, result, type TeamSummary } from '../stats/season.ts';
import { pct, per, shortDate } from './format.ts';
import { SheetButton } from './SheetButton.tsx';

function Card({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="rounded-xl border border-zinc-200 bg-white p-4">
      <div className="text-xs font-semibold uppercase tracking-wide text-zinc-500">{label}</div>
      <div className="num mt-1 text-2xl font-bold">{value}</div>
      {note && <div className="mt-0.5 text-xs text-zinc-500">{note}</div>}
    </div>
  );
}

/** Says which games the shooting and foul numbers come from when some sheets didn't keep them. */
export function KeptNote({ shooting, fouls, games, className = 'mt-2 text-xs text-zinc-500' }: { shooting: number; fouls: number; games: number; className?: string }) {
  if (shooting >= games && fouls >= games) return null;
  const of = (k: number) => `${k} of ${games} games`;
  const text = shooting === fouls
    ? `Shooting and fouls come from ${of(shooting)}; the other sheets didn't keep them.`
    : [shooting < games ? `Shooting comes from ${of(shooting)}.` : '', fouls < games ? `Fouls come from ${of(fouls)}.` : ''].filter(Boolean).join(' ') + " The other sheets didn't keep them.";
  return <p className={className}>{text} Points use every game.</p>;
}

export function TeamTab({ team, season, summary }: { team: Pick<Team, 'slug' | 'sample' | 'name'>; season: Season; summary: TeamSummary }) {
  const t = summary.team;
  const n = t.games;
  // Shooting and fouls per game: only the games whose sheet kept them.
  const sn = summary.ourShootingGames, fn = summary.ourFoulGames;
  const rows: [string, number, string][] = [
    ['Points', t.points, per(t.points, n)],
    ['2-point field goals', t.fg2, per(t.fg2, sn)],
    ['3-point field goals', t.fg3, per(t.fg3, sn)],
    ['Free throws made', t.ftm, per(t.ftm, sn)],
    ['Free throws attempted', t.fta, per(t.fta, sn)],
    ['Personal fouls', t.fouls, per(t.fouls, fn)],
    ['Technical fouls', t.techs, per(t.techs, fn)],
  ];
  return (
    <section className="space-y-6">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Card label="Record" value={`${summary.wins}–${summary.losses}`} note={`${n} games`} />
        <Card label="Points per game" value={per(t.points, n)} />
        <Card label="Allowed per game" value={per(summary.opponents.points, n)} />
        <Card label="Free-throw %" value={pct(t.ftPct)} note={`${t.ftm} of ${t.fta}`} />
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <div>
          <h2 className="mb-2 font-semibold">Team totals</h2>
          <div className="overflow-hidden rounded-xl border border-zinc-200 bg-white">
            <table className="num w-full text-sm">
              <thead className="bg-zinc-100 text-xs uppercase tracking-wide text-zinc-600">
                <tr><th className="px-3 py-2 text-left">Stat</th><th className="px-3 py-2 text-right">Season</th><th className="px-3 py-2 text-right">Per game</th></tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {rows.map(([label, total, pg]) => (
                  <tr key={label}><th scope="row" className="px-3 py-2 text-left font-medium">{label}</th><td className="px-3 py-2 text-right">{total}</td><td className="px-3 py-2 text-right">{pg}</td></tr>
                ))}
                <tr><th scope="row" className="px-3 py-2 text-left font-medium">Free-throw %</th><td className="px-3 py-2 text-right" colSpan={2}>{pct(t.ftPct)}</td></tr>
              </tbody>
            </table>
          </div>
          <KeptNote shooting={sn} fouls={fn} games={n} />
        </div>

        <div>
          <h2 className="mb-2 font-semibold">Games</h2>
          <div className="overflow-hidden rounded-xl border border-zinc-200 bg-white">
            <table className="num w-full text-sm">
              <thead className="bg-zinc-100 text-xs uppercase tracking-wide text-zinc-600">
                <tr><th className="px-3 py-2 text-left">Date</th><th className="px-3 py-2 text-left">Opponent</th><th className="px-3 py-2 text-right">Score</th><th className="px-3 py-2 text-center">Result</th><th className="px-3 py-2 text-right"><span className="sr-only">Scoresheets</span></th></tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {byDate(season.games).map(g => {
                  const r = result(g);
                  return (
                    <tr key={g.id}>
                      <td className="px-3 py-2 whitespace-nowrap">{shortDate(g.date)}</td>
                      <td className="px-3 py-2">{g.site === 'away' ? '@ ' : 'vs. '}{g.opponent}</td>
                      <td className="px-3 py-2 text-right whitespace-nowrap">{g.ourScore}–{g.oppScore}</td>
                      <td className="px-3 py-2 text-center">
                        <span className={`inline-block w-6 rounded font-bold ${r === 'W' ? 'bg-zinc-900 text-white' : 'bg-zinc-200 text-zinc-700'}`}>{r}</span>
                      </td>
                      <td className="px-3 py-2 text-right">
                        <span className="inline-flex items-center gap-3">
                          {g.sheet && <SheetButton game={g} teamName={team.name} />}
                          <Link to={`/game/${gamePageId(team, g)}`} className="whitespace-nowrap text-sm font-semibold text-accent underline">Game page</Link>
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </section>
  );
}
