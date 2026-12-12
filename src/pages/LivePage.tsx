import { useFullscreen } from '../components/useFullscreen.ts';
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom';
import { startPastGame } from './PastGamePage.tsx';
import type { LiveGame, RosterEntry, Side } from '../live/game.ts';
import * as G from '../live/game.ts';
import { deleteGame, forgetOurTeam, listGames, listOurTeams, loadGame, loadOurTeam, newId, saveGame, saveOurTeam } from '../live/storage.ts';
import { practiceGame } from '../live/samples.ts';
import { TeamPanel, type PanelActions } from '../components/live/TeamPanel.tsx';
import { PobStrip, PossessionPanel } from '../components/live/Possession.tsx';
import { OfficialsBar, StatusBadges, TableCard } from '../components/live/Alerts.tsx';
import { tierFor } from '../live/rules.ts';
import type { RuleProfile } from '../rules/profiles.ts';
import { DemoPanel, demoGame } from '../components/live/Demo.tsx';
import { BackupBadge, BackupList, useBackup } from '../components/live/Backup.tsx';
import { TimeoutDots } from '../components/live/TimeoutDots.tsx';
import { scoresheetPdf, sheetFileName, warmUpPdf } from '../export/sheetPdf.ts';
import { shortDate } from '../components/format.ts';
import { hostState, linkCode } from '../tracker/link.ts';
import { useBbHost } from '../components/tracker/useBbLink.ts';

function useOnline() {
  const [online, setOnline] = useState(typeof navigator === 'undefined' ? true : navigator.onLine);
  useEffect(() => {
    const on = () => setOnline(true), off = () => setOnline(false);
    window.addEventListener('online', on); window.addEventListener('offline', off);
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); };
  }, []);
  return online;
}

/**
 * The period buttons: every column under rules with one overtime (COMSAC); under rules where overtimes are added
 * with "+", the regulation periods and the overtimes shown so far ("OT" while there is only one).
 */
function periodButtons(g: LiveGame): { p: number; label: string }[] {
  const r = G.rulesOfGame(g);
  if (r.overtime.slots <= 1) return r.labels.map((label, p) => ({ p, label }));
  const reg = G.regulationOf(g), n = G.overtimesShown(g);
  return [...r.labels.slice(0, reg).map((label, p) => ({ p, label })),
    ...Array.from({ length: n }, (_, k) => ({ p: reg + k, label: n === 1 ? 'OT' : r.labels[reg + k] }))];
}

function ExportButton({ g, compact }: { g: LiveGame; compact?: boolean }) {
  const [busy, setBusy] = useState(false);
  const [names, setNames] = useState(true);
  const [error, setError] = useState('');
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <button type="button" disabled={busy} onClick={async () => {
        setBusy(true); setError('');
        try { (await scoresheetPdf(g, { includeNames: names })).save(sheetFileName(g)); }
        catch { setError('Could not make the PDF. Connect to the internet once and try again.'); }
        finally { setBusy(false); }
      }} className={compact ? 'text-sm font-semibold text-accent underline disabled:opacity-50' : 'rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-sm font-semibold hover:bg-zinc-100 disabled:opacity-50'}>
        {busy ? 'Making PDF…' : '⬇ Scoresheets (PDF)'}
      </button>
      {!compact && (
        <label className="flex items-center gap-1 text-xs text-zinc-600" title="Player names stay in the PDF on this laptop only">
          <input type="checkbox" checked={names} onChange={e => setNames(e.target.checked)} /> names
        </label>
      )}
      {error && <span role="alert" className="text-xs text-red-700">{error}</span>}
    </span>
  );
}

// ------------------------------------------------------------------ list

function GameList() {
  const navigate = useNavigate();
  const [games, setGames] = useState(listGames);
  useEffect(() => { if (navigator.onLine) warmUpPdf(); }, []);
  return (
    <main className="mx-auto max-w-3xl px-4 py-8">
      <Link to="/scorekeeper" className="text-sm font-medium text-zinc-500 hover:text-zinc-800">Scorekeeper</Link>
      <h1 className="text-2xl font-bold tracking-tight">Live scoring</h1>
      <p className="mt-2 text-sm text-zinc-600">
        Games are saved on this laptop after every click and work without internet. Player names stay on this laptop;
        submitting sends players as jersey numbers only (plus the coach, scorer and timer names, if typed).
      </p>
      <div className="mt-5 flex flex-wrap items-center gap-3">
        <button type="button" onClick={() => {
          // New games start with the team we scored for most recently (its roster too), but only within the
          // same school year; after that, setup asks whether this is a new team. The POB letters start blank.
          const last = listOurTeams()[0];
          const blank = G.newGame(newId(), new Date());
          const g = !last ? G.startNewOurTeam(blank, newId())
            : G.isCurrentTeam(last, blank.date) ? G.applyOurTeam(blank, last) : { ...blank, needsTeam: true };
          saveGame(g); navigate(`/live/${g.id}`);
        }}
          className="rounded-lg bg-accent px-5 py-3 text-lg font-semibold text-white">+ New game</button>
        <button type="button" onClick={() => { const g = { ...practiceGame(newId(), new Date()), linkCode: linkCode() }; saveGame(g); navigate(`/live/${g.id}`); }}
          className="rounded-lg border border-zinc-300 bg-white px-4 py-3 font-semibold text-zinc-800 hover:bg-zinc-100">Practice game (sample rosters)</button>
        <button type="button" onClick={() => { const g: LiveGame = { ...practiceGame(newId(), new Date()), rules: 'mhsaa-26-27', linkCode: linkCode() }; saveGame(g); navigate(`/live/${g.id}`); }}
          className="rounded-lg border border-zinc-300 bg-white px-4 py-3 font-semibold text-zinc-800 hover:bg-zinc-100">Practice game (high school varsity)</button>
        <button type="button" onClick={() => { const g = demoGame(newId(), new Date()); saveGame(g); navigate(`/live/${g.id}`); }}
          className="rounded-lg border-2 border-red-600 bg-white px-4 py-3 font-semibold text-red-700 hover:bg-red-50">⚠ Try the warnings</button>
        <button type="button" onClick={() => startPastGame(navigate)}
          className="rounded-lg border border-zinc-300 bg-white px-4 py-3 font-semibold text-zinc-800 hover:bg-zinc-100">Past game (from a paper sheet)</button>
      </div>
      <p className="mt-2 text-xs text-zinc-500">The practice game fills in two made-up teams of ten so you can try every click; it comes with a tracker link code (📡 Tracker) for trying the action tracker at /track. "Try the warnings" opens a practice game with buttons that set off each warning. Delete them when you're done. "Past game" copies an old paper scoresheet in any order, for games that weren't scored live.</p>
      <ul className="mt-6 divide-y divide-zinc-200 rounded-xl border border-zinc-200 bg-white">
        {games.length === 0 && <li className="p-4 text-sm text-zinc-500">No games on this laptop yet.</li>}
        {games.map(g => (
          <li key={g.id} className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm">
            <Link to={g.past ? `/past/${g.id}` : `/live/${g.id}`} className="num font-medium hover:underline">
              {shortDate(g.date)} · {g.usName || 'Our team'} {G.score(g, 'us')}–{G.score(g, 'them')} {g.themName || 'Opponent'}
              {g.past ? <span className="ml-2 rounded bg-zinc-100 px-1.5 py-0.5 text-xs text-zinc-700">{G.isTotalsSheet(g) ? 'past game · player totals' : 'past game'}</span> : null}
              {g.submittedAt ? <span className="ml-2 rounded bg-emerald-100 px-1.5 py-0.5 text-xs text-emerald-900">submitted</span> : null}
            </Link>
            {g.submittedGameId && <Link to={`/game/${g.submittedGameId}`} className="text-sm font-semibold text-accent underline">Game page &amp; QR</Link>}
            <span className="flex items-center gap-4">
            <ExportButton g={g} compact />
            <button type="button" className="text-red-700 underline" onClick={() => {
              if (!window.confirm('Delete this game from this laptop? Submitted games stay on the website.')) return;
              deleteGame(g.id); setGames(listGames());
            }}>Delete</button>
            </span>
          </li>
        ))}
      </ul>
      <BackupList onOpened={() => setGames(listGames())} />
    </main>
  );
}

