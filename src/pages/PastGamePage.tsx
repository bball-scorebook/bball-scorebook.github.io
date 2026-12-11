import { useCallback, useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import type { LiveGame, Period, RosterEntry } from '../live/game.ts';
import * as G from '../live/game.ts';
import { listOurTeams, loadGame, newId, saveGame } from '../live/storage.ts';
import { scoresheetPdf, sheetFileName } from '../export/sheetPdf.ts';
import { TEAM_FOUL_BOXES, type Kept, type TeamTotals } from '../stats/types.ts';
import { listTeams, type TeamRecord } from '../data/editor.ts';
import { isOvertime, regulation, runningMax, type RuleProfile } from '../rules/profiles.ts';

/**
 * Past game: recreate a paper scoresheet after the fact. Player marks go in by
 * period in any order; the running score and team fouls are entered on their own,
 * as kept on paper; the opponent is team totals only. Saved on this laptop after
 * every click, then submitted through the usual review screen.
 */

/**
 * The sheet's period columns and their labels, from the game's rule profile: regulation, then the overtimes shown
 * (COMSAC: 1st-5th and OT; MHSAA: 1st-4th and OT, with "+" opening OT1, OT2... as in live scoring).
 */
const columns = (g: LiveGame) => {
  const rules = G.rulesOfGame(g);
  const PERIODS = Array.from({ length: regulation(rules) + G.overtimesShown(g) }, (_, i) => i);
  return { PERIODS, LABEL: PERIODS.map(p => G.periodName(g, p)) };
};
/** "2nd period" / "3rd quarter"; overtime is just "OT" under quarters. */
const periodWords = (rules: RuleProfile, label: string, p: number) =>
  `${label}${rules.periodWord === 'quarter' && isOvertime(rules, p) ? '' : ` ${rules.periodWord}`}`;
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

type Cell = { row: number; period: Period };

/** Start a past game and open it. */
/** Starts a past game. From a team card on the Scorekeeper page, that team's season is the one its roster loads from. */
export function startPastGame(navigate: (to: string) => void, season?: { teamId: string; seasonId: string }) {
  if (season) { try { localStorage.setItem(PICK, JSON.stringify(season)); } catch { /* fine */ } }
  const g = G.newPastGame(newId(), new Date());
  saveGame(g);
  navigate(`/past/${g.id}`);
}

export function PastGamePage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [g, setG] = useState<LiveGame | null>(() => (id ? loadGame(id) : null));
  const [saveError, setSaveError] = useState(false);
  const update = useCallback((fn: (x: LiveGame) => LiveGame) => {
    setG(prev => {
      if (!prev) return prev;
      const next = fn(prev);
      setSaveError(!saveGame(next));
      return next;
    });
  }, []);

  useEffect(() => { if (!id) startPastGame(p => navigate(p, { replace: true })); }, [id, navigate]);
  useEffect(() => { if (id) setG(loadGame(id)); }, [id]);

  if (!id) return null;
  if (!g || !g.past) {
    return (
      <main className="mx-auto max-w-3xl px-4 py-8">
        <p className="text-zinc-700">That past game is not on this laptop.</p>
        <Link to="/live" className="mt-3 inline-block font-semibold text-accent underline">Back to the game list</Link>
      </main>
    );
  }
  return <PastEditor g={g} update={update} saveError={saveError} onSubmit={() => navigate(`/scorekeeper/submit/${g.id}`)} />;
}

