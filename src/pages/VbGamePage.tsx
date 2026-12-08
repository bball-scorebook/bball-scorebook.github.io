import { TrackSection } from '../components/vb/TrackSection.tsx';
import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { getVbMatch, vbPageUrl, type VbMatchView } from '../data/vb.ts';
import { sides, type Side } from '../volleyball/match.ts';
import { analyzeMatch, pct, type PlayerStats, type TeamStats } from '../volleyball/stats.ts';
import { SharePanel } from '../components/SharePanel.tsx';
import { usePageIcon } from '../components/usePageIcon.ts';
import { vbScoresheetPdf, vbSheetFileName } from '../export/vbSheetPdf.ts';

const sgn = (n: number) => (n > 0 ? `+${n}` : String(n));
const byJersey = (a: string, b: string) => +a - +b || a.length - b.length;

export function teamRows(a: TeamStats, b: TeamStats): [string, string, string | number, string | number][] {
  return [
    ['Sideout %', 'rallies won when receiving', pct(a.soW, a.soN), pct(b.soW, b.soN)],
    ['Point-scoring %', 'rallies won when serving', pct(a.psW, a.psN), pct(b.psW, b.psN)],
    ['Serve %', 'serves in play', pct(a.srv - a.err, a.srv), pct(b.srv - b.err, b.srv)],
    ['Aces', '', a.ace, b.ace],
    ['Unsuccessful serves', '', a.err, b.err],
    ['Longest run', 'points in a row', a.run, b.run],
    ['Biggest comeback', 'won a set after trailing by', a.come || '—', b.come || '—'],
    ['Time-outs', '', a.to, b.to],
    ['Subs', '', a.subs, b.subs],
  ];
}

export function CompareTable({ left, right, rows }: { left: string; right: string; rows: ReturnType<typeof teamRows> }) {
  return (
    <table className="num w-full text-sm">
      <thead className="text-xs uppercase tracking-wide text-zinc-500"><tr><th /><th className="px-2 py-2 text-right">{left}</th><th className="px-2 py-2 text-right">{right}</th></tr></thead>
      <tbody className="divide-y divide-zinc-100">
        {rows.map(r => (
          <tr key={r[0]}><th scope="row" className="py-2 pr-2 text-left font-semibold">{r[0]}{r[1] && <span className="block text-xs font-normal text-zinc-500">{r[1]}</span>}</th>
            <td className="px-2 py-2 text-right">{r[2]}</td><td className="px-2 py-2 text-right">{r[3]}</td></tr>
        ))}
      </tbody>
    </table>
  );
}