// ------------------------------------------------------------------ setup

function RosterEditor({ title, roster, onChange, extenuating, onExtenuating, rules }: {
  title: string; roster: RosterEntry[]; onChange: (r: RosterEntry[]) => void;
  extenuating: boolean; onExtenuating: (v: boolean) => void;
  /** The game's rule profile: its playing-time limits, if any. */
  rules: RuleProfile;
}) {
  const rows = roster.length ? roster : [{ jersey: '', name: '' }];
  const set = (i: number, patch: Partial<RosterEntry>) => onChange(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const nums = rows.map(r => r.jersey).filter(Boolean);
  const dup = new Set(nums).size !== nums.length;
  // Playing-time limits (COMSAC) depend on the players here today.
  const here = new Set(rows.filter(r => r.jersey && !r.absent).map(r => r.jersey)).size;
  const limits = rules.playingTime;
  const tier = limits ? tierFor(here, extenuating, limits) : null;
  // Keyboard entry: Enter in No. jumps to Name; Enter in Name goes to the next
  // row's No. (adding a row at the end). Focus waits for the new row to render.
  const tableRef = useRef<HTMLTableElement>(null);
  const focusNext = useRef<{ row: number; field: 'jersey' | 'name' } | null>(null);
  useEffect(() => {
    const want = focusNext.current;
    if (!want) return;
    const el = tableRef.current?.querySelectorAll<HTMLInputElement>(`input[data-field="${want.field}"]`)[want.row];
    if (el) { el.focus(); el.select(); focusNext.current = null; }
  });
  const addRow = () => { focusNext.current = { row: rows.length, field: 'jersey' }; onChange([...rows, { jersey: '', name: '' }]); };
  const focusCell = (row: number, field: 'jersey' | 'name') =>
    tableRef.current?.querySelectorAll<HTMLInputElement>(`input[data-field="${field}"]`)[row]?.focus();
  const onEnter = (i: number, field: 'jersey' | 'name') => (e: ReactKeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    if (field === 'jersey') focusCell(i, 'name');
    else if (i === rows.length - 1) addRow();
    else focusCell(i + 1, 'jersey');
  };
  return (
    <div className="rounded-xl border border-zinc-200 bg-white p-3">
      <h3 className="font-semibold">{title}</h3>
      <p className="mb-2 mt-0.5 text-sm"><strong>{here} here today</strong>{tier && <span className="text-zinc-600"> · {tier.label}</span>}</p>
      {limits && here <= limits.extenuatingMax && (
        <label className="mb-2 flex items-start gap-2 rounded-md bg-zinc-50 p-2 text-sm">
          <input type="checkbox" checked={extenuating} onChange={e => onExtenuating(e.target.checked)} className="mt-0.5" />
          <span>Extenuating circumstances explained to the opposing coach before the game (1st-period players may play the 3rd).</span>
        </label>
      )}
      <table ref={tableRef} className="text-sm">
        <thead className="text-xs text-zinc-500"><tr><th className="pr-2 text-left font-medium" title="Uncheck anyone absent or injured today">Here</th><th className="pr-2 text-left font-medium">No.</th><th className="text-left font-medium">Name (stays on this laptop)</th><th /></tr></thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className={r.absent ? 'text-zinc-400' : ''}>
              <td className="py-0.5 pr-2 text-center"><input type="checkbox" aria-label={`#${r.jersey || 'new'} here today`} checked={!r.absent}
                onChange={e => set(i, { absent: !e.target.checked })} /></td>
              <td className="py-0.5 pr-2"><input aria-label="Jersey number" data-field="jersey" value={r.jersey} inputMode="numeric" maxLength={2}
                onChange={e => set(i, { jersey: e.target.value.replace(/\D/g, '') })} onKeyDown={onEnter(i, 'jersey')} className="w-14 rounded-md border border-zinc-300 px-2 py-1 text-right font-semibold" /></td>
              <td className="py-0.5"><input aria-label="Player name" data-field="name" value={r.name} maxLength={40} onChange={e => set(i, { name: e.target.value })}
                onKeyDown={onEnter(i, 'name')}
                className="w-48 rounded-md border border-zinc-300 px-2 py-1" /></td>
              <td><button type="button" aria-label="Remove player" onClick={() => onChange(rows.filter((_, j) => j !== i))} className="px-2 text-zinc-400 hover:text-red-700">✕</button></td>
            </tr>
          ))}
        </tbody>
      </table>
      <button type="button" onClick={addRow} className="mt-2 text-sm font-semibold text-accent underline">Add player</button>
      {dup && <p className="mt-1 text-xs text-red-700">Each number can be used once; duplicates are dropped.</p>}
      <p className="mt-1 text-xs text-zinc-500">Uncheck anyone absent or injured today; they stay on the team for next game.</p>
    </div>
  );
}

