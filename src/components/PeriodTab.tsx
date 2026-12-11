import type { PeriodRow } from '../stats/season.ts';

const one = (v: number | null) => (v === null ? '—' : v.toFixed(1));
const signed = (v: number | null) => (v === null ? '—' : `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(1)}`);

function Bars({ us, them, max }: { us: number; them: number; max: number }) {
  return (
    <div className="mt-1.5 space-y-1" aria-hidden="true">
      <div className="h-2 rounded-full bg-accent" style={{ width: `${(us / max) * 100}%` }} />
      <div className="h-2 rounded-full bg-zinc-400" style={{ width: `${(them / max) * 100}%` }} />
    </div>
  );
}

function Key() {
  return (
    <span className="ml-auto flex gap-3 text-xs font-normal text-zinc-500">
      <span><span className="mr-1 inline-block h-2 w-2 rounded-full bg-accent" />Our team</span>
      <span><span className="mr-1 inline-block h-2 w-2 rounded-full bg-zinc-400" />Opponents</span>
    </span>
  );
}

export function PeriodTab({ rows, games, totalGames }: { rows: PeriodRow[]; games: number; totalGames: number }) {
  if (games === 0) {
    return <p className="text-zinc-600">No games with period scores for both teams yet.</p>;
  }
  const maxPts = Math.max(1, ...rows.flatMap(r => [r.ourPoints ?? 0, r.oppPoints ?? 0]));
  const maxFouls = Math.max(5, ...rows.flatMap(r => [r.ourFouls ?? 0, r.oppFouls ?? 0]));
  return (
    <section className="space-y-6">
      <p className="text-sm text-zinc-600">
        Per-game averages for each period{games < totalGames ? `, from the ${games} of ${totalGames} games with period scores for both teams` : ''}.
      </p>

      <div>
        <h2 className="mb-2 flex items-center font-semibold">Scoring by period <Key /></h2>
        <div className="overflow-hidden rounded-xl border border-zinc-200 bg-white">
          <table className="num w-full text-sm">
            <thead className="bg-zinc-100 text-xs uppercase tracking-wide text-zinc-600">
              <tr>
                <th className="px-3 py-2 text-left">Period</th>
                <th className="px-3 py-2 text-right">Scored</th>
                <th className="px-3 py-2 text-right">Allowed</th>
                <th className="px-3 py-2 text-right" title="Points scored minus points allowed">+/−</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100">
              {rows.map(r => {
                const diff = r.ourPoints !== null && r.oppPoints !== null ? r.ourPoints - r.oppPoints : null;
                return (
                  <tr key={r.index}>
                    <th scope="row" className="w-2/5 px-3 py-2.5 text-left font-medium">
                      {r.label}{r.overtime && <span className="text-xs font-normal text-zinc-500"> ({r.games} {r.games === 1 ? 'game' : 'games'})</span>}
                      <Bars us={r.ourPoints ?? 0} them={r.oppPoints ?? 0} max={maxPts} />
                    </th>
                    <td className="px-3 py-2.5 text-right text-base font-semibold">{one(r.ourPoints)}</td>
                    <td className="px-3 py-2.5 text-right text-base font-semibold text-zinc-600">{one(r.oppPoints)}</td>
                    <td className={`px-3 py-2.5 text-right font-semibold ${diff !== null && diff < 0 ? 'text-orange-800' : ''}`}>{signed(diff)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      <div>
        <h2 className="mb-2 flex items-center font-semibold">Team fouls by period <Key /></h2>
        <div className="overflow-hidden rounded-xl border border-zinc-200 bg-white">
          <table className="num w-full text-sm">
            <thead className="bg-zinc-100 text-xs uppercase tracking-wide text-zinc-600">
              <tr>
                <th className="px-2 py-2 text-left sm:px-3">Period</th>
                <th className="px-2 py-2 text-right sm:px-3">Our fouls</th>
                <th className="px-2 py-2 text-right sm:px-3">Their fouls</th>
                <th className="px-2 py-2 text-right sm:px-3" title="Periods in which our team reached the 5th team foul, so the opponent shot two">They shot 2</th>
                <th className="px-2 py-2 text-right sm:px-3" title="Periods in which the opponent reached the 5th team foul, so our team shot two">We shot 2</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100">
              {rows.map(r => (
                <tr key={r.index}>
                  <th scope="row" className="w-1/4 px-2 py-2.5 text-left font-medium sm:w-1/3 sm:px-3">
                    {r.label}
                    <Bars us={r.ourFouls ?? 0} them={r.oppFouls ?? 0} max={maxFouls} />
                  </th>
                  <td className="px-2 py-2.5 text-right text-base font-semibold sm:px-3">{one(r.ourFouls)}</td>
                  <td className="px-2 py-2.5 text-right text-base font-semibold text-zinc-600 sm:px-3">{one(r.oppFouls)}</td>
                  <td className="px-2 py-2.5 text-right whitespace-nowrap sm:px-3">{r.ourBonus}<span className="text-zinc-500">/{r.games}</span></td>
                  <td className="px-2 py-2.5 text-right whitespace-nowrap sm:px-3">{r.oppBonus}<span className="text-zinc-500">/{r.games}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-2 text-xs text-zinc-500">
          "They shot 2" counts the periods in which our team reached its 5th team foul, sending the other team to the line for two shots; "We shot 2" is the reverse. 3/8 means 3 of 8 games.
         
        </p>
      </div>
    </section>
  );
}