function PastEditor({ g, update, saveError, onSubmit }: {
  g: LiveGame; update: (fn: (x: LiveGame) => LiveGame) => void; saveError: boolean; onSubmit: () => void;
}) {
  const past = g.past!;
  const rules = G.rulesOfGame(g);
  const { PERIODS, LABEL } = columns(g);
  const canAddOt = G.overtimesShown(g) < rules.overtime.slots;
  const roster = g.rosters.us;
  const lines = roster.map(r => G.lineFor(g, 'us', r.jersey));
  const total = G.score(g, 'us');
  const pts = PERIODS.map(p => g.marks.filter(m => m.side === 'us' && m.period === p).reduce((s, m) => s + G.markPoints(m), 0));
  const checks = G.pastChecks(g);
  const [cell, setCell] = useState<Cell | null>(null);
  const jerseyAt = (c: Cell | null) => (c ? roster[c.row]?.jersey : undefined);

  const add = (what: 2 | 3 | 'made' | 'missed') => {
    const j = jerseyAt(cell);
    if (cell && j) update(x => G.addPastMark(x, 'us', j, cell.period, what));
  };
  const removeLast = () => {
    const j = jerseyAt(cell);
    if (cell && j) update(x => G.removeLastPastMark(x, 'us', j, cell.period));
  };
  const move = (dr: number, dp: number) => setCell(c => {
    if (!c) return { row: 0, period: 0 };
    return { row: Math.max(0, Math.min(roster.length - 1, c.row + dr)), period: Math.max(0, Math.min(PERIODS.length - 1, c.period + dp)) as Period };
  });
  const onKey = (e: ReactKeyboardEvent) => {
    if (!cell) return;
    const k = e.key;
    if (k === '2') add(2);
    else if (k === '3') add(3);
    else if (k === '1' || k === '+') add('made');
    else if (k === '0' || k === '-') add('missed');
    else if (k === 'Backspace' || k === 'Delete') removeLast();
    else if (k === 'ArrowRight' || k === 'Tab' && !e.shiftKey) move(0, 1);
    else if (k === 'ArrowLeft' || k === 'Tab' && e.shiftKey) move(0, -1);
    else if (k === 'ArrowDown' || k === 'Enter') move(1, 0);
    else if (k === 'ArrowUp') move(-1, 0);
    else if (k === 'Escape') setCell(null);
    else return;
    e.preventDefault();
  };
  // Keep keyboard focus on the selected box, so moving with the keys shows where you are.
  const gridRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (cell) gridRef.current?.querySelector<HTMLButtonElement>(`button[data-cell="${cell.row}-${cell.period}"]`)?.focus();
  }, [cell]);

  return (
    <main className="mx-auto max-w-6xl px-4 pb-20 pt-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <Link to="/live" className="text-sm font-medium text-zinc-500 hover:text-zinc-800">Games on this laptop</Link>
          <h1 className="text-2xl font-bold tracking-tight">Past game <span className="text-base font-medium text-zinc-500">from a paper scoresheet</span></h1>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <ExportButton g={g} />
          <button type="button" onClick={onSubmit} disabled={!roster.length || !g.themName.trim()}
            className="rounded-lg bg-accent px-4 py-2 font-semibold text-white disabled:opacity-40">Review and submit</button>
        </div>
      </div>
      {saveError && <p role="alert" className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">This browser would not save the game. Free up space or allow site storage, then click again.</p>}
      <p className="mt-2 text-sm text-zinc-600">
        Copy the sheet in any order. Saved on this laptop after every click; names stay here. Submitting sends jersey numbers only.
      </p>

      <Setup g={g} update={update} />

      <SheetKind g={g} update={update} />

      {G.isTotalsSheet(g) ? (
        <div className="mt-5 grid gap-5 xl:grid-cols-[3fr_2fr]">
          <Totals g={g} update={update} />
          <div><Opponent g={g} update={update} /></div>
        </div>
      ) : (<>
      {/* Player rows */}
      <section className="mt-5 rounded-xl border border-zinc-200 bg-white p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-bold">{g.usName || 'Our team'}: players</h2>
          <MarkToolbar cell={cell} jersey={jerseyAt(cell)} onAdd={add} onRemove={removeLast} where={cell ? periodWords(rules, LABEL[cell.period] ?? '', cell.period) : ''} word={rules.periodWord} />
        </div>
        {roster.length === 0 ? (
          <p className="mt-3 text-sm text-zinc-500">Add the roster above (jersey numbers) to start.</p>
        ) : (
          <div ref={gridRef} className="mt-3 overflow-x-auto" onKeyDown={onKey}>
            <table className="num w-full border-collapse text-sm">
              <thead className="text-xs text-zinc-500">
                <tr>
                  <th className="px-1 text-left font-medium">No.</th>
                  <th className="px-1 font-medium">{capital(rules.periodWord)}s played</th>
                  <th className="px-1 font-medium">Fouls</th>
                  <th className="px-1 font-medium">Tech</th>
                  {PERIODS.map(p => <th key={p} className="px-1 font-medium">{LABEL[p]}{canAddOt && p === PERIODS.length - 1 && (
                    <button type="button" onClick={() => update(G.addOvertime)} title="Add another overtime" aria-label="Add another overtime"
                      className="ml-1 rounded border border-zinc-300 px-1 font-bold text-accent hover:bg-zinc-100">+</button>)}</th>)}
                  <th className="px-1 font-medium">2s</th><th className="px-1 font-medium">3s</th>
                  <th className="px-1 font-medium">FTA</th><th className="px-1 font-medium">FTM</th><th className="px-1 font-medium">TP</th>
                </tr>
              </thead>
              <tbody>
                {roster.map((r, row) => {
                  const l = lines[row];
                  return (
                    <tr key={r.jersey} className="border-t border-zinc-100">
                      <th scope="row" className="px-1 py-1 text-left">
                        <span className="text-base font-bold">#{r.jersey}</span>
                        {r.name && <span className="ml-1 text-xs font-normal text-zinc-500">{r.name}</span>}
                      </th>
                      <td className="px-1 py-1">
                        <div className="flex gap-0.5">
                          {PERIODS.map(p => {
                            const on = l.playedIn.includes(p);
                            return (
                              <button key={p} type="button" aria-pressed={on} title={`#${r.jersey} played the ${LABEL[p]}`}
                                onClick={() => update(x => G.togglePlayedIn(x, 'us', r.jersey, p))}
                                className={`h-7 w-7 rounded border text-xs font-semibold ${on ? 'border-zinc-900 bg-zinc-900 text-white' : 'border-zinc-300 text-zinc-500 hover:bg-zinc-100'} ${isOvertime(rules, p) ? 'ml-1' : ''}`}>
                                {isOvertime(rules, p) ? LABEL[p] : p + 1}
                              </button>
                            );
                          })}
                        </div>
                      </td>
                      <td className="px-1 py-1"><CountBoxes n={l.fouls} max={G.MAX_PERSONAL} label={`#${r.jersey} personal fouls`} prefix="P" warnAt={4}
                        onSet={n => update(x => G.setFoulCount(x, 'us', r.jersey, 'foul', n))} /></td>
                      <td className="px-1 py-1"><CountBoxes n={l.techs} max={G.MAX_TECHS} label={`#${r.jersey} technicals`} prefix="T"
                        onSet={n => update(x => G.setFoulCount(x, 'us', r.jersey, 'tech', n))} /></td>
                      {PERIODS.map(p => {
                        const here = g.marks.filter(m => (m.kind === 'fg' || m.kind === 'ft') && m.side === 'us' && m.jersey === r.jersey && m.period === p);
                        const sel = cell?.row === row && cell.period === p;
                        return (
                          <td key={p} className="px-0.5 py-1">
                            <button type="button" data-cell={`${row}-${p}`} onClick={() => setCell({ row, period: p })} aria-label={`#${r.jersey}, ${periodWords(rules, LABEL[p], p)}: ${describe(here)}`}
                              className={`flex h-8 w-full min-w-16 items-center gap-1 rounded border px-1 text-left text-xs ${sel ? 'border-accent ring-2 ring-accent' : 'border-zinc-200 hover:border-zinc-400'}`}>
                              <MarksView marks={here} />
                            </button>
                          </td>
                        );
                      })}
                      <td className="px-1 text-center">{l.fg2}</td><td className="px-1 text-center">{l.fg3}</td>
                      <td className="px-1 text-center">{l.fta}</td><td className="px-1 text-center">{l.ftm}</td>
                      <td className="px-1 text-center font-bold">{l.points}</td>
                    </tr>
                  );
                })}
                <tr className="border-t-2 border-zinc-300 font-semibold">
                  <th scope="row" className="px-1 py-1 text-left" colSpan={4}>Points by {rules.periodWord}</th>
                  {PERIODS.map(p => <td key={p} className="px-1 text-center">{pts[p] || (isOvertime(rules, p) ? '' : 0)}</td>)}
                  <td className="px-1 text-center">{lines.reduce((s, l) => s + l.fg2, 0)}</td>
                  <td className="px-1 text-center">{lines.reduce((s, l) => s + l.fg3, 0)}</td>
                  <td className="px-1 text-center">{lines.reduce((s, l) => s + l.fta, 0)}</td>
                  <td className="px-1 text-center">{lines.reduce((s, l) => s + l.ftm, 0)}</td>
                  <td className="px-1 text-center text-base">{total}</td>
                </tr>
              </tbody>
            </table>
            <ScoreBoxes pts={pts} rules={rules} />
          </div>
        )}
      </section>

      <div className="mt-5 grid gap-5 lg:grid-cols-2">
        <TeamFouls g={g} fouls={past.teamFouls} onSet={(p, n) => update(x => G.setPastTeamFouls(x, p, n))}
          coachTechs={g.marks.filter(m => m.side === 'us' && m.kind === 'coachTech').length}
          onCoachTechs={n => update(x => G.setCoachTechCount(x, 'us', n))} />
        <Opponent g={g} update={update} />
      </div>

      <RunningScore running={past.running} total={total} max={runningMax(rules)} onToggle={n => update(x => G.toggleRunning(x, n))} />
      </>)}

      <section className="mt-5 rounded-xl border border-zinc-200 bg-white p-4">
        <h2 className="font-bold">Check against the paper</h2>
        {checks.length === 0
          ? <p className="mt-2 text-sm text-emerald-800">Nothing to flag. {G.isTotalsSheet(g) ? "Compare each player's row and the team total with the sheet" : "Compare the points by period with the sheet's score boxes"}, then submit.</p>
          : <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-amber-900">{checks.map(c => <li key={c.text}>{c.text}</li>)}</ul>}
        <p className="mt-2 text-xs text-zinc-500">These only flag; nothing is changed. The review screen after "Review and submit" runs the usual scoresheet checks too.</p>
      </section>
    </main>
  );
}

/** What the paper sheet kept: everything by period, or each player's totals with the stats ticked. */
function SheetKind({ g, update }: { g: LiveGame; update: (fn: (x: LiveGame) => LiveGame) => void }) {
  const mode = G.isTotalsSheet(g) ? 'totals' : 'full';
  const kept = G.sheetKept(g);
  const word = G.rulesOfGame(g).periodWord;
  const opts = [
    ['full', 'Full sheet', `Baskets and free throws by ${word}, ${word}s played, fouls, running score`],
    ['totals', 'Player totals', 'Each player\'s totals with nothing by period (e.g. an away scorekeeper\'s sheet)'],
  ] as const;
  const box = (k: keyof Kept, label: string, note: string) => (
    <label className="flex items-start gap-2 text-sm">
      <input type="checkbox" checked={kept[k]} onChange={e => update(x => G.setPastKept(x, { ...G.sheetKept(x), [k]: e.target.checked }))} className="mt-1 h-4 w-4" />
      <span><span className="font-semibold">{label}</span> <span className="text-xs text-zinc-500">{note}</span></span>
    </label>
  );
  return (
    <fieldset className="mt-4 rounded-xl border border-zinc-200 bg-white p-4">
      <legend className="px-1 font-bold">What does the paper sheet have?</legend>
      <div className="flex flex-wrap gap-2">
        {opts.map(([v, label, note]) => (
          <button key={v} type="button" aria-pressed={mode === v} onClick={() => update(x => G.setPastMode(x, v))}
            className={`max-w-xs rounded-lg border px-3 py-2 text-left text-sm ${mode === v ? 'border-zinc-900 bg-zinc-900 text-white' : 'border-zinc-300 hover:bg-zinc-50'}`}>
            <span className="block font-semibold">{label}</span>
            <span className={`block text-xs ${mode === v ? 'text-zinc-200' : 'text-zinc-500'}`}>{note}</span>
          </button>
        ))}
      </div>
      {mode === 'totals' && (
        <div className="mt-3 space-y-1.5 border-t border-zinc-100 pt-3">
          <p className="text-sm text-zinc-700">Which totals can you trust on this sheet? Points are always entered.</p>
          {box('shooting', '2s, 3s and free throws (FTA, FTM)', 'points add up from these')}
          {box('fouls', 'Personal fouls and technicals', '')}
          <p className="pt-1 text-xs text-zinc-600">
            Ticked stats count in the season numbers. Unticked ones are left out for this game, not counted as zeros.
            Periods played, points by period and team fouls are never taken from this kind of sheet, so the per-period rates and the By Period tab leave it out.
          </p>
        </div>
      )}
    </fieldset>
  );
}

type TotalField = keyof Omit<G.PastTotals, 'out'>;

/** Totals sheets: one row per roster player, a column for each ticked stat, and a Played box. */
function Totals({ g, update }: { g: LiveGame; update: (fn: (x: LiveGame) => LiveGame) => void }) {
  const roster = g.rosters.us;
  const kept = G.sheetKept(g);
  const cols: [TotalField, string][] = [
    ...(kept.shooting ? [['fg2', '2s'], ['fg3', '3s'], ['fta', 'FTA'], ['ftm', 'FTM']] as [TotalField, string][] : [['points', 'Points']] as [TotalField, string][]),
    ...(kept.fouls ? [['fouls', 'P'], ['techs', 'T']] as [TotalField, string][] : []),
  ];
  const lines = roster.map(r => G.lineFor(g, 'us', r.jersey));
  const played = lines.filter(l => l.inGame);
  const ref = useRef<HTMLTableSectionElement>(null);
  const focus = (row: number, col: number) => ref.current?.querySelector<HTMLInputElement>(`input[data-cell="${row}-${col}"]`)?.focus();
  const sum = (f: 'fg2' | 'fg3' | 'fta' | 'ftm' | 'fouls' | 'techs') => played.reduce((s, l) => s + l[f], 0);
  return (
    <section className="rounded-xl border border-zinc-200 bg-white p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="font-bold">{g.usName || 'Our team'}: player totals</h2>
        <span className="num text-sm text-zinc-600">Total <b className="text-base text-zinc-900">{G.score(g, 'us')}</b> · {played.length} played</span>
      </div>
      <p className="mt-1 text-xs text-zinc-500">Everyone is counted as having played; untick Played for anyone who didn't. Enter or arrows move between boxes.</p>
      {roster.length === 0 ? (
        <p className="mt-3 text-sm text-zinc-500">Add the roster above (jersey numbers) to start.</p>
      ) : (
        <div className="mt-2 overflow-x-auto">
          <table className="num w-full text-sm">
            <thead className="text-xs text-zinc-500">
              <tr>
                <th className="px-1 text-left font-medium">No.</th>
                <th className="px-1 font-medium">Played</th>
                {cols.map(([k, label]) => <th key={k} className="px-1 text-right font-medium">{label}</th>)}
                {kept.shooting && <th className="px-1 text-right font-medium">TP</th>}
              </tr>
            </thead>
            <tbody ref={ref}>
              {roster.map((r, row) => {
                const l = lines[row];
                const t = g.past?.totals?.[r.jersey] ?? {};
                return (
                  <tr key={r.jersey} className={`border-t border-zinc-100 ${l.inGame ? '' : 'text-zinc-400'}`}>
                    <th scope="row" className="px-1 py-1 text-left">
                      <span className="text-base font-bold">#{r.jersey}</span>
                      {r.name && <span className="ml-1 text-xs font-normal text-zinc-500">{r.name}</span>}
                    </th>
                    <td className="px-1 py-1 text-center">
                      <input type="checkbox" checked={!!l.inGame} aria-label={`#${r.jersey} played`} onChange={e => update(x => G.setPastPlayed(x, r.jersey, e.target.checked))} className="h-4 w-4" />
                    </td>
                    {cols.map(([k, label], col) => (
                      <td key={k} className="px-1 py-1 text-right">
                        <input type="text" inputMode="numeric" pattern="[0-9]*" data-cell={`${row}-${col}`} aria-label={`#${r.jersey} ${label}`} disabled={!l.inGame}
                          value={t[k] === undefined ? '' : String(t[k])} placeholder="0"
                          onFocus={e => e.currentTarget.select()}
                          onChange={e => { const v = e.target.value.replace(/\D/g, '').slice(0, 3); update(x => G.setPastTotal(x, r.jersey, k, v === '' ? 0 : Number(v))); }}
                          onKeyDown={e => {
                            const moves: Record<string, [number, number]> = { Enter: [1, 0], ArrowDown: [1, 0], ArrowUp: [-1, 0], ArrowRight: [0, 1], ArrowLeft: [0, -1] };
                            const m = moves[e.key];
                            if (m) { e.preventDefault(); focus(row + m[0], col + m[1]); }
                          }}
                          className={`w-14 rounded-md border px-2 py-1 text-right font-semibold disabled:bg-zinc-50 ${(k === 'fouls' && (t.fouls ?? 0) >= 4) ? 'border-orange-400' : 'border-zinc-300'}`} />
                      </td>
                    ))}
                    {kept.shooting && <td className="px-1 py-1 text-right font-bold">{l.inGame ? l.points : ''}</td>}
                  </tr>
                );
              })}
              <tr className="border-t-2 border-zinc-300 font-semibold">
                <th scope="row" className="px-1 py-1 text-left" colSpan={2}>Team</th>
                {cols.map(([k]) => <td key={k} className="px-1 py-1 text-right pr-3">{k === 'points' ? G.score(g, 'us') : sum(k)}</td>)}
                {kept.shooting && <td className="px-1 py-1 text-right text-base">{G.score(g, 'us')}</td>}
              </tr>
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

const describe = (ms: G.Mark[]) => {
  const parts = ms.map(m => (m.kind === 'fg' ? String(m.value) : m.kind === 'ft' ? (m.made ? 'free throw made' : 'free throw missed') : ''));
  return parts.length ? parts.join(', ') : 'empty';
};

/** Baskets as numbers; free throws as circles, an X inside when made (like the Norup sheet). */
function MarksView({ marks }: { marks: G.Mark[] }) {
  return (
    <>
      {marks.map(m => m.kind === 'fg'
        ? <span key={m.id} className="font-bold">{m.value}</span>
        : m.kind === 'ft' ? <span key={m.id} title={m.made ? 'made' : 'missed'} className="text-base leading-none">{m.made ? '⊗' : '○'}</span> : null)}
    </>
  );
}

function MarkToolbar({ cell, jersey, onAdd, onRemove, where, word }: {
  cell: Cell | null; jersey?: string; onAdd: (w: 2 | 3 | 'made' | 'missed') => void; onRemove: () => void; where: string; word: string;
}) {
  const off = !cell || !jersey;
  const btn = 'rounded-md border border-zinc-300 bg-white px-2.5 py-1.5 text-sm font-semibold hover:bg-zinc-100 disabled:opacity-40';
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <span className="min-w-32 text-zinc-600">{off ? `Click a ${word} box` : <><b>#{jersey}</b>, {where}</>}</span>
      <button type="button" disabled={off} onClick={() => onAdd(2)} className={btn} title="Key: 2">+2</button>
      <button type="button" disabled={off} onClick={() => onAdd(3)} className={btn} title="Key: 3">+3</button>
      <button type="button" disabled={off} onClick={() => onAdd('made')} className={btn} title="Key: 1">⊗ FT made</button>
      <button type="button" disabled={off} onClick={() => onAdd('missed')} className={btn} title="Key: 0">○ FT missed</button>
      <button type="button" disabled={off} onClick={onRemove} className={btn} title="Key: Backspace">Remove last</button>
      <span className="w-full text-xs text-zinc-500">Keys: 2, 3, 1 = FT made, 0 = FT missed, Backspace = remove last; arrows, Tab and Enter move between boxes.</span>
    </div>
  );
}

/** Boxes like the sheet's P1-P5 / T1-T2: click a box to set the count to it; click the last slashed box to take one off. */
function CountBoxes({ n, max, onSet, label, prefix, warnAt }: { n: number; max: number; onSet: (n: number) => void; label: string; prefix: string; warnAt?: number }) {
  return (
    <div className="flex gap-0.5" role="group" aria-label={label}>
      {Array.from({ length: max }, (_, i) => {
        const on = i < n;
        return (
          <button key={i} type="button" aria-pressed={on} title={`${label}: ${i + 1}`} onClick={() => onSet(on && i === n - 1 ? i : i + 1)}
            className={`h-7 w-7 rounded border text-[10px] font-semibold ${on ? (warnAt && n >= warnAt ? 'border-red-700 bg-red-700 text-white' : 'border-zinc-900 bg-zinc-900 text-white') : 'border-zinc-300 text-zinc-400 hover:bg-zinc-100'}`}>
            {prefix}{i + 1}
          </button>
        );
      })}
    </div>
  );
}

/**
 * The sheet's period score boxes: after each regulation period but the last, the one ending the first half marked
 * as halftime, then the final (COMSAC: after the 1st, 2nd, halftime (3rd), 4th, and final).
 */
function ScoreBoxes({ pts, rules }: { pts: number[]; rules: RuleProfile }) {
  const cum = pts.reduce<number[]>((a, v) => [...a, (a.at(-1) ?? 0) + v], []);
  const boxes: [string, number][] = [
    ...Array.from({ length: regulation(rules) - 1 }, (_, i): [string, number] =>
      [i === rules.halftimeAfter ? `Halftime (${rules.labels[i]})` : `After ${rules.labels[i]}`, cum[i]]),
    ['Final', cum[cum.length - 1]],
  ];
  return (
    <div className="mt-3 flex flex-wrap gap-2 text-sm">
      {boxes.map(([label, v]) => (
        <div key={label} className="rounded-lg border border-zinc-200 px-3 py-1.5">
          <span className="text-xs text-zinc-500">{label}</span> <b className="num ml-1">{v}</b>
        </div>
      ))}
    </div>
  );
}

function TeamFouls({ fouls, onSet, coachTechs, onCoachTechs, g }: {
  fouls: number[]; onSet: (p: Period, n: number) => void; coachTechs: number; onCoachTechs: (n: number) => void; g: LiveGame;
}) {
  const rules = G.rulesOfGame(g), carry = rules.overtime.foulsCarryOver;
  const all = columns(g);
  // Where team fouls carry into overtime (MHSAA), the paper keeps counting overtime fouls in the 4th quarter's boxes.
  const PERIODS = carry ? all.PERIODS.filter(p => !isOvertime(rules, p)) : all.PERIODS, LABEL = all.LABEL;
  return (
    <section className="rounded-xl border border-zinc-200 bg-white p-4">
      <h2 className="font-bold">Team fouls <span className="text-sm font-normal text-zinc-500">as kept on paper, by {rules.periodWord}{carry ? ' (overtime continues the 4th)' : ''}</span></h2>
      <div className="mt-2 space-y-1.5">
        {PERIODS.map(p => (
          <div key={p} className="flex items-center gap-2">
            <span className="w-8 text-xs font-semibold text-zinc-600">{LABEL[p]}</span>
            <div className="flex flex-wrap gap-0.5" role="group" aria-label={`Team fouls, ${periodWords(rules, LABEL[p], p)}`}>
              {Array.from({ length: TEAM_FOUL_BOXES }, (_, i) => {
                const on = i < (fouls[p] ?? 0);
                return (
                  <button key={i} type="button" aria-pressed={on} title={`${LABEL[p]}: ${i + 1} team fouls`}
                    onClick={() => onSet(p, on && i === (fouls[p] ?? 0) - 1 ? i : i + 1)}
                    className={`h-6 w-6 rounded border text-[10px] font-semibold ${i === 4 ? 'mr-1.5' : ''} ${on ? 'border-zinc-900 bg-zinc-900 text-white' : i === 4 ? 'border-zinc-400 bg-zinc-100 text-zinc-500' : 'border-zinc-300 text-zinc-400 hover:bg-zinc-100'}`}>
                    {i + 1}
                  </button>
                );
              })}
            </div>
            <span className="num text-xs text-zinc-500">{fouls[p] || ''}</span>
          </div>
        ))}
      </div>
      <div className="mt-3 flex items-center gap-2 border-t border-zinc-100 pt-3">
        <span className="text-sm font-semibold text-zinc-700">Coach technicals</span>
        <CountBoxes n={coachTechs} max={G.COACH_TECHS} label="Coach technicals" prefix="T" warnAt={2} onSet={onCoachTechs} />
        <span className="text-xs text-zinc-500">Each one also counts as a team foul.</span>
      </div>
    </section>
  );
}

function RunningScore({ running, total, max, onToggle }: { running: number[]; total: number; max: number; onToggle: (n: number) => void }) {
  const set = new Set(running);
  const last = running.at(-1) ?? 0;
  return (
    <section className="mt-5 rounded-xl border border-zinc-200 bg-white p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="font-bold">Running score <span className="text-sm font-normal text-zinc-500">click the numbers slashed on the sheet</span></h2>
        <span className={`num text-sm ${running.length && last !== total ? 'font-semibold text-amber-800' : 'text-zinc-600'}`}>
          Ends at <b>{last}</b> · player marks add up to <b>{total}</b>
        </span>
      </div>
      <div className="mt-2 grid gap-0.5" style={{ gridTemplateColumns: 'repeat(30, minmax(1.6rem, 1fr))' }}>
        {Array.from({ length: max }, (_, i) => i + 1).map(n => {
          const on = set.has(n);
          return (
            <button key={n} type="button" aria-pressed={on} onClick={() => onToggle(n)} title={on ? `${n} slashed` : `${n}`}
              className={`num relative h-7 rounded border text-xs ${on ? 'border-zinc-900 bg-zinc-900 font-bold text-white' : 'border-zinc-200 text-zinc-600 hover:bg-zinc-100'}`}>
              {n}
            </button>
          );
        })}
      </div>
    </section>
  );
}

function Opponent({ g, update }: { g: LiveGame; update: (fn: (x: LiveGame) => LiveGame) => void }) {
  const opp = g.past!.opp;
  const totals = opp.totals;
  const setTotals = (t: TeamTotals | null) => update(x => G.setPastOpponent(x, { ...x.past!.opp, totals: t }));
  const fields: [keyof TeamTotals, string][] = [['fg2', '2s'], ['fg3', '3s'], ['fta', 'FTA'], ['ftm', 'FTM'], ['fouls', 'Fouls'], ['techs', 'Tech']];
  return (
    <section className="rounded-xl border border-zinc-200 bg-white p-4">
      <h2 className="font-bold">{g.themName || 'Opponent'} <span className="text-sm font-normal text-zinc-500">team totals only</span></h2>
      <label className="mt-2 flex items-center gap-2 text-sm">
        <span className="w-24 text-zinc-600">Final score</span>
        <NumInput value={opp.score} onChange={v => update(x => G.setPastOpponent(x, { ...x.past!.opp, score: v }))} label="Opponent final score" />
      </label>
      {totals ? (
        <>
          <div className="mt-3 grid grid-cols-3 gap-2 sm:grid-cols-6">
            {fields.map(([k, label]) => (
              <label key={k} className="text-xs text-zinc-600">{label}
                <NumInput value={totals[k]} onChange={v => setTotals({ ...totals, [k]: v })} label={`Opponent ${label}`} />
              </label>
            ))}
          </div>
          <button type="button" onClick={() => setTotals(null)} className="mt-2 text-xs text-zinc-500 underline">Leave out opponent totals</button>
        </>
      ) : (
        <button type="button" onClick={() => setTotals({ fg2: 0, fg3: 0, fta: 0, ftm: 0, fouls: 0, techs: 0 })} className="mt-3 text-sm font-semibold text-accent underline">Add opponent team totals (2s, 3s, free throws, fouls)</button>
      )}
    </section>
  );
}

function NumInput({ value, onChange, label }: { value: number; onChange: (v: number) => void; label: string }) {
  return (
    <input type="number" min={0} inputMode="numeric" aria-label={label} value={value}
      onChange={e => onChange(Math.max(0, Math.floor(Number(e.target.value) || 0)))}
      className="num mt-0.5 block w-16 rounded-md border border-zinc-300 px-2 py-1 text-right" />
  );
}

// ------------------------------------------------------------------ setup

function Setup({ g, update }: { g: LiveGame; update: (fn: (x: LiveGame) => LiveGame) => void }) {
  const teams = listOurTeams();
  return (
    <section className="mt-4 rounded-xl border border-zinc-200 bg-white p-4">
      <h2 className="font-bold">Game</h2>
      <div className="mt-2 flex flex-wrap items-end gap-3 text-sm">
        <label><span className="block text-zinc-600">Date</span>
          <input type="date" value={g.date} onChange={e => update(x => ({ ...x, date: e.target.value }))} className="rounded-md border border-zinc-300 px-2 py-1.5" /></label>
        <label><span className="block text-zinc-600">Our school</span>
          <input value={g.usName} onChange={e => update(x => ({ ...x, usName: e.target.value.slice(0, 60) }))} placeholder="Norup" className="w-36 rounded-md border border-zinc-300 px-2 py-1.5" /></label>
        <label><span className="block text-zinc-600">Opponent</span>
          <input value={g.themName} onChange={e => update(x => ({ ...x, themName: e.target.value.slice(0, 60) }))} className="w-40 rounded-md border border-zinc-300 px-2 py-1.5" /></label>
        <div className="flex gap-1">
          {(['home', 'away'] as const).map(s => (
            <button key={s} type="button" aria-pressed={g.site === s} onClick={() => update(x => ({ ...x, site: s }))}
              className={`rounded-md border px-3 py-1.5 font-medium ${g.site === s ? 'border-zinc-900 bg-zinc-900 text-white' : 'border-zinc-300'}`}>{s === 'home' ? 'Home' : 'Away'}</button>
          ))}
        </div>
        <div className="flex gap-1" role="radiogroup" aria-label="Rules">
          {([[undefined, 'COMSAC (middle school)'], ['mhsaa-26-27', 'MHSAA varsity']] as const).map(([key, label]) => {
            const on = (g.rules ?? undefined) === key;
            return (
              <button key={label} type="button" role="radio" aria-checked={on} disabled={!!g.marks.length} onClick={() => update(x => G.setRules(x, key))}
                title={g.marks.length ? 'The rules are fixed once anything is entered for a player' : 'Picked from the saved team\'s level when you copy its roster; change it here if needed'}
                className={`rounded-md border px-3 py-1.5 font-medium disabled:cursor-not-allowed ${on ? 'border-zinc-900 bg-zinc-900 text-white' : 'border-zinc-300 disabled:opacity-60'}`}>{label}</button>
            );
          })}
        </div>
        {teams.length > 0 && (
          <label><span className="block text-zinc-600">Copy roster from a saved team</span>
            <select value="" onChange={e => { const t = teams.find(x => x.id === e.target.value); if (t) update(x => G.setRoster({ ...G.applyOurTeam(x, t), past: x.past }, 'us', G.mergeRoster(x.rosters.us, t.roster))); }}
              className="rounded-md border border-zinc-300 bg-white px-2 py-1.5">
              <option value="">Choose…</option>
              {teams.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select></label>
        )}
      </div>
      <SeasonPlayers g={g} update={update} />
      <RosterRows roster={g.rosters.us} hasMarks={j => g.marks.some(m => m.side === 'us' && 'jersey' in m && m.jersey === j && m.kind !== 'played')} onChange={r => update(x => G.setRoster(x, 'us', r))} />
    </section>
  );
}

const PICK = 'scorebook-past-season';
const readPick = (): { teamId: string; seasonId: string } | null => { try { return JSON.parse(localStorage.getItem(PICK) ?? 'null'); } catch { return null; } };

/**
 * "This season's players" (Ben, 2026-12-09): everyone who has played for the website team this season, loaded into
 * the roster (names from the laptop's saved teams where the number matches). Loads by itself when the roster is
 * empty and a season was picked before; then add or take off whoever did or didn't play this game.
 */
function SeasonPlayers({ g, update }: { g: LiveGame; update: (fn: (x: LiveGame) => LiveGame) => void }) {
  const [teams, setTeams] = useState<TeamRecord[] | null>(null);
  const [err, setErr] = useState('');
  const [pick, setPick] = useState(() => readPick());
  const [note, setNote] = useState('');
  const auto = useRef(false);
  useEffect(() => {
    if (!navigator.onLine) { setErr('Connect to the internet to load this season’s players.'); return; }
    listTeams().then(t => setTeams(t.filter(x => x.sport === 'basketball' && x.seasons.length))).catch(() => setErr('Couldn’t load the website’s teams right now.'));
  }, []);
  const load = (teamId: string, seasonId: string, silent = false) => {
    const t = teams?.find(x => x.id === teamId), s = t?.seasons.find(x => x.id === seasonId);
    if (!t || !s) return;
    const saved = listOurTeams();
    const names = [...(saved.find(o => o.link?.teamId === teamId)?.roster ?? []), ...saved.flatMap(o => o.roster)];
    const others = s.games.filter(x => x.date !== g.date || x.opponent !== g.themName);
    const list = G.seasonRoster(others, { homeAway: t.jerseyMode === 'home-away', site: g.site, names });
    try { localStorage.setItem(PICK, JSON.stringify({ teamId, seasonId })); } catch { /* fine */ }
    setPick({ teamId, seasonId });
    if (!list.length) { if (!silent) setNote(`No players in ${t.name} ${s.label} yet.`); return; }
    update(x => G.setRoster(x, 'us', G.mergeRoster(x.rosters.us, list)));
    setNote(`Loaded ${list.length} players from ${t.name} ${s.label}${t.jerseyMode === 'home-away' ? ` (${g.site} numbers)` : ''}. Take off anyone who didn’t play.`);
  };
  useEffect(() => {
    if (auto.current || !teams || !pick || g.rosters.us.length) return;
    auto.current = true;
    load(pick.teamId, pick.seasonId, true);
  }, [teams]); // eslint-disable-line react-hooks/exhaustive-deps
  if (err) return <p className="mt-3 text-xs text-zinc-500">{err}</p>;
  if (!teams?.length) return null;
  const options = teams.flatMap(t => t.seasons.map(s => ({ v: `${t.id}|${s.id}`, l: `${t.name} · ${s.label}` })));
  const cur = pick ? `${pick.teamId}|${pick.seasonId}` : options.at(-1)?.v ?? '';
  return (
    <div className="mt-3 flex flex-wrap items-end gap-2 text-sm">
      <label><span className="block text-zinc-600">This season’s players</span>
        <select value={options.some(o => o.v === cur) ? cur : ''} onChange={e => { const [a, b] = e.target.value.split('|'); if (a && b) setPick({ teamId: a, seasonId: b }); }}
          className="rounded-md border border-zinc-300 bg-white px-2 py-1.5">
          {!options.some(o => o.v === cur) && <option value="">Choose a team…</option>}
          {options.map(o => <option key={o.v} value={o.v}>{o.l}</option>)}
        </select></label>
      <button type="button" disabled={!options.some(o => o.v === cur)} onClick={() => { const [a, b] = cur.split('|'); load(a, b); }}
        className="rounded-md border border-zinc-300 bg-white px-3 py-1.5 font-semibold hover:bg-zinc-100 disabled:opacity-40">Load players</button>
      {note && <span className="text-xs text-zinc-600">{note}</span>}
    </div>
  );
}

function RosterRows({ roster, onChange, hasMarks }: { roster: RosterEntry[]; onChange: (r: RosterEntry[]) => void; hasMarks: (jersey: string) => boolean }) {
  const [open, setOpen] = useState(roster.length === 0);
  const [jersey, setJersey] = useState('');
  const [name, setName] = useState('');
  const ref = useRef<HTMLInputElement>(null);
  const addOne = () => {
    const j = jersey.replace(/\D/g, '').slice(0, 2);
    if (!j) return;
    onChange(G.sortRoster([...roster, { jersey: j, name: name.trim() }]));
    setJersey(''); setName(''); ref.current?.focus();
  };
  return (
    <div className="mt-3 text-sm">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-zinc-600">Roster ({roster.length}):</span>
        {roster.map(r => (
          <span key={r.jersey} className="num inline-flex items-center gap-1 rounded-md bg-zinc-100 px-2 py-0.5">
            #{r.jersey}{r.name ? ` ${r.name}` : ''}
            <button type="button" aria-label={`Remove #${r.jersey}`} className="text-zinc-400 hover:text-red-700"
              onClick={() => { if (!hasMarks(r.jersey) || window.confirm(`Remove #${r.jersey}? Their marks are kept until the game is deleted.`)) onChange(roster.filter(x => x.jersey !== r.jersey)); }}>×</button>
          </span>
        ))}
        <button type="button" onClick={() => setOpen(o => !o)} className="font-semibold text-accent underline">{open ? 'Done adding' : '+ Add players'}</button>
      </div>
      {open && (
        <form className="mt-2 flex flex-wrap items-end gap-2" onSubmit={e => { e.preventDefault(); addOne(); }}>
          <label><span className="block text-xs text-zinc-600">No.</span>
            <input ref={ref} autoFocus value={jersey} onChange={e => setJersey(e.target.value)} inputMode="numeric" className="num w-16 rounded-md border border-zinc-300 px-2 py-1.5" /></label>
          <label><span className="block text-xs text-zinc-600">Name (optional, stays on this laptop)</span>
            <input value={name} onChange={e => setName(e.target.value)} className="w-48 rounded-md border border-zinc-300 px-2 py-1.5" /></label>
          <button type="submit" className="rounded-md bg-zinc-900 px-3 py-1.5 font-semibold text-white">Add</button>
          <span className="text-xs text-zinc-500">Enter adds the player and starts the next one.</span>
        </form>
      )}
    </div>
  );
}

function ExportButton({ g }: { g: LiveGame }) {
  const [busy, setBusy] = useState(false);
  const [names, setNames] = useState(true);
  return (
    <span className="inline-flex items-center gap-2">
      <button type="button" disabled={busy || !g.rosters.us.length} onClick={async () => {
        setBusy(true);
        try { (await scoresheetPdf(g, { includeNames: names })).save(sheetFileName(g)); } finally { setBusy(false); }
      }} className="rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-sm font-semibold hover:bg-zinc-100 disabled:opacity-50">
        {busy ? 'Making PDF…' : '⬇ Scoresheet (PDF)'}
      </button>
      <label className="flex items-center gap-1 text-xs text-zinc-600" title="Player names stay in the PDF on this laptop only">
        <input type="checkbox" checked={names} onChange={e => setNames(e.target.checked)} /> names
      </label>
    </span>
  );
}
