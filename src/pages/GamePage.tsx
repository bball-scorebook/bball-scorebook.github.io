import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { getGame, gamePageUrl, type GameView } from '../data/games.ts';
import { fromSheetRecord, lineFor, type Side } from '../live/game.ts';
import { linePoints, result } from '../stats/season.ts';
import { isTotalsOnly, keptFouls, keptShooting } from '../stats/types.ts';
import { scoresheetPdf, sheetFileName } from '../export/sheetPdf.ts';
import { SharePanel } from '../components/SharePanel.tsx';

/** One row of a box score; noPeriods / noShooting / noFouls: the sheet didn't keep that stat (shown as —). */
interface BoxLine { jersey: string; periods: number; points: number; fg2: number; fg3: number; ftm: number; fta: number; fouls: number; noPeriods?: boolean; noShooting?: boolean; noFouls?: boolean }

const DASH = <span className="text-zinc-400">—</span>;

function BoxScore({ title, lines, total }: { title: string; lines: BoxLine[]; total: number }) {
  const ns = lines.some(l => l.noShooting), nf = lines.some(l => l.noFouls);
  return (
    <section className="min-w-0">
      <h2 className="mb-2 font-semibold">{title}</h2>
      <div className="overflow-x-auto rounded-xl border border-zinc-200 bg-white">
        <table className="num w-full text-sm">
          <thead className="bg-zinc-100 text-xs uppercase tracking-wide text-zinc-600">
            <tr>
              <th className="px-2 py-2 text-left">No.</th>
              <th className="px-2 py-2 text-right" title="Periods played">PER</th>
              <th className="bg-zinc-200 px-2 py-2 text-right">PTS</th>
              <th className="px-2 py-2 text-right">2s</th>
              <th className="px-2 py-2 text-right">3s</th>
              <th className="px-2 py-2 text-right" title="Free throws made / attempted">FT</th>
              <th className="px-2 py-2 text-right" title="Personal fouls">PF</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-100">
            {lines.map(l => (
              <tr key={l.jersey}>
                <th scope="row" className="px-2 py-1.5 text-left font-semibold">#{l.jersey}</th>
                <td className="px-2 py-1.5 text-right">{l.noPeriods ? DASH : l.periods}</td>
                <td className="bg-zinc-50 px-2 py-1.5 text-right font-bold">{l.points}</td>
                <td className="px-2 py-1.5 text-right">{l.noShooting ? DASH : l.fg2}</td>
                <td className="px-2 py-1.5 text-right">{l.noShooting ? DASH : l.fg3}</td>
                <td className="px-2 py-1.5 text-right whitespace-nowrap">{l.noShooting ? DASH : `${l.ftm}/${l.fta}`}</td>
                <td className="px-2 py-1.5 text-right">{l.noFouls ? DASH : l.fouls}</td>
              </tr>
            ))}
            <tr className="bg-zinc-50 font-semibold">
              <th scope="row" className="px-2 py-1.5 text-left">Team</th>
              <td />
              <td className="px-2 py-1.5 text-right font-bold">{total}</td>
              <td className="px-2 py-1.5 text-right">{ns ? DASH : lines.reduce((s, l) => s + l.fg2, 0)}</td>
              <td className="px-2 py-1.5 text-right">{ns ? DASH : lines.reduce((s, l) => s + l.fg3, 0)}</td>
              <td className="px-2 py-1.5 text-right whitespace-nowrap">{ns ? DASH : `${lines.reduce((s, l) => s + l.ftm, 0)}/${lines.reduce((s, l) => s + l.fta, 0)}`}</td>
              <td className="px-2 py-1.5 text-right">{nf ? DASH : lines.reduce((s, l) => s + l.fouls, 0)}</td>
            </tr>
          </tbody>
        </table>
      </div>
      {lines.some(l => l.noPeriods) && <p className="mt-1.5 text-xs text-zinc-500">— = not kept: this game was copied from a paper sheet with player totals only.</p>}
    </section>
  );
}

const LABELS = ['1st', '2nd', '3rd', '4th', '5th', 'OT'];

