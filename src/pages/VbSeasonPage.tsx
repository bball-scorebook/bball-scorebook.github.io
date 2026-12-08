import { TrackSection } from '../components/vb/TrackSection.tsx';
import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import type { VbTeam } from '../volleyball/sample.ts';
import { ROMAN, other } from '../volleyball/match.ts';
import { pct, seasonStats, type PlayerStats } from '../volleyball/stats.ts';
import { vbPageId } from '../data/vb.ts';
import { CompareTable, teamRows } from './VbGamePage.tsx';
import { usePageIcon } from '../components/usePageIcon.ts';

const sgn = (n: number) => (n > 0 ? `+${n}` : String(n));
const byJersey = (a: string, b: string) => +a - +b || a.length - b.length;
const counts = (a: string[]) => {
  const c = new Map<string, number>();
  a.forEach(x => c.set(x, (c.get(x) ?? 0) + 1));
  return [...c].map(([n, k]) => `#${n}${k > 1 ? ` ×${k}` : ''}`).join(', ') || '—';
};

type Col = { key: string; label: string; title?: string; val: (p: PlayerStats) => number; show: (p: PlayerStats) => string | number };
const COLS: Col[] = [
  { key: 'mp', label: 'MP', title: 'Matches played', val: p => p.mp, show: p => p.mp },
  { key: 'sp', label: 'Sets', title: 'Sets played', val: p => p.sp, show: p => p.sp },
  { key: 'ss', label: 'Started', title: 'Sets started', val: p => p.ss, show: p => p.ss },
  { key: 'srv', label: 'Serves', val: p => p.srv, show: p => p.srv },
  { key: 'good', label: 'Good', title: 'Serves in play', val: p => p.srv - p.err, show: p => p.srv - p.err },
  { key: 'err', label: 'Missed', title: 'Unsuccessful serves', val: p => p.err, show: p => p.err },
  { key: 'svp', label: 'Serve %', val: p => (p.srv ? (p.srv - p.err) / p.srv : -1), show: p => pct(p.srv - p.err, p.srv) },
  { key: 'ace', label: 'Aces', val: p => p.ace, show: p => p.ace },
  { key: 'acp', label: 'Ace %', val: p => (p.srv ? p.ace / p.srv : -1), show: p => pct(p.ace, p.srv) },
  { key: 'psp', label: 'Pt-score %', title: 'Share of their serves the team won', val: p => (p.srv ? p.won / p.srv : -1), show: p => pct(p.won, p.srv) },
  { key: 'run', label: 'Best run', title: 'Most points in one serving turn', val: p => p.run, show: p => p.run || '—' },
  { key: 'pm', label: '+/-', title: 'Points won minus points lost while on the court', val: p => p.pm, show: p => sgn(p.pm) },
  { key: 'ins', label: 'In', title: 'Times subbed in', val: p => p.ins, show: p => p.ins },
  { key: 'outs', label: 'Out', title: 'Times subbed out', val: p => p.outs, show: p => p.outs },
  { key: 'cards', label: 'Cards', val: p => p.cards, show: p => p.cards || '' },
];

const TABS = [{ id: 'players', label: 'Players' }, { id: 'rotations', label: 'Rotations & team' }, { id: 'matches', label: 'Matches' }] as const;

