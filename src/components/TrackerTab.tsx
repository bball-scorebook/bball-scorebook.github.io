import { useMemo, useState, type ReactNode } from 'react';
import type { Game, Team } from '../stats/types.ts';
import { analyzeGame, bookThemScoring, efg, pct as ratio, seasonTracker, ts, zoneOf, ZONES, type GameAnalysis, type LineupRow, type SeasonPlayer, type TeamAdv } from '../tracker/analysis.ts';
import { bookScoring, correctRecord, type Note } from '../tracker/corrections.ts';
import { courtSVG } from '../tracker/court.ts';
import { jsort, pshort } from '../tracker/track.ts';
import { pct } from './format.ts';
import { gameRules } from '../stats/season.ts';
import { regulation, type RuleProfile } from '../rules/profiles.ts';

// The action tracker's numbers for the coaches (Ben, 2026-12-10): possessions, minutes, plus/minus, lineups, where
// points came from, efficiency and shot charts. Post-game only; never on the official scoresheet PDFs.

/**
 * One game's numbers after the automatic corrections: wherever the tracker disagrees with the scoresheet, the
 * scoresheet wins. `notes` is null when the game has no scoresheet marks to check against.
 */
export function analyze(g: Game): (GameAnalysis & { notes: Note[] | null }) | null {
  if (!g.track) return null;
  const rules = gameRules(g);
  const marks = g.sheet?.marks ?? [];
  if (!marks.length) return { ...analyzeGame(g.track, [], rules), notes: null };
  const { rec, notes } = correctRecord(g.track, bookScoring(marks));
  return { ...analyzeGame(rec, bookThemScoring(marks), rules), notes };
}
const one = (v: number | null) => (v == null ? '—' : v.toFixed(1));
const two = (v: number | null) => (v == null ? '—' : v.toFixed(2));
const signed = (n: number) => (n > 0 ? `+${n}` : `${n}`);

/** Season page tab. */
export function TrackerTab({ team, games }: { team: Team; games: readonly Game[] }) {
  const tracked = useMemo(() => games.flatMap(g => { const a = analyze(g); return a ? [{ id: g.id, a, g }] : []; }), [games]);
  const season = useMemo(() => seasonTracker(tracked.map(({ id, a }) => ({ id, a }))), [tracked]);
  const [pick, setPick] = useState('season');
  const chosen = tracked.find(t => t.id === pick);
  if (!tracked.length) return (
    <section className="rounded-xl border border-zinc-200 bg-white p-5 text-sm text-zinc-600">
      No games tracked yet. When the action tracker (<b>/track</b>) is linked to the live scorebook, its numbers show here after the game is submitted:
      minutes, plus/minus, lineups, points off turnovers, second-chance and fast-break points, shooting efficiency and shot charts.
    </section>
  );
  return (
    <section className="space-y-6">
      <p className="text-sm text-zinc-600">
        From the action tracker: {tracked.length} of {games.length} {games.length === 1 ? 'game' : 'games'} tracked{team.sample ? ' (invented sample data)' : ''}.
        Minutes are estimated from when subs were tapped. These numbers are for coaching; the official scoresheet stays the scorebook's.
      </p>
      <label className="block text-sm"><span className="mr-2 font-semibold">Show</span>
        <select value={pick} onChange={e => setPick(e.target.value)} className="rounded-md border border-zinc-300 bg-white px-2 py-1.5">
          <option value="season">Whole season</option>
          {tracked.map(({ id, g, a }) => <option key={id} value={id}>{g.date} · {g.site === 'home' ? 'vs.' : 'at'} {g.opponent} · {g.ourScore}–{g.oppScore}{a.notes ? ` · ${a.notes.length} ${a.notes.length === 1 ? 'correction' : 'corrections'}` : ''}</option>)}
        </select>
      </label>
      {chosen ? <TrackerGame key={chosen.id} game={chosen.g} /> : (
        <>
          <TeamNumbers t={season.team} games={season.games} />
          <PlayersTable rows={season.players} perGame />
          <CorrectionsSeason games={tracked.map(({ id, g, a }) => ({ id, label: `${g.date.slice(5).replace('-', '/')} ${g.opponent}`, n: a.notes?.length ?? null }))} />
          <Lineups rows={season.lineups} totalMs={season.lineups.reduce((a, l) => a + l.ms, 0)} minutes={season.players.reduce((a, p) => a + p.min, 0) / 5} />
          <ShotChart rules={gameRules(games[0] ?? {})} shots={season.shots} games={tracked.map(({ id, g }) => ({ id, label: `${g.date.slice(5).replace('-', '/')} ${g.opponent}` }))} />
        </>
      )}
    </section>
  );
}