function BoxScore({ title, players }: { title: string; players: PlayerStats[] }) {
  return (
    <section className="min-w-0">
      <h3 className="mb-2 font-semibold">{title}</h3>
      <div className="overflow-x-auto rounded-xl border border-zinc-200 bg-white">
        <table className="num w-full text-sm">
          <thead className="bg-zinc-100 text-xs uppercase tracking-wide text-zinc-600">
            <tr>{['No.', 'Sets', 'Serves', 'Good', 'Missed', 'Serve %', 'Aces', 'Pt-score %', 'Best run', '+/-'].map((h, i) =>
              <th key={h} className={`px-2 py-2 ${i ? 'text-right' : 'text-left'} whitespace-nowrap`}>{h}</th>)}</tr>
          </thead>
          <tbody className="divide-y divide-zinc-100">
            {players.map(p => (
              <tr key={p.n}>
                <th scope="row" className="px-2 py-1.5 text-left font-semibold">#{p.n}</th>
                <td className="px-2 py-1.5 text-right">{p.sp}</td><td className="px-2 py-1.5 text-right">{p.srv}</td>
                <td className="px-2 py-1.5 text-right">{p.srv - p.err}</td><td className="px-2 py-1.5 text-right">{p.err}</td>
                <td className="px-2 py-1.5 text-right">{pct(p.srv - p.err, p.srv)}</td><td className="px-2 py-1.5 text-right">{p.ace}</td>
                <td className="px-2 py-1.5 text-right">{pct(p.won, p.srv)}</td><td className="px-2 py-1.5 text-right">{p.run || '—'}</td>
                <td className={`px-2 py-1.5 text-right font-semibold ${p.pm > 0 ? 'text-green-700' : p.pm < 0 ? 'text-red-700' : ''}`}>{sgn(p.pm)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export function VbGamePage() {
  const { id = '' } = useParams();
  const [view, setView] = useState<VbMatchView | null | undefined>(undefined);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true;
    getVbMatch(id).then(v => { if (live) setView(v ?? null); }).catch(e => { if (live) { setError(e.message); setView(null); } });
    return () => { live = false; };
  }, [id]);
  const stats = useMemo(() => (view ? analyzeMatch(view.rec.match) : null), [view]);
  usePageIcon('/favicon-vb.svg', view ? `${view.rec.match.names.away} at ${view.rec.match.names.home} · volleyball` : 'Volleyball match');

  if (view === undefined) return <main className="mx-auto max-w-4xl px-4 py-10 text-zinc-500">Loading…</main>;
  if (!view || !stats) {
    return <main className="mx-auto max-w-xl px-4 py-10"><h1 className="text-2xl font-bold">Match not found</h1><p className="mt-2 text-zinc-700">{error || 'Check the link with the scorekeeper.'}</p></main>;
  }
  const m = view.rec.match, [L, R] = sides(m), won = { home: stats.team.home.sw, away: stats.team.away.sw };
  const list = (t: Side) => Object.values(stats.players[t]).filter(p => p.sp).sort((a, b) => byJersey(a.n, b.n));
  return (
    <main className="mx-auto max-w-5xl px-4 pb-16 pt-6">
      <p className="text-sm text-zinc-500">Scorebook · volleyball{view.seasonLabel ? ` · ${view.seasonLabel} season` : ''}</p>
      <h1 className="num mt-1 text-2xl font-bold tracking-tight sm:text-3xl">
        {m.names[L]} <span className="text-accent">{won[L]}</span> – <span className="text-accent">{won[R]}</span> {m.names[R]}
      </h1>
      <p className="mt-1 text-zinc-600">
        {new Date(`${view.rec.date}T12:00:00`).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}
        {' · '}{m.names.away} at {m.names.home}{m.done ? '' : ' · in progress'}
      </p>
      {view.sample && <p className="mt-3 rounded-lg bg-accent-soft px-3 py-2 text-sm text-orange-950">Sample match: the teams and every number here are invented.</p>}

      <div className="mt-5 overflow-x-auto rounded-xl border border-zinc-200 bg-white">
        <table className="num w-full text-sm">
          <thead className="bg-zinc-100 text-xs uppercase tracking-wide text-zinc-600">
            <tr><th className="px-3 py-2 text-left">Set</th>{stats.sets.map(x => <th key={x.i} className="px-3 py-2 text-right">{x.i + 1}</th>)}<th className="px-3 py-2 text-right">Sets</th></tr>
          </thead>
          <tbody className="divide-y divide-zinc-100">
            {[L, R].map(t => (
              <tr key={t}><th scope="row" className="px-3 py-2 text-left font-semibold">{m.names[t]}</th>
                {stats.sets.map(x => <td key={x.i} className={`px-3 py-2 text-right ${x.done && x.d.winner === t ? 'font-bold' : ''}`}>{x.d.score[t]}</td>)}
                <td className="px-3 py-2 text-right font-bold">{won[t]}</td></tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="mt-4">
        <button type="button" disabled={busy} onClick={async () => {
          setBusy(true);
          const r = m as typeof m & { start?: string; end?: string; scorer?: string; site?: string };
          try { (await vbScoresheetPdf(m, { date: view.rec.date, site: r.site, start: r.start, end: r.end, scorer: r.scorer })).save(vbSheetFileName(m, view.rec.date)); } finally { setBusy(false); }
        }} className="w-full rounded-xl bg-accent px-5 py-4 text-lg font-bold text-white disabled:opacity-50 sm:w-auto">{busy ? 'Making the PDF…' : '⬇ Download scoresheets (PDF)'}</button>
        <p className="mt-2 text-sm text-zinc-600">Both teams' sheets from the scorer's table, two sets per page. Jersey numbers only.</p>
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-[2fr_3fr]">
        <section className="rounded-xl border border-zinc-200 bg-white p-4">
          <h2 className="mb-2 font-semibold">Team stats</h2>
          <CompareTable left={m.names[L]} right={m.names[R]} rows={teamRows(stats.team[L], stats.team[R])} />
        </section>
        <section className="min-w-0 space-y-5">
          <p className="text-sm text-zinc-600">By jersey number. Serve % = serves in play. Pt-score % = share of their serves their team won. +/- = points won minus points lost while on the court.</p>
          <BoxScore title={m.names[L]} players={list(L)} />
          <BoxScore title={m.names[R]} players={list(R)} />
        </section>
      </div>

      {m.track && <TrackSection tracks={[m.track]} title="Action tracker" sample={view.sample} />}

      <div className="mt-8">
        <SharePanel url={vbPageUrl(id)} title="Share this match" note="Scan with a phone to open this page." />
      </div>
      {view.team && (
        <p className="mt-6 text-sm text-zinc-500">
          {m.names[m.our]} season page: <Link to={`/${view.team.slug}`} className="font-medium text-accent underline">bball-scorebook.github.io/{view.team.slug}</Link>
        </p>
      )}
    </main>
  );
}