export function GamePage() {
  const { id = '' } = useParams();
  const [view, setView] = useState<GameView | null | undefined>(undefined);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    getGame(id).then(v => { if (live) setView(v ?? null); }).catch(e => { if (live) { setError(e.message); setView(null); } });
    return () => { live = false; };
  }, [id]);

  const live = useMemo(() => (view?.game.sheet ? fromSheetRecord(view.game.sheet, { id: view.game.id, date: view.game.date, site: view.game.site, oppScore: view.game.oppScore }) : null), [view]);

  if (view === undefined) return <main className="mx-auto max-w-4xl px-4 py-10 text-zinc-500">Loading…</main>;
  if (!view) {
    return (
      <main className="mx-auto max-w-xl px-4 py-10">
        <h1 className="text-2xl font-bold">Game not found</h1>
        <p className="mt-2 text-zinc-700">{error || 'Check the link with the scorekeeper.'}</p>
      </main>
    );
  }

  const g = view.game;
  const ourName = live?.usName || view.team?.name || 'Home team';
  const r = result(g);
  const box = (side: Side): BoxLine[] => {
    if (live) {
      return live.rosters[side].map(x => lineFor(live, side, x.jersey))
        .filter(l => l.inGame || l.playedIn.length || l.points || l.fta || l.fouls)
        .map(l => ({ jersey: l.jersey, periods: l.periods, points: l.points, fg2: l.fg2, fg3: l.fg3, ftm: l.ftm, fta: l.fta, fouls: l.fouls,
          ...(l.kept ? { noPeriods: true, noShooting: !l.kept.shooting, noFouls: !l.kept.fouls } : {}) }));
    }
    return side === 'us'
      ? g.players.map(l => ({ jersey: l.jersey, periods: l.periods, points: linePoints(l), fg2: l.fg2, fg3: l.fg3, ftm: l.ftm, fta: l.fta, fouls: l.fouls,
        noPeriods: isTotalsOnly(l), noShooting: !keptShooting(l), noFouls: !keptFouls(l) }))
      : [];
  };
  const periods = g.ourPeriods && g.oppPeriods ? Math.max(g.ourPeriods.points.length, g.oppPeriods.points.length) : 0;
  const pageUrl = gamePageUrl(id);

  return (
    <main className="mx-auto max-w-4xl px-4 pb-16 pt-6">
      <p className="text-sm text-zinc-500">Scorebook · {view.seasonLabel ? `${view.seasonLabel} season` : 'game'}</p>
      <h1 className="num mt-1 text-2xl font-bold tracking-tight sm:text-3xl">
        {ourName} <span className="text-accent">{g.ourScore}</span> – {g.oppScore} {g.opponent}
      </h1>
      <p className="mt-1 text-zinc-600">
        {new Date(`${g.date}T12:00:00`).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}
        {' · '}{g.site === 'home' ? `at ${ourName}` : `at ${g.opponent}`}{' · '}{r === 'W' ? `${ourName} won` : r === 'L' ? `${g.opponent} won` : 'tie'}
      </p>
      {view.sample && <p className="mt-3 rounded-lg bg-accent-soft px-3 py-2 text-sm text-orange-950">Sample game: the teams and every number here are invented.</p>}

      <div className="mt-5 rounded-xl border border-zinc-200 bg-white p-4">
        {g.sheet ? (
          <>
            <button type="button" disabled={busy} onClick={async () => {
              if (!live) return;
              setBusy(true);
              try { (await scoresheetPdf(live, { includeNames: false, teamName: view.team?.name })).save(sheetFileName(live)); } finally { setBusy(false); }
            }} className="w-full rounded-xl bg-accent px-5 py-4 text-lg font-bold text-white disabled:opacity-50 sm:w-auto">
              {busy ? 'Making the PDF…' : '⬇ Download scoresheets (PDF)'}
            </button>
            <p className="mt-2 text-sm text-zinc-600">{g.sheet.past?.totals ? "Our team's page, re-entered from a paper scoresheet that kept player totals only." : g.sheet.past ? "Our team's page, re-entered from the paper scoresheet." : "Both teams' filled-in pages from the scorer's table."} Jersey numbers only.</p>
          </>
        ) : (
          <p className="text-sm text-zinc-600">This game was entered from totals, so there are no filled-in scoresheets to download.</p>
        )}
      </div>

      {periods > 0 && (
        <div className="mt-5 overflow-x-auto rounded-xl border border-zinc-200 bg-white">
          <table className="num w-full text-sm">
            <thead className="bg-zinc-100 text-xs uppercase tracking-wide text-zinc-600">
              <tr><th className="px-1.5 py-2 sm:px-3 text-left">Period</th>{Array.from({ length: periods }, (_, i) => <th key={i} className="px-1.5 py-2 sm:px-3 text-right">{LABELS[i]}</th>)}<th className="px-1.5 py-2 sm:px-3 text-right">Final</th></tr>
            </thead>
            <tbody className="divide-y divide-zinc-100">
              {([[ourName, g.ourPeriods!.points, g.ourScore], [g.opponent, g.oppPeriods!.points, g.oppScore]] as const).map(([name, pts, fin]) => (
                <tr key={name}><th scope="row" className="px-1.5 py-2 sm:px-3 text-left font-semibold">{name}</th>
                  {Array.from({ length: periods }, (_, i) => <td key={i} className="px-1.5 py-2 sm:px-3 text-right">{pts[i] ?? ''}</td>)}
                  <td className="px-1.5 py-2 sm:px-3 text-right font-bold">{fin}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="mt-5 grid gap-5 md:grid-cols-2">
        <BoxScore title={ourName} lines={box('us')} total={g.ourScore} />
        {live && !g.sheet?.past ? <BoxScore title={g.opponent} lines={box('them')} total={g.oppScore} />
          : <p className="self-start rounded-xl border border-zinc-200 bg-white p-4 text-sm text-zinc-600">{g.opponent}: team totals only for this game.</p>}
      </div>

      <div className="mt-8">
        <SharePanel url={pageUrl} title="Share this game" note="Scan with a phone to open this page, including the scoresheet download." />
      </div>
      {view.team && (
        <p className="mt-6 text-sm text-zinc-500">
          {ourName} season page: <Link to={`/${view.team.slug}`} className="font-medium text-accent underline">bball-scorebook.github.io/{view.team.slug}</Link>
        </p>
      )}
    </main>
  );
}