/**
 * One game's tracker numbers, inside the Tracker tab. Not on the game page: that link goes to visiting coaches, and
 * this is our scouting information.
 */
function TrackerGame({ game }: { game: Game }) {
  const a = useMemo(() => analyze(game), [game]);
  const season = useMemo(() => (a ? seasonTracker([{ id: game.id, a }]) : null), [a, game.id]);
  if (!a || !season) return null;
  const byStart = { their_to: 'after their turnover', our_to: 'after our turnover', after_score: 'after our basket', dreb: 'after our miss', tip: 'off the tip', period: 'start of a period', held: 'held ball', loose: 'loose ball', out: 'out of bounds', other: 'other' } as const;
  const their = new Map<string, number>();
  let unmatched = 0;
  for (const x of a.theirScoring) { if (x.j) their.set(`#${x.j}`, (their.get(`#${x.j}`) ?? 0) + x.pts); else unmatched += x.pts; }
  const starts = a.theirScoring.reduce<Record<string, number>>((m, x) => { m[x.start] = (m[x.start] ?? 0) + x.pts; return m; }, {});
  return (
    <section className="space-y-6">
      <TeamNumbers t={season.team} games={1} />
      <PlayersTable rows={season.players} />
      <Lineups rows={season.lineups} totalMs={season.lineups.reduce((x, l) => x + l.ms, 0)} minutes={season.players.reduce((x, p) => x + p.min, 0) / 5} />
      <ShotChart rules={gameRules(game)} shots={season.shots} />
      {a.notes && <Corrections notes={a.notes} />}
      {a.theirScoring.length > 0 && (
        <div>
          <h3 className="mb-2 font-semibold">Their scoring</h3>
          <dl className="grid gap-1 text-sm text-zinc-700 sm:grid-cols-[13rem_1fr]">
            <dt className="font-semibold">By jersey (scorebook)</dt>
            <dd>{[...their].sort((x, y) => y[1] - x[1]).map(([j, p]) => `${j} ${p}`).join(' · ') || '—'}{unmatched ? ` · ${unmatched} not matched to a scorebook mark` : ''}</dd>
            <dt className="font-semibold">How the possession started</dt>
            <dd>{Object.entries(starts).sort((x, y) => y[1] - x[1]).map(([k, p]) => `${byStart[k as keyof typeof byStart]} ${p}`).join(' · ')}</dd>
          </dl>
        </div>
      )}
    </section>
  );
}

/**
 * The corrections made to match the scoresheet (Ben, 2026-12-10). Many in one game means the tracking was hard to
 * keep up with: trust the passing numbers less.
 */
function Corrections({ notes }: { notes: Note[] }) {
  return (
    <div>
      <h3 className="mb-1 font-semibold">Matched to the scoresheet: {notes.length} {notes.length === 1 ? 'correction' : 'corrections'}</h3>
      {notes.length === 0 ? <p className="text-sm text-zinc-600">The tracker's scoring agreed with the scoresheet everywhere.</p> : (
        <>
          <p className="mb-2 text-sm text-zinc-600">The scoresheet is the book of record, so where the tracker disagreed, the numbers above use the scoresheet. The tracker's own taps are kept as they were.</p>
          <ul className="space-y-1 text-sm text-zinc-700">
            {notes.map((n, i) => <li key={i} className="rounded-md bg-zinc-100 px-3 py-1.5">{n.text}</li>)}
          </ul>
        </>
      )}
    </div>
  );
}

function CorrectionsSeason({ games: all }: { games: { id: string; label: string; n: number | null }[] }) {
  const games = all.flatMap(g => (g.n == null ? [] : [{ ...g, n: g.n }]));
  if (!games.length) return null;
  const total = games.reduce((a, g) => a + g.n, 0);
  return (
    <div>
      <h3 className="mb-1 font-semibold">Corrections to match the scoresheet</h3>
      <p className="text-sm text-zinc-600">
        {total === 0 ? 'None: the tracker agreed with the scoresheet in every game.' : `${total} in ${games.length} ${games.length === 1 ? 'game' : 'games'}. Pick a game above to see each one. A game with many means the passing numbers deserve less trust.`}
      </p>
      {total > 0 && <p className="mt-1 text-sm text-zinc-700">{games.map(g => `${g.label} ${g.n}`).join(' · ')}</p>}
    </div>
  );
}