function Setup({ g, onDone, onChange }: { g: LiveGame; onDone: () => void; onChange: (g: LiveGame) => void }) {
  const [draft, setDraft] = useState<{ us: RosterEntry[]; them: RosterEntry[] }>({ us: g.rosters.us, them: g.rosters.them });
  const finish = () => {
    let next = G.setRoster(g, 'us', draft.us);
    next = G.setRoster(next, 'them', draft.them);
    // Keep our team (school, mascot, colors, roster) on this laptop for next game.
    const saved = next.ourTeam ? G.ourTeamFromGame(next, loadOurTeam(next.ourTeam.id), new Date()) : null;
    if (saved) { saveOurTeam(saved); next = { ...next, ourTeam: { id: saved.id, name: saved.name } }; }
    onChange(next);
    onDone();
  };
  const pick = (next: LiveGame) => { onChange(next); setDraft(d => ({ ...d, us: next.rosters.us })); };
  return (
    <main className="mx-auto max-w-5xl px-4 py-6">
      <Link to="/live" className="text-sm font-medium text-zinc-500 hover:text-zinc-800">Live scoring</Link>
      <h1 className="text-2xl font-bold tracking-tight">Before the game</h1>
      <div className="mt-4 grid gap-3 rounded-xl border border-zinc-200 bg-white p-3 sm:grid-cols-4">
        <label className="text-sm"><span className="mb-1 block text-zinc-600">Date</span>
          <input type="date" value={g.date} onChange={e => onChange({ ...g, date: e.target.value })} className="w-full rounded-md border border-zinc-300 px-2 py-1.5" /></label>
        <fieldset className="text-sm"><legend className="mb-1 text-zinc-600">Where</legend>
          <div className="flex gap-2">
            {(['home', 'away'] as const).map(s => (
              <label key={s} className={`flex-1 cursor-pointer rounded-md border px-3 py-1.5 text-center font-medium ${g.site === s ? 'border-zinc-900 bg-zinc-900 text-white' : 'border-zinc-300'}`}>
                <input type="radio" name="site" className="sr-only" checked={g.site === s} onChange={() => onChange(G.setSite(g, s))} />{s === 'home' ? 'Home' : 'Away'}
              </label>
            ))}
          </div>
        </fieldset>
        <fieldset className="text-sm sm:col-span-2"><legend className="mb-1 text-zinc-600">Rules</legend>
          <div className="flex gap-2">
            {([[undefined, 'COMSAC (middle school)'], ['mhsaa-26-27', 'MHSAA varsity']] as const).map(([key, label]) => {
              const on = (g.rules ?? undefined) === key;
              return (
                <label key={label} className={`flex-1 rounded-md border px-3 py-1.5 text-center font-medium ${on ? 'border-zinc-900 bg-zinc-900 text-white' : 'border-zinc-300'} ${g.marks.length ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'}`}
                  title={g.marks.length ? 'The rules are fixed once scoring has started' : 'Set by our team\'s level; change it for a single game here (e.g. a scrimmage)'}>
                  <input type="radio" name="rules" className="sr-only" checked={on} disabled={!!g.marks.length} onChange={() => onChange(G.setRules(g, key))} />{label}
                </label>
              );
            })}
          </div>
        </fieldset>
      </div>
      <Teams g={g} onChange={onChange} onPick={pick} />
      <TeamLetters g={g} onChange={onChange} />
      <div className="mt-3 grid gap-3 rounded-xl border border-zinc-200 bg-white p-3 sm:grid-cols-4">
        <label className="text-sm"><span className="mb-1 block text-zinc-600">{g.usName || 'Our team'} coach</span>
          <input value={g.coaches?.us ?? ''} maxLength={60} onChange={e => onChange({ ...g, coaches: { us: e.target.value, them: g.coaches?.them ?? '' } })} className="w-full rounded-md border border-zinc-300 px-2 py-1.5" /></label>
        <label className="text-sm"><span className="mb-1 block text-zinc-600">{g.themName || 'Opponent'} coach</span>
          <input value={g.coaches?.them ?? ''} maxLength={60} onChange={e => onChange({ ...g, coaches: { us: g.coaches?.us ?? '', them: e.target.value } })} className="w-full rounded-md border border-zinc-300 px-2 py-1.5" /></label>
        <label className="text-sm"><span className="mb-1 block text-zinc-600">Scorer</span>
          <input value={g.scorer ?? ''} maxLength={40} onChange={e => onChange({ ...g, scorer: e.target.value })} className="w-full rounded-md border border-zinc-300 px-2 py-1.5" /></label>
        <label className="text-sm"><span className="mb-1 block text-zinc-600">Timer</span>
          <input value={g.timer ?? ''} maxLength={40} onChange={e => onChange({ ...g, timer: e.target.value })} className="w-full rounded-md border border-zinc-300 px-2 py-1.5" /></label>
        <p className="text-xs text-zinc-500 sm:col-span-4">Optional. These go on the printed scoresheets, including the ones downloaded from the website after you submit.</p>
      </div>
      <div className="mt-4 grid gap-4 md:grid-cols-2">
        {(['us', 'them'] as const).map(side => (
          <RosterEditor key={side} title={side === 'us' ? g.usName || 'Our team' : g.themName || 'Opponent'} roster={draft[side]}
            onChange={r => setDraft(d => ({ ...d, [side]: r }))}
            extenuating={!!g.extenuating?.[side]} onExtenuating={v => onChange({ ...g, extenuating: { ...g.extenuating, [side]: v } })}
            rules={G.rulesOfGame(g)} />
        ))}
      </div>
      <div className="mt-5 flex flex-wrap items-center gap-3">
        <button type="button" onClick={finish} disabled={!G.teamLettersLocked(g) || !G.ourTeamReady(g)} className="rounded-lg bg-accent px-6 py-3 text-lg font-semibold text-white disabled:opacity-40">Start scoring</button>
        {!G.ourTeamReady(g)
          ? <span className="text-sm text-zinc-600">{g.needsTeam ? 'Choose our team first.' : "Finish our team's details first."}</span>
          : !G.teamLettersLocked(g) && <span className="text-sm text-zinc-600">Lock in the POB team letters first.</span>}
      </div>
    </main>
  );
}

/**
 * Our team (picked from the teams saved on this laptop) and the opponent: school,
 * mascot and uniform color. Our team keeps a home and an away color; the one worn
 * today follows Home/Away. The POB question reads these.
 */