export function VbSeasonPage({ team }: { team: VbTeam }) {
  const [params, setParams] = useSearchParams();
  usePageIcon('/favicon-vb.svg', team.name);
  const [sort, setSort] = useState<{ key: string; dir: 1 | -1 }>({ key: 'n', dir: 1 });
  const [open, setOpen] = useState<string | null>(null);
  const season = team.seasons.find(s => s.id === params.get('season')) ?? team.seasons[team.seasons.length - 1];
  const tab = TABS.find(t => t.id === params.get('tab'))?.id ?? 'players';
  const S = useMemo(() => seasonStats(season ? season.matches.map(r => r.match) : []), [season]);
  const set = (k: string, v: string) => { const n = new URLSearchParams(params); n.set(k, v); setParams(n, { replace: true }); };

  if (!season) return <main className="mx-auto max-w-2xl px-4 py-10"><h1 className="text-2xl font-bold">{team.name}</h1><p className="mt-2 text-zinc-600">No season yet.</p></main>;
  const T = S.us, O = S.them;
  const col = COLS.find(c => c.key === sort.key);
  const players = Object.values(S.players).filter(p => p.sp)
    .sort((a, b) => (col ? (col.val(a) - col.val(b)) * sort.dir : byJersey(a.n, b.n) * sort.dir) || byJersey(a.n, b.n));
  const sel = open ? S.players[open] : undefined;
  const tiles: [string, string, string][] = [
    ['Record', `${T.mw}–${T.ml}`, `${S.matches.length} match${S.matches.length === 1 ? '' : 'es'}`],
    ['Sets', `${T.sw}–${T.sl}`, ''],
    ['Points', `${T.pf}–${T.pa}`, sgn(T.pf - T.pa)],
    ['Sideout %', pct(T.soW, T.soN), `opponents ${pct(O.soW, O.soN)}`],
    ['Point-scoring %', pct(T.psW, T.psN), `opponents ${pct(O.psW, O.psN)}`],
    ['Serve %', pct(T.srv - T.err, T.srv), `${T.ace} aces · ${T.err} missed`],
  ];
  const rotMax = Math.max(1, ...T.rot.map(r => r.w + r.l));

  return (
    <main className="mx-auto max-w-5xl px-3 pb-16 sm:px-6">
      <header className="pt-6 pb-4 sm:pt-10">
        <Link to="/" className="text-sm font-medium text-zinc-500 hover:text-zinc-800">Scorebook</Link>
        <div className="mt-1 flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">{team.name}</h1>
          <div className="flex items-center gap-3 text-sm">
            {team.seasons.length > 1
              ? <select value={season.id} onChange={e => set('season', e.target.value)} className="rounded-md border border-zinc-300 bg-white px-2 py-1">{team.seasons.map(s => <option key={s.id} value={s.id}>{s.label}</option>)}</select>
              : <span className="text-zinc-500">{season.label} season</span>}
            <span className="num rounded-full bg-zinc-900 px-3 py-1 font-semibold text-white">{T.mw}–{T.ml}</span>
          </div>
        </div>
        {team.sample && <p className="mt-3 rounded-lg bg-accent-soft px-3 py-2 text-sm text-orange-950">Sample team: the team and every number here are invented, to show what a coach's volleyball page looks like.</p>}
      </header>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
        {tiles.map(([k, v, s]) => (
          <div key={k} className="rounded-xl border border-zinc-200 bg-white px-3 py-2.5">
            <p className="text-xs font-semibold text-zinc-500">{k}</p><p className="num text-2xl font-bold">{v}</p><p className="text-xs text-zinc-500">{s}</p>
          </div>
        ))}
      </div>

      <nav className="mt-5 flex gap-1 overflow-x-auto border-b border-zinc-200">
        {TABS.map(t => <button key={t.id} type="button" onClick={() => { set('tab', t.id); setOpen(null); }}
          className={`whitespace-nowrap px-3 py-2 text-sm font-semibold ${tab === t.id ? 'border-b-2 border-accent text-zinc-900' : 'text-zinc-500'}`}>{t.label}</button>)}
      </nav>

      {tab === 'players' && (
        <section className="mt-4">
          <div className="overflow-x-auto rounded-xl border border-zinc-200 bg-white">
            <table className="num w-full text-sm">
              <thead className="bg-zinc-100 text-xs uppercase tracking-wide text-zinc-600">
                <tr>
                  <th className="px-2 py-2 text-left"><button type="button" onClick={() => setSort(s => ({ key: 'n', dir: s.key === 'n' ? (-s.dir as 1 | -1) : 1 }))}>No.</button></th>
                  {COLS.map(c => (
                    <th key={c.key} className="px-2 py-2 text-right whitespace-nowrap" title={c.title}>
                      <button type="button" onClick={() => setSort(s => ({ key: c.key, dir: s.key === c.key ? (-s.dir as 1 | -1) : -1 }))} className={sort.key === c.key ? 'text-zinc-900' : ''}>
                        {c.label}{sort.key === c.key ? (sort.dir > 0 ? ' ▲' : ' ▼') : ''}
                      </button>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {players.map(p => (
                  <tr key={p.n} onClick={() => setOpen(open === p.n ? null : p.n)} className={`cursor-pointer hover:bg-zinc-50 ${open === p.n ? 'bg-accent-soft/60' : ''}`}>
                    <th scope="row" className="px-2 py-1.5 text-left font-semibold">#{p.n}</th>
                    {COLS.map(c => <td key={c.key} className={`px-2 py-1.5 text-right ${c.key === 'pm' ? (p.pm > 0 ? 'font-semibold text-green-700' : p.pm < 0 ? 'font-semibold text-red-700' : '') : ''}`}>{c.show(p)}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-xs text-zinc-500">Tap a column to sort, a player for more. Kills, digs, blocks and passing aren't recorded by the scorer.</p>
          {sel && (
            <div className="mt-4 rounded-xl border border-zinc-200 bg-white p-4">
              <h2 className="text-lg font-bold">#{sel.n}</h2>
              <dl className="mt-2 grid grid-cols-2 gap-3 text-sm sm:grid-cols-5">
                {([['Serving positions', [...sel.pos].sort().map(x => ROMAN[x]).join(', ') || '—'], ['Subbed in for', counts(sel.forW)], ['Replaced by', counts(sel.byW)],
                  ['Serving turns', String(sel.terms)], ['Points played', String(sel.pp)]] as const).map(([k, v]) =>
                  <div key={k}><dt className="text-xs font-semibold text-zinc-500">{k}</dt><dd className="font-medium">{v}</dd></div>)}
              </dl>
            </div>
          )}
        </section>
      )}

      {tab === 'rotations' && (
        <section className="mt-4 grid gap-6 lg:grid-cols-2">
          <div className="rounded-xl border border-zinc-200 bg-white p-4">
            <h2 className="font-semibold">Points by rotation</h2>
            <p className="mt-1 text-sm text-zinc-600">Rotation = which of our servers (I–VI) is up, serving or about to serve.</p>
            <div className="mt-3 space-y-2">
              {T.rot.map((r, j) => (
                <div key={j} className="num grid grid-cols-[2rem_1fr_4rem_3rem] items-center gap-3 text-sm">
                  <b className="text-zinc-700">{ROMAN[j]}</b>
                  <div className="space-y-1"><div className="h-2 rounded bg-green-600" style={{ width: `${(100 * r.w) / rotMax}%` }} /><div className="h-2 rounded bg-red-600" style={{ width: `${(100 * r.l) / rotMax}%` }} /></div>
                  <span className="text-right">{r.w}–{r.l}</span>
                  <span className={`text-right font-semibold ${r.w > r.l ? 'text-green-700' : r.w < r.l ? 'text-red-700' : ''}`}>{sgn(r.w - r.l)}</span>
                </div>
              ))}
            </div>
          </div>
          <div className="rounded-xl border border-zinc-200 bg-white p-4">
            <h2 className="mb-2 font-semibold">Us vs. opponents</h2>
            <CompareTable left={team.name} right="Opponents" rows={teamRows(T, O)} />
          </div>
        </section>
      )}

      {tab === 'matches' && (
        <section className="mt-4 overflow-x-auto rounded-xl border border-zinc-200 bg-white">
          <table className="num w-full text-sm">
            <thead className="bg-zinc-100 text-xs uppercase tracking-wide text-zinc-600">
              <tr>{['Date', 'Opponent', '', 'Result', 'Sets', 'Sideout %', 'Serve %', ''].map((h, i) => <th key={i} className="px-2 py-2 text-left">{h}</th>)}</tr>
            </thead>
            <tbody className="divide-y divide-zinc-100">
              {S.matches.map(({ m, s }, i) => {
                const rec = season.matches.find(r => r.match === m)!, A = s.team[m.our];
                return (
                  <tr key={i}>
                    <td className="px-2 py-2 whitespace-nowrap">{new Date(`${rec.date}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}</td>
                    <td className="px-2 py-2">{rec.opponent}</td><td className="px-2 py-2 text-zinc-500">{m.our === 'home' ? 'Home' : 'Away'}</td>
                    <td className="px-2 py-2 font-semibold">{m.done ? (A.mw ? 'W' : 'L') : '—'} {A.sw}–{A.sl}</td>
                    <td className="px-2 py-2 whitespace-nowrap">{s.sets.map(x => `${x.d.score[m.our]}–${x.d.score[other(m.our)]}`).join(', ')}</td>
                    <td className="px-2 py-2">{pct(A.soW, A.soN)}</td><td className="px-2 py-2">{pct(A.srv - A.err, A.srv)}</td>
                    <td className="px-2 py-2"><Link to={`/vb/game/${vbPageId(team, rec)}`} className="font-medium text-accent underline">Match page</Link></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>
      )}
      <TrackSection tracks={season.matches.flatMap(r => (r.match.track ? [r.match.track] : []))} title={`Action tracker: ${season.label} season`} sample={team.sample} />
    </main>
  );
}