function Stat({ label, value, sub, title }: { label: string; value: ReactNode; sub?: ReactNode; title: string }) {
  return (
    <div className="rounded-xl border border-zinc-200 bg-white px-4 py-3" title={title}>
      <p className="text-xs font-semibold uppercase tracking-wide text-zinc-500">{label}</p>
      <p className="num text-2xl font-bold">{value}</p>
      {sub && <p className="text-xs text-zinc-500">{sub}</p>}
    </div>
  );
}

function TeamNumbers({ t, games }: { t: TeamAdv; games: number }) {
  const pg = (n: number) => (games > 1 ? (n / games).toFixed(1) : String(n));
  return (
    <div>
      <h3 className="mb-2 font-semibold">Team{games > 1 ? ' (per game)' : ''}</h3>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Points per possession" value={two(ratio(t.ptsUs, t.possUs))} sub={`Them ${two(ratio(t.ptsThem, t.possThem))}`} title="Points scored ÷ possessions (a possession lasts until the other team gets the ball)" />
        <Stat label="Possessions" value={pg(t.possUs)} sub={`Them ${pg(t.possThem)}`} title="Times each team had the ball" />
        <Stat label="Turnover %" value={pct(ratio(t.tos, t.possUs))} sub={`${pg(t.tos)} turnovers`} title="Share of our possessions that ended in a turnover" />
        <Stat label="Off. rebound %" value={pct(ratio(t.orebs, t.orebs + t.theirDreb))} sub={`${pg(t.orebs)} offensive rebounds`} title="Our misses we rebounded ÷ (ours + theirs)" />
        <Stat label="Points off turnovers" value={pg(t.offTO.us)} sub={`Them ${pg(t.offTO.them)}`} title="Points on possessions that started with the other team's turnover" />
        <Stat label="Second-chance points" value={pg(t.second.us)} title="Points after one of our offensive rebounds" />
        <Stat label="Fast-break points" value={pg(t.fast.us)} title="Baskets within 6 seconds of a rebound, steal or loose ball" />
        <Stat label="Points in the paint" value={pg(t.paint)} title="Made 2s tapped inside the lane" />
      </div>
    </div>
  );
}