function Teams({ g, onChange, onPick }: { g: LiveGame; onChange: (g: LiveGame) => void; onPick: (g: LiveGame) => void }) {
  const [saved, setSaved] = useState(() => listOurTeams());
  const field = 'w-full rounded-md border border-zinc-300 px-2 py-1.5';
  const lab = 'mb-1 block text-zinc-600';
  const mascot = G.teamIdWords(g, 'mascot'), color = G.teamIdWords(g, 'color');
  const setWord = (kind: 'mascot' | 'color', side: Side, value: string) => {
    const cur = G.teamIdWords(g, kind);
    onChange({ ...g, teamWords: { ...g.teamWords, [kind]: { ...cur, [side]: value } } });
  };
  const current = g.ourTeam ? saved.find(t => t.id === g.ourTeam!.id) : undefined;
  const [editing, setEditing] = useState(false);
  const choose = (v: string) => {
    setEditing(false);
    if (v === 'new') return onPick(G.startNewOurTeam(g, newId()));
    const t = saved.find(x => x.id === v);
    if (t) onPick(G.applyOurTeam(g, t));
  };
  const ourColors = { home: g.ourColors?.home ?? (g.site === 'home' ? color.us : ''), away: g.ourColors?.away ?? (g.site === 'away' ? color.us : '') };
  // A saved team shows only a summary; its details open for a new team, on request, or when something is missing.
  const incomplete = !g.usName.trim() || !mascot.us.trim() || !ourColors.home.trim() || !ourColors.away.trim()
    || (!!g.ourTeam && (!g.ourTeam.season || !g.ourTeam.program || !g.ourTeam.level));
  // Season: the two labels for the game's date, plus the team's own if it's from another year.
  const seasons = [...G.seasonChoices(g.date), ...(g.ourTeam?.season && !G.seasonChoices(g.date).includes(g.ourTeam.season) ? [g.ourTeam.season] : [])];
  const setPart = (part: { season?: string; program?: G.Program; level?: G.Level }) => {
    if (!g.ourTeam) return;
    const next = { ...g, ourTeam: { ...g.ourTeam, ...part } };
    // The level picks the rules (varsity = MHSAA), while no click has been recorded yet.
    onChange(part.level !== undefined ? G.setRules(next, G.levelRules(part.level)) : next);
  };
  const draftName = g.ourTeam?.season && g.usName.trim()
    ? G.ourTeamName({ school: g.usName, mascot: mascot.us, level: g.ourTeam.level, program: g.ourTeam.program, season: g.ourTeam.season }) : '';
  const toggle = (label: string, on: boolean, click: () => void) => (
    <button key={label} type="button" aria-pressed={on} onClick={click}
      className={`flex-1 rounded-md border px-3 py-1.5 font-medium ${on ? 'border-zinc-900 bg-zinc-900 text-white' : 'border-zinc-300 hover:bg-zinc-50'}`}>{label}</button>
  );
  const showFields = !current || editing || incomplete;
  const today = (which: 'home' | 'away') => g.site === which
    ? <span className="ml-1 rounded bg-zinc-900 px-1.5 py-0.5 text-[10px] font-bold uppercase text-white">today</span> : null;
  return (
    <section className="mt-3 grid gap-4 rounded-xl border border-zinc-200 bg-white p-3 md:grid-cols-2">
      <p className="text-xs text-zinc-500 md:col-span-2">School is the school's name only, without the mascot (Norup, not Norup Knights). The mascot and uniform color have their own boxes.</p>
      <fieldset className="grid content-start gap-2 sm:grid-cols-2">
        <legend className="mb-1 text-sm font-semibold">Our team</legend>
        {g.needsTeam && (
          <div className="rounded-lg border-2 border-accent bg-accent-soft/40 p-3 text-sm sm:col-span-2">
            <p className="font-semibold">New school year: is this a new team?</p>
            <p className="mt-0.5 text-zinc-700">The last team used here was from an earlier school year, so it isn't filled in for you.</p>
            <button type="button" onClick={() => choose('new')} className="mt-2 rounded-lg bg-accent px-3 py-1.5 font-semibold text-white">Yes, add a new team</button>
            <span className="ml-2 text-zinc-600">or pick it from the list below.</span>
          </div>
        )}
        <label className="text-sm sm:col-span-2"><span className={lab}>Team we're keeping the book for</span>
          <select value={g.needsTeam ? 'choose' : g.ourTeam ? (current ? g.ourTeam.id : 'unsaved') : 'practice'} onChange={e => choose(e.target.value)} className={`${field} bg-white`}>
            {g.needsTeam && <option value="choose" disabled>Choose a team…</option>}
            {!g.ourTeam && !g.needsTeam && <option value="practice" disabled>Practice game (not saved)</option>}
            {g.ourTeam && !current && <option value="unsaved" disabled>New team{g.ourTeam.season || g.usName ? `: ${draftName}` : ''}</option>}
            {saved.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
            <option value="new">+ New team…</option>
          </select></label>
        {!showFields && g.ourTeam && (
          <p className="text-sm text-zinc-700 sm:col-span-2">
            {g.usName} · {mascot.us} · Home: {ourColors.home}{g.site === 'home' && ' (today)'} · Away: {ourColors.away}{g.site === 'away' && ' (today)'}
            {' '}<button type="button" onClick={() => setEditing(true)} className="ml-1 text-sm font-semibold text-accent underline">Edit team details</button>
          </p>
        )}
        {showFields && !g.needsTeam && <>
          <label className="text-sm"><span className={lab}>School <span className="text-xs text-zinc-500">(name only)</span></span>
            <input value={g.usName} maxLength={60} placeholder="e.g. Norup" onChange={e => onChange({ ...g, usName: e.target.value })} className={field} /></label>
          <label className="text-sm"><span className={lab}>Mascot</span>
            <input value={mascot.us} maxLength={30} placeholder="e.g. Knights" onChange={e => setWord('mascot', 'us', e.target.value)} className={field} /></label>
          {g.ourTeam && <>
            <div className="text-sm"><span className={lab}>Level</span>
              <div className="flex gap-2">{G.LEVELS.map(l => toggle(l.label, g.ourTeam!.level === l.value, () => setPart({ level: l.value })))}</div></div>
            <div className="text-sm"><span className={lab}>Team</span>
              <div className="flex gap-2">{(['Boys', 'Girls'] as const).map(p => toggle(p, g.ourTeam!.program === p, () => setPart({ program: p })))}</div></div>
            <div className="text-sm sm:col-span-2"><span className={lab}>Season</span>
              <div className="flex gap-2">{seasons.map(x => toggle(x, g.ourTeam!.season === x, () => setPart({ season: x })))}</div></div>
          </>}
          <label className="text-sm"><span className={lab}>Home uniform color{today('home')}</span>
            <input value={ourColors.home} maxLength={30} placeholder="e.g. White" onChange={e => onChange(G.setOurColor(g, 'home', e.target.value))} className={field} /></label>
          <label className="text-sm"><span className={lab}>Away uniform color{today('away')}</span>
            <input value={ourColors.away} maxLength={30} placeholder="e.g. Navy" onChange={e => onChange(G.setOurColor(g, 'away', e.target.value))} className={field} /></label>
          {g.ourTeam && <p className="text-sm text-zinc-700 sm:col-span-2">Saved as: <strong>{draftName || '…'}</strong></p>}
        </>}
        {!g.needsTeam && (
          <p className="text-xs text-zinc-500 sm:col-span-2">
            {current ? 'Details and roster changes are kept with the team on this laptop when scoring starts.' : g.ourTeam ? 'Fill in the new team once; it is kept on this laptop (roster too) when scoring starts.' : 'Practice game: nothing here is saved as a team.'}
            {current && saved.length > 1 && <> {' '}<button type="button" className="underline" onClick={() => {
              if (window.confirm(`Remove "${current.name}" from this laptop's team list? Games already scored are not affected.`)) { forgetOurTeam(current.id); setSaved(listOurTeams()); }
            }}>Remove this team from the list</button></>}
          </p>
        )}
      </fieldset>
      <fieldset className="grid content-start gap-2 sm:grid-cols-2">
        <legend className="mb-1 text-sm font-semibold">Opponent</legend>
        <label className="text-sm sm:col-span-2"><span className={lab}>School <span className="text-xs text-zinc-500">(name only)</span></span>
          <input value={g.themName} maxLength={80} placeholder="e.g. Pine Ridge" onChange={e => onChange({ ...g, themName: e.target.value })} className={field} /></label>
        <label className="text-sm"><span className={lab}>Mascot</span>
          <input value={mascot.them} maxLength={30} placeholder="e.g. Hawks" onChange={e => setWord('mascot', 'them', e.target.value)} className={field} /></label>
        <label className="text-sm"><span className={lab}>Uniform color</span>
          <input value={color.them} maxLength={30} placeholder="e.g. Blue" onChange={e => setWord('color', 'them', e.target.value)} className={field} /></label>
      </fieldset>
    </section>
  );
}

const Badge = ({ letter }: { letter: string }) => (
  <span className="inline-flex h-7 min-w-7 items-center justify-center rounded border border-zinc-400 bg-zinc-100 px-1 font-bold">{letter || '–'}</span>
);

/** Pregame question: how the POB strip identifies the two teams, locked in by the scorekeeper. */
function TeamLetters({ g, onChange }: { g: LiveGame; onChange: (g: LiveGame) => void }) {
  const [tab, setTab] = useState<G.TeamWordKind>(g.teamIdBy && g.teamIdBy !== 'homeVisitor' ? g.teamIdBy : 'school');
  const names = { us: g.usName || 'Our team', them: g.themName || 'Opponent' };
  const locked = G.teamLettersLocked(g);
  const title = <h2 id="team-letters" className="text-sm font-semibold">How should the two teams be identified on the possession (POB) strip?</h2>;

  if (locked) {
    const how = g.teamIdBy === 'homeVisitor' ? 'Home and Visitor' : `${G.TEAM_ID_TABS.find(t => t.by === g.teamIdBy)?.label} initial`;
    return (
      <section className="mt-3 rounded-xl border border-emerald-300 bg-emerald-50 p-3" aria-labelledby="team-letters">
        {title}
        <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
          <span className="font-semibold text-emerald-900">✓ Locked in: {how}</span>
          {(['us', 'them'] as const).map(side => <span key={side} className="inline-flex items-center gap-1.5"><Badge letter={g.letters![side]} />{names[side]}</span>)}
          <button type="button" onClick={() => onChange(G.unlockTeamLetters(g))} className="ml-auto rounded-md border border-zinc-300 bg-white px-3 py-1 font-semibold hover:bg-zinc-100">Change</button>
        </div>
      </section>
    );
  }

  const meta = G.TEAM_ID_TABS.find(t => t.by === tab)!;
  const words = G.teamIdWords(g, tab);
  const opt = G.optionLetters(g, tab);
  const allMatch = G.allInitialsMatch(g);
  const stale = !!g.teamIdBy;   // locked earlier, then a school, mascot or color changed
  return (
    <section className="mt-3 rounded-xl border border-zinc-200 bg-white p-3" aria-labelledby="team-letters">
      {title}
      {stale && <p className="mt-1 text-xs font-medium text-orange-800">A school, mascot or uniform color changed after you locked the letters. Check them and lock in again.</p>}
      <div role="tablist" aria-labelledby="team-letters" className="mt-2 flex border-b border-zinc-300">
        {G.TEAM_ID_TABS.map(t => {
          const p = G.optionLetters(g, t.by).problem;
          return (
            <button key={t.by} type="button" role="tab" aria-selected={tab === t.by} onClick={() => setTab(t.by)}
              className={`-mb-px rounded-t-md border px-4 py-1.5 text-sm font-semibold ${tab === t.by ? 'border-zinc-300 border-b-white bg-white text-zinc-900' : 'border-transparent text-zinc-500 hover:text-zinc-800'}`}>
              {t.label}{p === 'same' && <span className="ml-1 text-orange-700" title="Both teams start with the same letter">⚠</span>}
            </button>
          );
        })}
      </div>
      <div role="tabpanel" className="pt-3">
        <div className="grid gap-3 sm:grid-cols-2">
          {(['us', 'them'] as const).map(side => (
            <div key={side} className="text-sm">
              <span className="mb-1 block text-zinc-600">{names[side]} {meta.noun}</span>
              <div className="flex items-center gap-2">
                <input readOnly value={words[side]} placeholder="Not filled in" aria-label={`${names[side]} ${meta.noun}`}
                  className="w-full rounded-md border border-zinc-200 bg-zinc-50 px-2 py-1.5 text-zinc-800" />
                <Badge letter={opt.letters[side]} />
              </div>
            </div>
          ))}
        </div>
        {opt.problem === 'missing' && <p className="mt-2 text-sm text-zinc-600">Fill in both teams' {meta.plural} above to use this.</p>}
        {opt.problem === 'same' && !allMatch && (
          <p className="mt-2 rounded bg-orange-100 px-2 py-1 text-sm font-medium text-orange-900">
            Both {meta.plural} start with {opt.letters.us}, so the strip couldn't tell the teams apart. Try {G.TEAM_ID_TABS.filter(t => t.by !== tab).map(t => t.label).join(' or ')}.
          </p>
        )}
        {!opt.problem && (
          <button type="button" onClick={() => onChange(G.lockTeamLetters(g, tab))} className="mt-3 rounded-lg bg-zinc-900 px-4 py-2 text-sm font-semibold text-white">
            Lock in {opt.letters.us} and {opt.letters.them}
          </button>
        )}
        {allMatch && (
          <div className="mt-2 rounded bg-orange-100 px-3 py-2 text-sm text-orange-900">
            <p className="font-medium">School, mascot and uniform color all start with the same letter for both teams, so the strip will use H (Home) and V (Visitor).</p>
            <button type="button" onClick={() => onChange(G.lockTeamLetters(g, 'homeVisitor'))} className="mt-2 rounded-lg bg-zinc-900 px-4 py-2 text-sm font-semibold text-white">
              Lock in {G.homeVisitorLetters(g.site).us} and {G.homeVisitorLetters(g.site).them}
            </button>
          </div>
        )}
      </div>
    </section>
  );
}

// ------------------------------------------------------------------ scoring

function Scoring({ g, apply, quiet, undo, canUndo, onSetup, saveFailed }: {
  g: LiveGame; apply: (f: (g: LiveGame) => LiveGame) => void; quiet: (f: (g: LiveGame) => LiveGame) => void; undo: () => void; canUndo: boolean; onSetup: () => void; saveFailed: boolean;
}) {
  const online = useOnline();
  const navigate = useNavigate();
  const full = useFullscreen();
  const backup = useBackup(g, online);
  const [timing, setTiming] = useTripTiming();
  const [ftNote, setFtNote] = useState<string | null>(null);
  const [, setTick] = useState(0);
  const timers = useRef<number[]>([]);
  useEffect(() => () => timers.current.forEach(t => window.clearTimeout(t)), []);
  const clickFreeThrows = (s: Side, j: string) => {
    let r: ReturnType<typeof G.clickFreeThrowArea> | undefined;
    apply(x => { r = G.clickFreeThrowArea(x, s, j, Date.now(), timing); return r.g; });
    if (!r) return;
    const who = `${s === 'us' ? (g.usName || 'Us') : (g.themName || 'Them')} #${j}`;
    const secs = Math.round(timing.extendMs / 1000);
    const more = (n: number) => `Click the dashed circle within ${secs} s if it's ${n}.`;
    const ag = r.guess;
    setFtNote(r.extended ? `${who}: ${r.extended} shots.`
      : ag?.why === 'tracker' ? `${who}: ${ag.shots} shot${ag.shots > 1 ? 's' : ''}, from the tracker.${ag.shots < 3 ? ` ${more(ag.shots + 1)}` : ''}`
      : ag?.why === 'and-one' ? `${who}: 1 shot, an and-one (scored ${Math.round((ag.ago ?? 0) / 1000)} s ago). ${more(2)}`
      : `${who}: 2 shots. ${more(3)}`);
    timers.current.forEach(t => window.clearTimeout(t));
    // Redraw when the dashed circle's time is up, and clear the note a little later.
    timers.current = [window.setTimeout(() => setTick(n => n + 1), timing.extendMs + 60), window.setTimeout(() => setFtNote(null), Math.max(4000, timing.extendMs + 1500))];
  };
  const act: PanelActions = {
    addFieldGoal: (s, j) => apply(x => G.addFieldGoal(x, s, j)),
    cycleFieldGoal: id => apply(x => G.cycleFieldGoal(x, id)),
    addFreeThrow: clickFreeThrows,
    cycleFreeThrow: id => apply(x => G.cycleFreeThrow(x, id)),
    addFoul: (s, j) => apply(x => G.addFoul(x, s, j)),
    addTech: (s, j) => apply(x => G.addTech(x, s, j)),
    togglePlayed: (s, j) => apply(x => G.togglePlayed(x, s, j)),
    addTimeout: (s, c, len) => apply(x => G.addTimeout(x, s, c, len)),
    addCoachTech: s => apply(x => G.addCoachTech(x, s)),
    toggleInjured: (s, j) => apply(x => G.toggleInjured(x, s, j)),
    removeMark: id => apply(x => G.removeMark(x, id)),
    extendable: (s, j) => G.extendableTrip(g, s, j, Date.now(), timing),
  };
  const us = g.usName || 'Our team', them = g.themName || 'Opponent';
  const periods = G.periodCount(g);
  // Time-outs left under each team's name, under split (high-school) rules only (Ben, 2026-12-11).
  const split = !!G.rulesOfGame(g).timeouts.lengths;
  const pp = { us: G.periodPoints(g, 'us'), them: G.periodPoints(g, 'them') };
  const names = { us, them };
  const short = G.teamLetters(g);
  const arrow = G.possessionArrow(g);
  const arrowPill = (dir: 'left' | 'right') => (
    <span className="inline-flex items-center gap-1 rounded-full bg-accent px-2.5 py-1 text-xs font-extrabold tracking-wide text-white" title="Possession arrow: next alternating possession">
      {dir === 'left' ? '◀ POSS' : 'POSS ▶'}
    </span>
  );

  return (
    <main className="mx-auto max-w-[1440px] px-3 pb-16">
      <div className="sticky top-0 z-20 -mx-3 border-b border-zinc-200 bg-zinc-50/95 px-3 py-2 backdrop-blur">
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
          <Link to="/live" className="text-sm font-medium text-zinc-500 hover:text-zinc-800">← Games</Link>
          {/* Fixed-width arrow slots on both sides, so the score never moves when the arrow flips. */}
          <div className="num grid grid-cols-[5.5rem_auto_5.5rem] items-center gap-2 text-2xl font-bold tracking-tight" aria-live="polite">
            <span className="flex justify-end">{arrow === 'us' && arrowPill('left')}</span>
            {split ? (
              // Each team's time-outs left right under its name, lined up with the name's inner edge.
              <span className="grid grid-cols-[auto_auto_auto_auto_auto] items-baseline gap-x-2">
                <span className="text-right">{us}</span><span className="text-accent">{G.score(g, 'us')}</span><span>–</span>
                <span>{G.score(g, 'them')}</span><span>{them}</span>
                <span className="flex justify-end text-xs font-normal leading-none"><TimeoutDots g={g} side="us" /></span>
                <span /><span /><span />
                <span className="flex justify-start text-xs font-normal leading-none"><TimeoutDots g={g} side="them" /></span>
              </span>
            ) : <span>{us} <span className="text-accent">{G.score(g, 'us')}</span> – <span>{G.score(g, 'them')}</span> {them}</span>}
            <span className="flex justify-start">{arrow === 'them' && arrowPill('right')}</span>
          </div>

          <div role="radiogroup" aria-label="Current period" className="flex overflow-hidden rounded-lg border border-zinc-300">
            {periodButtons(g).map(({ p, label }) => (
              <button key={label} type="button" role="radio" aria-checked={g.period === p} onClick={() => apply(x => G.setPeriod(x, p))}
                className={`px-3 py-1.5 text-sm font-semibold ${g.period === p ? 'bg-zinc-900 text-white' : 'bg-white text-zinc-700 hover:bg-zinc-100'}`}>{label}</button>
            ))}
            {G.rulesOfGame(g).overtime.slots > 1 && G.overtimesShown(g) < G.rulesOfGame(g).overtime.slots && (
              <button type="button" title="Add another overtime" onClick={() => apply(x => G.addOvertime(x))}
                className="border-l border-zinc-300 bg-white px-3 py-1.5 text-sm font-bold text-accent hover:bg-zinc-100">+</button>
            )}
          </div>
          <button type="button" onClick={undo} disabled={!canUndo} className="rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-sm font-semibold disabled:opacity-40">↶ Undo</button>
          <button type="button" onClick={onSetup} className="text-sm font-semibold text-zinc-600 underline">Edit setup</button>
          {full.supported && (
            <button type="button" onClick={full.toggle} title={full.on ? 'Leave full screen (Esc)' : 'Use the whole screen'}
              className="rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-sm font-semibold hover:bg-zinc-100">
              {full.on ? '⤡ Exit full screen' : '⤢ Full screen'}
            </button>
          )}
          <ExportButton g={g} />
          <TrackerButton g={g} quiet={quiet} />
          <StatusBadges g={g} />
          <span className="ml-auto"><BackupBadge status={backup} /></span>
          <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${online ? 'bg-emerald-100 text-emerald-900' : 'bg-zinc-200 text-zinc-700'}`}>
            {online ? 'Online' : 'Offline · saving on this laptop'}
          </span>
          <button type="button" disabled={!online} title={online ? undefined : 'Connect to the internet to submit'}
            onClick={() => navigate(`/scorekeeper/submit/${g.id}`)}
            className="rounded-lg bg-accent px-4 py-1.5 font-semibold text-white disabled:opacity-40">{g.submittedAt ? 'Submit again' : 'Submit game'}</button>
        </div>
        {saveFailed && <p role="alert" className="mt-2 rounded bg-red-100 px-2 py-1 text-sm text-red-900">This browser could not save the last change. Keep the paper book going and do not close this tab.</p>}
        <OfficialsBar g={g} onAck={key => apply(x => G.ackAlert(x, key))} />
      </div>
      <TableCard g={g} onAck={key => apply(x => G.ackAlert(x, key))} />
      {g.demo && <DemoPanel g={g} apply={apply} />}

      <div className="mt-3 flex flex-wrap items-start gap-4">
        <table className="num rounded-xl border border-zinc-200 bg-white text-sm">
          <thead className="text-xs text-zinc-500">
            <tr><th className="px-2 py-1 text-left font-medium">{G.rulesOfGame(g).periodWord === 'quarter' ? 'Quarter scores' : 'Period scores'}</th>
              {Array.from({ length: periods }, (_, p) => <th key={p} className={`px-2 py-1 font-medium ${p === g.period ? 'text-accent' : ''}`}>{G.periodName(g, p)}</th>)}
              <th className="px-2 py-1 font-semibold">Final</th></tr>
          </thead>
          <tbody>
            {(['us', 'them'] as Side[]).map(s => {
              let run = 0;
              return (
                <tr key={s} className="border-t border-zinc-100">
                  <th className="px-2 py-1 text-left font-semibold">{s === 'us' ? us : them}</th>
                  {pp[s].map((v, p) => {
                    run += v;
                    const future = p > g.period && !g.marks.some(m => m.period === p);
                    return <td key={p} className="px-2 py-1 text-center" title={future ? undefined : `${v} in the ${G.periodName(g, p)}`}>{future ? '' : run}</td>;
                  })}
                  <td className="px-2 py-1 text-center font-bold">{G.score(g, s)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>

        <div className="w-full max-w-[27rem]"><PossessionPanel g={g} apply={apply} names={names} /></div>
        <div className="min-w-[22rem] flex-1"><PobStrip g={g} names={names} short={short} /></div>
      </div>

      <div className="mt-3 grid gap-4 min-[1240px]:grid-cols-2">
        <TeamPanel g={g} side="us" act={act} />
        <TeamPanel g={g} side="them" act={act} />
      </div>
      <p className="mt-3 text-xs text-zinc-500">
        In the period column, click above the dashed line to add a 2 (click it again for a 3, again to remove) and below it to award free throws:
        2 linked circles, or 1 right after that player's basket (an and-one); click again at once for one more. Click a circle for made, again to
        remove. Click a foul or time-out to remove it. Undo reverses the last click, including possession entries.
      </p>
      <TripTimingBox timing={timing} onChange={setTiming} />
      {ftNote && (
        <div role="status" className="fixed bottom-4 left-1/2 z-30 -translate-x-1/2 rounded-full bg-zinc-900 px-4 py-2 text-sm font-semibold text-white shadow-lg">{ftNote}</div>
      )}
    </main>
  );
}

// ------------------------------------------------------------------ free-throw trip timing (Ben, 2026-12-12)

const TIMING_KEY = 'scorebook-ft-timing';

/** The free-throw trip windows, kept on this laptop (light per-laptop setting; defaults if storage fails). */
function useTripTiming(): [G.TripTiming, (t: G.TripTiming) => void] {
  const [t, setT] = useState<G.TripTiming>(() => {
    try {
      const v = JSON.parse(localStorage.getItem(TIMING_KEY) ?? 'null');
      if (v && Number.isFinite(v.andOneMs) && Number.isFinite(v.extendMs)) return { andOneMs: v.andOneMs, extendMs: v.extendMs };
    } catch { /* defaults */ }
    return G.TRIP_TIMING;
  });
  const set = (n: G.TripTiming) => { setT(n); try { localStorage.setItem(TIMING_KEY, JSON.stringify(n)); } catch { /* this session only */ } };
  return [t, set];
}

function TripTimingBox({ timing, onChange }: { timing: G.TripTiming; onChange: (t: G.TripTiming) => void }) {
  const field = (label: string, key: keyof G.TripTiming, min: number, max: number, help: string) => (
    <label className="flex items-center gap-2" title={help}>
      <span>{label}</span>
      <input type="number" min={min} max={max} step={1} value={Math.round(timing[key] / 1000)}
        onChange={e => { const v = Number(e.target.value); if (Number.isFinite(v) && v >= min && v <= max) onChange({ ...timing, [key]: v * 1000 }); }}
        className="w-16 rounded border border-zinc-300 px-2 py-1 text-right" />
      <span>s</span>
    </label>
  );
  return (
    <details className="mt-2 text-xs text-zinc-600">
      <summary className="cursor-pointer font-semibold">Free-throw trip timing</summary>
      <div className="mt-2 flex flex-wrap items-center gap-6 rounded-lg border border-zinc-200 bg-white px-3 py-2">
        {field('1 shot (and-one) if that player scored in the last', 'andOneMs', 3, 120, 'Free throws for the player who scored the last basket, this soon after it, start as 1 shot')}
        {field('One more shot if clicked again within', 'extendMs', 1, 10, 'How long the dashed circle stays for adding a shot')}
        <button type="button" className="underline" onClick={() => onChange(G.TRIP_TIMING)}>Reset</button>
        <span className="text-zinc-400">When linked to the tracker, our team's trips follow the tracker when it has them.</span>
      </div>
    </details>
  );
}

// ------------------------------------------------------------------ action tracker link

/**
 * 📡 Tracker: links this game to the action tracker (/track) on a tablet (Ben, 2026-12-09). The scorebook sends
 * jersey numbers, the period, its marks with their click times, time-outs, the arrow and team fouls; the tracker
 * sends its record back, kept with this game on the laptop. The tracker never changes the scorebook.
 */
function TrackerButton({ g, quiet }: { g: LiveGame; quiet: (f: (g: LiveGame) => LiveGame) => void }) {
  const [open, setOpen] = useState(() => !!g.linkCode && !g.track && !g.marks.length);
  const state = useMemo(() => (g.linkCode ? hostState(g, 0) : null), [g]);
  const link = useBbHost(g.linkCode ?? null, state, rec => quiet(x => ({ ...x, track: rec })));
  const label = g.linkCode ? (link.status === 'connected' ? ' · linked' : link.status === 'error' ? ' · problem' : ' · waiting') : '';
  return (
    <span className="relative">
      <button type="button" onClick={() => setOpen(o => !o)} aria-expanded={open}
        className={`rounded-lg border px-3 py-1.5 text-sm font-semibold ${link.status === 'connected' ? 'border-emerald-600 bg-emerald-50 text-emerald-900' : 'border-zinc-300 bg-white hover:bg-zinc-100'}`}>
        📡 Tracker{label}
      </button>
      {open && (
        <div className="absolute left-0 top-full z-30 mt-2 w-80 rounded-xl border border-zinc-200 bg-white p-4 text-sm shadow-xl">
          {g.linkCode ? (
            <>
              <p className="text-zinc-600">On the tablet, open <b>bball-scorebook.github.io/track</b> and type this code:</p>
              <p className="num my-2 text-center text-4xl font-black tracking-[.15em]">{g.linkCode}</p>
              <p className={link.status === 'connected' ? 'font-semibold text-emerald-800' : link.status === 'error' ? 'text-red-700' : 'text-zinc-600'}>
                {link.status === 'connected' ? `Tracker linked${link.plays != null ? ` · ${link.plays} taps received` : ''}.`
                  : link.status === 'error' ? link.error : link.status === 'waiting' ? 'Waiting for the tracker…' : 'Starting…'}
              </p>
              {g.track && link.status !== 'connected' && <p className="mt-1 text-xs text-zinc-500">{g.track.events.length} tracker taps saved with this game.</p>}
              <p className="mt-2 text-xs text-zinc-500">Both devices need internet to pair (gym Wi-Fi or a phone hotspot). The tracker gets jersey numbers only, never names.</p>
              <div className="mt-3 flex gap-2">
                <button type="button" className="rounded-lg border border-zinc-300 px-3 py-1.5 font-semibold" onClick={() => quiet(x => ({ ...x, linkCode: undefined }))}>Stop linking</button>
                <button type="button" className="rounded-lg border border-zinc-300 px-3 py-1.5 font-semibold" onClick={() => setOpen(false)}>Close</button>
              </div>
            </>
          ) : (
            <>
              <p className="text-zinc-600">The action tracker records passes, shots, rebounds, turnovers and defense on a tablet beside this laptop, and checks its score against this scorebook.</p>
              <div className="mt-3 flex gap-2">
                <button type="button" className="rounded-lg bg-accent px-3 py-1.5 font-semibold text-white" onClick={() => quiet(x => ({ ...x, linkCode: linkCode() }))}>Make a link code</button>
                <button type="button" className="rounded-lg border border-zinc-300 px-3 py-1.5 font-semibold" onClick={() => setOpen(false)}>Close</button>
              </div>
            </>
          )}
        </div>
      )}
    </span>
  );
}

// ------------------------------------------------------------------ page

export function LivePage() {
  const { id } = useParams();
  if (!id) return <GameList />;
  if (loadGame(id)?.past) return <Navigate to={`/past/${id}`} replace />;
  return <LiveGameScreen key={id} id={id} />;
}

function LiveGameScreen({ id }: { id: string }) {
  const [g, setG] = useState<LiveGame | null>(() => loadGame(id));
  const [history, setHistory] = useState<LiveGame[]>([]);
  const [setup, setSetup] = useState(() => { const x = loadGame(id); return !x || (x.rosters.us.length === 0 && x.rosters.them.length === 0) || !G.teamLettersLocked(x) || !G.ourTeamReady(x); });
  const [saveFailed, setSaveFailed] = useState(false);

  // Refs hold the latest game and undo history so rapid clicks never act on a stale copy.
  const gRef = useRef(g);
  const historyRef = useRef<LiveGame[]>([]);
  const show = (next: LiveGame) => { gRef.current = next; setG(next); setSaveFailed(!saveGame(next)); };

  const commit = useCallback((next: LiveGame) => show(next), []); // eslint-disable-line react-hooks/exhaustive-deps
  const apply = useCallback((f: (g: LiveGame) => LiveGame) => {
    const prev = gRef.current;
    if (!prev) return;
    const out = f(prev);
    if (out === prev) return;
    const next = G.stampMarks(prev, out, Date.now());
    historyRef.current = [...historyRef.current.slice(-199), prev];
    setHistory(historyRef.current);
    show(next);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // Changes that don't belong in Undo (the tracker's data, the link code).
  const quiet = useCallback((f: (g: LiveGame) => LiveGame) => { const prev = gRef.current; if (prev) show(f(prev)); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const undo = useCallback(() => {
    const h = historyRef.current;
    if (!h.length) return;
    historyRef.current = h.slice(0, -1);
    setHistory(historyRef.current);
    // Undo never switches the tracker link off or drops the tracker's latest data.
    const cur = gRef.current, back = h[h.length - 1];
    show(cur ? { ...back, linkCode: cur.linkCode, track: cur.track } : back);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z' && !(e.target instanceof HTMLInputElement)) { e.preventDefault(); undo(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [undo]);

  if (!g) return <main className="mx-auto max-w-xl p-6"><p>This game is not on this laptop.</p><Link to="/live" className="text-accent underline">Live scoring</Link></main>;
  if (setup) return <Setup g={g} onChange={commit} onDone={() => setSetup(false)} />;
  return <Scoring g={g} apply={apply} quiet={quiet} undo={undo} canUndo={history.length > 0} onSetup={() => setSetup(true)} saveFailed={saveFailed} />;
}
