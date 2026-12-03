import type { TeamSummary } from '../stats/season.ts';
import { pct } from './format.ts';

interface Row {
  label: string;
  us: number | null;
  them: number | null;
  /** Format the value. */
  show: (v: number | null) => string;
  /** True when the opponent value comes only from games whose opponent page was scanned. */
  detail?: boolean;
}

const one = (v: number | null) => (v === null ? '—' : v.toFixed(1));

function Bars({ us, them }: { us: number | null; them: number | null }) {
  const max = Math.max(us ?? 0, them ?? 0) || 1;
  return (
    <div className="mt-1.5 space-y-1" aria-hidden="true">
      <div className="h-2 rounded-full bg-accent" style={{ width: `${((us ?? 0) / max) * 100}%` }} />
      <div className="h-2 rounded-full bg-zinc-400" style={{ width: `${((them ?? 0) / max) * 100}%` }} />
    </div>
  );
}

export function VersusTab({ summary }: { summary: TeamSummary }) {
  const { team: u, opponents: o, opponentDetailGames: d, ourDetailGames: ud } = summary;
  const pg = (total: number, games: number) => (games > 0 ? total / games : null);
  const rows: Row[] = [
    { label: 'Points', us: pg(u.points, u.games), them: pg(o.points, o.games), show: one },
    { label: '2-point field goals', us: pg(u.fg2, ud), them: pg(o.fg2, d), show: one, detail: true },
    { label: '3-point field goals', us: pg(u.fg3, ud), them: pg(o.fg3, d), show: one, detail: true },
    { label: 'Free throws made', us: pg(u.ftm, ud), them: pg(o.ftm, d), show: one, detail: true },
    { label: 'Free throws attempted', us: pg(u.fta, ud), them: pg(o.fta, d), show: one, detail: true },
    { label: 'Free-throw %', us: u.ftPct, them: d > 0 ? o.ftPct : null, show: pct, detail: true },
    { label: 'Personal fouls', us: pg(u.fouls, ud), them: pg(o.fouls, d), show: one, detail: true },
    { label: 'Technical fouls', us: pg(u.techs, ud), them: pg(o.techs, d), show: one, detail: true },
  ];
  return (
    <section>
      <p className="mb-3 text-sm text-zinc-600">
        Per-game averages. Opponents are combined into one team total: points allowed, how often they scored, and how often they fouled.
      </p>
      {d < u.games && (
        <p className="mb-3 rounded-lg bg-zinc-100 px-3 py-2 text-sm text-zinc-700">
          Opponent shooting and fouls come from {d} of {u.games} games, the ones whose opponent page was scanned. Points allowed use every game.
        </p>
      )}
      {ud < u.games && (
        <p className="mb-3 rounded-lg bg-zinc-100 px-3 py-2 text-sm text-zinc-700">
          Our shooting and fouls come from {ud} of {u.games} games; the rest kept total points only. Points use every game.
        </p>
      )}
      <div className="overflow-hidden rounded-xl border border-zinc-200 bg-white">
        <table className="num w-full text-sm">
          <thead className="bg-zinc-100 text-xs uppercase tracking-wide text-zinc-600">
            <tr>
              <th className="px-3 py-2 text-left">Per game</th>
              <th className="px-3 py-2 text-right"><span className="mr-1.5 inline-block h-2 w-2 rounded-full bg-accent align-middle" />Our team</th>
              <th className="px-3 py-2 text-right"><span className="mr-1.5 inline-block h-2 w-2 rounded-full bg-zinc-400 align-middle" />Opponents</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-100">
            {rows.map(r => (
              <tr key={r.label}>
                <th scope="row" className="w-1/2 px-3 py-2.5 text-left font-medium">
                  {r.label}
                  {r.us !== null && r.them !== null && r.show !== pct && <Bars us={r.us} them={r.them} />}
                </th>
                <td className="px-3 py-2.5 text-right text-base font-semibold">{r.show(r.us)}</td>
                <td className="px-3 py-2.5 text-right text-base font-semibold text-zinc-600">{r.show(r.them)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-3 text-xs text-zinc-500">
        Opponent personal fouls are the fouls your team drew. Season record: {summary.wins}–{summary.losses}.
      </p>
    </section>
  );
}