type PKey = 'j' | 'min' | 'pm' | 'pts' | 'efg' | 'ts' | 'ast' | 'to' | 'ato' | 'stl' | 'dfl' | 'blk' | 'chg' | 'held' | 'or' | 'dr' | 'touches' | 'hold';
function PlayersTable({ rows, perGame }: { rows: SeasonPlayer[]; perGame?: boolean }) {
  const [sort, setSort] = useState<{ key: PKey; desc: boolean }>({ key: 'min', desc: true });
  const avg = (p: SeasonPlayer, n: number) => (perGame ? n / p.games : n);
  const cols: { key: PKey; label: string; title: string; v: (p: SeasonPlayer) => number | null; show: (p: SeasonPlayer) => ReactNode }[] = [
    { key: 'min', label: perGame ? 'MIN/G' : 'MIN', title: 'Minutes on the floor (estimated)', v: p => (p.minGames ? p.min / (perGame ? p.minGames : 1) : null), show: p => one(p.minGames ? p.min / (perGame ? p.minGames : 1) : null) },
    { key: 'pm', label: '+/-', title: 'Points for minus points against while on the floor', v: p => p.pm, show: p => signed(p.pm) },
    { key: 'pts', label: perGame ? 'PTS/G' : 'PTS', title: 'Points', v: p => avg(p, p.pts), show: p => (perGame ? one(avg(p, p.pts)) : p.pts) },
    { key: 'efg', label: 'eFG%', title: 'Effective field-goal %: a 3 counts one and a half makes', v: p => efg(p.fgm, p.tpm, p.fga), show: p => pct(efg(p.fgm, p.tpm, p.fga)) },
    { key: 'ts', label: 'TS%', title: 'True shooting %: points per shooting chance, free throws included', v: p => ts(p.pts, p.fga, p.fta), show: p => pct(ts(p.pts, p.fga, p.fta)) },
    { key: 'ast', label: 'AST', title: 'Assists (the pass right before a made basket)', v: p => p.ast, show: p => p.ast },
    { key: 'to', label: 'TO', title: 'Turnovers', v: p => p.to, show: p => p.to },
    { key: 'ato', label: 'A/TO', title: 'Assists per turnover', v: p => ratio(p.ast, p.to), show: p => (p.to ? two(ratio(p.ast, p.to)) : p.ast ? '∞' : '—') },
    { key: 'stl', label: 'STL', title: 'Steals', v: p => p.stl, show: p => p.stl },
    { key: 'dfl', label: 'DEFL', title: 'Deflections', v: p => p.dfl, show: p => p.dfl },
    { key: 'blk', label: 'BLK', title: 'Blocked shots', v: p => p.blk, show: p => p.blk },
    { key: 'chg', label: 'CHG', title: 'Charges taken', v: p => p.chg, show: p => p.chg },
    { key: 'held', label: 'HELD', title: 'Held balls: + tied them up on defense, − tied up with the ball', v: p => p.hbF - p.hbL, show: p => `+${p.hbF}/−${p.hbL}` },
    { key: 'or', label: 'OREB', title: 'Offensive rebounds', v: p => p.or, show: p => p.or },
    { key: 'dr', label: 'DREB', title: 'Defensive rebounds', v: p => p.dr, show: p => p.dr },
    { key: 'touches', label: 'TOUCH', title: 'Times the player had the ball', v: p => p.touches, show: p => p.touches },
    { key: 'hold', label: 'SEC/T', title: 'Seconds held per touch', v: p => ratio(p.holdMs / 1000, p.touches), show: p => one(ratio(p.holdMs / 1000, p.touches)) },
  ];
  const val = (p: SeasonPlayer) => (sort.key === 'j' ? -parseInt(p.j, 10) : cols.find(c => c.key === sort.key)!.v(p) ?? -Infinity);
  const sorted = [...rows].sort((a, b) => ((sort.desc ? -1 : 1) * (val(a) - val(b))) || jsort(a.j, b.j));
  const head = (key: PKey, label: string, title: string) => (
    <th key={key} title={title} aria-sort={sort.key === key ? (sort.desc ? 'descending' : 'ascending') : 'none'} className="px-2 py-2 text-right">
      <button type="button" className="font-semibold uppercase" onClick={() => setSort(s => (s.key === key ? { key, desc: !s.desc } : { key, desc: true }))}>{label}{sort.key === key ? (sort.desc ? ' ↓' : ' ↑') : ''}</button>
    </th>
  );
  return (
    <div>
      <h3 className="mb-2 font-semibold">Players</h3>
      <div className="overflow-x-auto rounded-xl border border-zinc-200 bg-white">
        <table className="num w-full min-w-[900px] text-sm">
          <thead className="bg-zinc-100 text-xs tracking-wide text-zinc-600">
            <tr><th className="sticky left-0 z-10 bg-zinc-100 px-3 py-2 text-left">No.</th>{perGame && <th className="px-2 py-2 text-right">GP</th>}{cols.map(c => head(c.key, c.label, c.title))}</tr>
          </thead>
          <tbody>
            {sorted.map(p => (
              <tr key={p.j} className="border-t border-zinc-100">
                <td className="sticky left-0 bg-white px-3 py-1.5 text-left font-semibold">#{p.j}</td>
                {perGame && <td className="px-2 py-1.5 text-right">{p.games}</td>}
                {cols.map(c => <td key={c.key} className={`px-2 py-1.5 text-right ${c.key === 'pm' ? (p.pm > 0 ? 'text-emerald-700' : p.pm < 0 ? 'text-red-700' : '') : ''}`}>{c.show(p)}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function Lineups({ rows, totalMs, minutes }: { rows: LineupRow[]; totalMs: number; minutes: number }) {
  const [all, setAll] = useState(false);
  if (!rows.length) return null;
  const shown = all ? rows : rows.slice(0, 6);
  return (
    <div>
      <h3 className="mb-2 font-semibold">Lineups</h3>
      <p className="mb-2 text-xs text-zinc-500">Every group of five that played together. Minutes are their share of the tapped time; points per possession are for and against.</p>
      <div className="overflow-x-auto rounded-xl border border-zinc-200 bg-white">
        <table className="num w-full min-w-[620px] text-sm">
          <thead className="bg-zinc-100 text-xs uppercase tracking-wide text-zinc-600">
            <tr><th className="px-3 py-2 text-left">Five</th><th className="px-2 py-2 text-right">MIN</th><th className="px-2 py-2 text-right">PTS</th><th className="px-2 py-2 text-right">+/-</th><th className="px-2 py-2 text-right">PPP for</th><th className="px-2 py-2 text-right">PPP against</th></tr>
          </thead>
          <tbody>
            {shown.map(l => (
              <tr key={l.five.join()} className="border-t border-zinc-100">
                <td className="px-3 py-1.5 text-left font-semibold">{l.five.map(j => `#${j}`).join(' ')}</td>
                <td className="px-2 py-1.5 text-right">{totalMs ? one(l.ms / totalMs * minutes) : '—'}</td>
                <td className="px-2 py-1.5 text-right">{l.pf}–{l.pa}</td>
                <td className={`px-2 py-1.5 text-right ${l.pf > l.pa ? 'text-emerald-700' : l.pf < l.pa ? 'text-red-700' : ''}`}>{signed(l.pf - l.pa)}</td>
                <td className="px-2 py-1.5 text-right">{two(ratio(l.pf, l.possFor))}</td>
                <td className="px-2 py-1.5 text-right">{two(ratio(l.pa, l.possAgainst))}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {rows.length > 6 && <button type="button" className="mt-2 text-sm font-semibold text-accent underline" onClick={() => setAll(x => !x)}>{all ? 'Show fewer' : `Show all ${rows.length}`}</button>}
    </div>
  );
}

type ChartShot = GameAnalysis['shots'][number] & { game?: string };
function ShotChart({ shots, games, rules }: { shots: ChartShot[]; games?: { id: string; label: string }[]; rules: RuleProfile }) {
  // Tracker periods count from 1: the first half is periods 1 .. halftimeAfter + 1 (COMSAC: P1-P3).
  const half = rules.halftimeAfter + 1, reg = regulation(rules);
  const range = (a: number, b: number) => (a === b ? pshort(a, rules) : `${pshort(a, rules)}–${pshort(b, rules)}`);
  const [who, setWho] = useState('team');
  const [per, setPer] = useState('all');
  const [game, setGame] = useState('all');
  const players = [...new Set(shots.map(s => s.j))].sort(jsort);
  const pers = [...new Set(shots.map(s => s.per))].sort((a, b) => a - b);
  const keep = shots.filter(s => s.x != null && !(s.fouled && !s.made)
    && (who === 'team' || s.j === who)
    && (per === 'all' || (per === 'h1' ? s.per <= half : per === 'h2' ? s.per > half : s.per === +per))
    && (game === 'all' || s.game === game));
  const z = ZONES.map(([k, label]) => { const zs = keep.filter(s => zoneOf(s) === k); return { k, label, m: zs.filter(s => s.made).length, a: zs.length }; });
  const sel = 'rounded-md border border-zinc-300 bg-white px-2 py-1.5 text-sm';
  return (
    <div>
      <h3 className="mb-2 font-semibold">Shot chart</h3>
      <div className="mb-3 flex flex-wrap gap-2">
        <select className={sel} value={who} onChange={e => setWho(e.target.value)} aria-label="Player"><option value="team">Whole team</option>{players.map(j => <option key={j} value={j}>#{j}</option>)}</select>
        <select className={sel} value={per} onChange={e => setPer(e.target.value)} aria-label="Period">
          <option value="all">All periods</option><option value="h1">1st half ({range(1, half)})</option><option value="h2">2nd half ({range(half + 1, reg)}, OT)</option>
          {pers.map(p => <option key={p} value={p}>{pshort(p, rules)}</option>)}
        </select>
        {games && games.length > 1 && <select className={sel} value={game} onChange={e => setGame(e.target.value)} aria-label="Game"><option value="all">All games</option>{games.map(g => <option key={g.id} value={g.id}>{g.label}</option>)}</select>}
      </div>
      <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_260px]">
        <div className="rounded-xl border border-zinc-200 bg-white p-2" dangerouslySetInnerHTML={{ __html: courtSVG({ rot: 0, style: 'gym', chart: keep }) }} />
        <div>
          <table className="num w-full text-sm">
            <thead className="text-xs uppercase tracking-wide text-zinc-500"><tr><th className="py-1 text-left">Zone</th><th className="py-1 text-right">Made</th><th className="py-1 text-right">%</th></tr></thead>
            <tbody>
              {z.map(r => <tr key={r.k} className="border-t border-zinc-100"><td className="py-1.5">{r.label}</td><td className="py-1.5 text-right">{r.m}–{r.a}</td><td className="py-1.5 text-right">{pct(ratio(r.m, r.a))}</td></tr>)}
              <tr className="border-t-2 border-zinc-200 font-semibold"><td className="py-1.5">All shots</td><td className="py-1.5 text-right">{keep.filter(s => s.made).length}–{keep.length}</td><td className="py-1.5 text-right">{pct(ratio(keep.filter(s => s.made).length, keep.length))}</td></tr>
            </tbody>
          </table>
          <p className="mt-2 text-xs text-zinc-500">● made · ✕ missed. Misses that drew a shooting foul are left out. Corner 3s: taken within 14 ft of the baseline.</p>
        </div>
      </div>
    </div>
  );
}

