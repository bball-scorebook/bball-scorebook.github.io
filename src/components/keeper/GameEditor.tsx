import { useMemo, useState, type ReactNode } from 'react';
import { keptFouls, keptPeriods, keptShooting, type PeriodLine, type PlayerLine, type TeamTotals } from '../../stats/types.ts';
import { gameRules, linePoints } from '../../stats/season.ts';
import type { RuleProfile } from '../../rules/profiles.ts';
import { checkGame } from '../../stats/validate.ts';
import { applyScan, blankLine, blankPeriods, blankTotals, draftToGame, type Draft } from '../../scan/draft.ts';
import { scanPage } from '../../scan/api.ts';
import type { BookLayout } from '../../scan/extraction.ts';

const LAYOUT_KEY = 'scorebook-scan-layout';
const savedLayout = (): BookLayout => {
  try { return localStorage.getItem(LAYOUT_KEY) === 'older' ? 'older' : 'current'; } catch { return 'current'; }
};

const toInt = (s: string) => {
  const v = Number.parseInt(s, 10);
  return Number.isNaN(v) || v < 0 ? 0 : v;
};

function Num({ value, onChange, label, wide }: { value: number; onChange: (v: number) => void; label: string; wide?: boolean }) {
  return (
    <input
      type="text"
      inputMode="numeric"
      pattern="[0-9]*"
      aria-label={label}
      value={String(value)}
      onFocus={e => e.currentTarget.select()}
      onChange={e => onChange(toInt(e.target.value.replace(/\D/g, '')))}
      className={`num rounded-md border border-zinc-300 bg-white px-1 py-1.5 text-right ${wide ? 'w-16' : 'w-9 sm:w-11'}`}
    />
  );
}

function Section({ title, children, aside }: { title: string; children: ReactNode; aside?: ReactNode }) {
  return (
    <section className="rounded-xl border border-zinc-200 bg-white p-3 sm:p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold">{title}</h3>
        {aside}
      </div>
      {children}
    </section>
  );
}

function ScanButton({ label, onFile, busy }: { label: string; onFile: (f: File) => void; busy: boolean }) {
  return (
    <label className={`inline-flex cursor-pointer items-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold ${busy ? 'bg-zinc-200 text-zinc-500' : 'bg-zinc-900 text-white hover:bg-zinc-700'}`}>
      {busy ? 'Reading photo…' : label}
      <input
        type="file"
        accept="image/*"
        className="sr-only"
        disabled={busy}
        onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) onFile(f); }}
      />
    </label>
  );
}

function PeriodInputs({ value, onChange, who, rules }: { value: PeriodLine; onChange: (p: PeriodLine) => void; who: string; rules: RuleProfile }) {
  const set = (k: 'points' | 'teamFouls', i: number, v: number) => onChange({ ...value, [k]: value[k].map((x, j) => (j === i ? v : x)) });
  const labels = rules.labels.slice(0, value.points.length);
  return (
    <div className="overflow-x-auto">
      <table className="num text-sm">
        <thead className="text-xs text-zinc-500">
          <tr><th className="pr-2 text-left font-medium" />{labels.map(l => <th key={l} className="px-0.5 font-medium">{l}</th>)}</tr>
        </thead>
        <tbody>
          <tr>
            <th className="pr-2 text-left text-xs font-medium text-zinc-600">Points</th>
            {value.points.map((v, i) => <td key={i} className="px-0.5 py-0.5"><Num value={v} onChange={x => set('points', i, x)} label={`${who} points, period ${labels[i]}`} /></td>)}
          </tr>
          <tr>
            <th className="pr-2 text-left text-xs font-medium text-zinc-600">Team fouls</th>
            {value.teamFouls.map((v, i) => <td key={i} className="px-0.5 py-0.5"><Num value={v} onChange={x => set('teamFouls', i, x)} label={`${who} team fouls, period ${labels[i]}`} /></td>)}
          </tr>
        </tbody>
      </table>
      <div className="mt-2 flex gap-3 text-xs">
        {value.points.length === 5
          ? <button type="button" className="text-accent underline" onClick={() => onChange({ points: [...value.points, 0], teamFouls: [...value.teamFouls, 0] })}>Add overtime</button>
          : <button type="button" className="text-accent underline" onClick={() => onChange({ points: value.points.slice(0, 5), teamFouls: value.teamFouls.slice(0, 5) })}>Remove overtime</button>}
      </div>
    </div>
  );
}

const PLAYER_COLS: { k: keyof Omit<PlayerLine, 'jersey' | 'points' | 'kept'>; label: string; title: string }[] = [
  { k: 'periods', label: 'PER', title: 'Periods played' },
  { k: 'fouls', label: 'PF', title: 'Personal fouls' },
  { k: 'techs', label: 'T', title: 'Technical fouls' },
  { k: 'fg2', label: '2s', title: 'Two-point field goals' },
  { k: 'fg3', label: '3s', title: 'Three-point field goals' },
  { k: 'fta', label: 'FTA', title: 'Free throws attempted' },
  { k: 'ftm', label: 'FTM', title: 'Free throws made' },
];

/** Whether a column was kept on the line's sheet (totals-only sheets leave some out). */
const colKept = (l: PlayerLine, k: (typeof PLAYER_COLS)[number]['k']) =>
  k === 'periods' ? keptPeriods(l) : k === 'fouls' || k === 'techs' ? keptFouls(l) : keptShooting(l);

/** A new row shaped like the game's other rows (same stats kept). */
const likeOthers = (players: PlayerLine[]): PlayerLine => {
  const first = players[0];
  if (!first || (!first.kept && first.points === undefined)) return blankLine();
  return { ...blankLine(), ...(keptShooting(first) ? {} : { points: 0 }), ...(first.kept ? { kept: first.kept } : {}) };
};

const TOTAL_COLS: { k: keyof TeamTotals; label: string }[] = [
  { k: 'fg2', label: "2's" }, { k: 'fg3', label: "3's" }, { k: 'fta', label: 'FTA' }, { k: 'ftm', label: 'FTM' }, { k: 'fouls', label: 'Fouls' }, { k: 'techs', label: 'Techs' },
];

/**
 * Photo scanning is shelved (Ben, 2026-12-09: the readings need more training on the scorebook first). The code stays;
 * set this to true to bring back the scan buttons and the "Photos come from" choice.
 */
const SCANNING = false;

export function GameEditor({ initial, title, onSave, onCancel }: {
  initial: Draft;
  title: string;
  onSave: (d: Draft) => Promise<void>;
  onCancel: () => void;
}) {
  const [d, setD] = useState<Draft>(initial);
  const [notes, setNotes] = useState<string[]>([]);
  const [busy, setBusy] = useState<'ours' | 'opp' | 'save' | null>(null);
  const [error, setError] = useState('');
  const [override, setOverride] = useState(false);
  const [layout, setLayoutState] = useState<BookLayout>(savedLayout);
  const setLayout = (l: BookLayout) => {
    setLayoutState(l);
    try { localStorage.setItem(LAYOUT_KEY, l); } catch { /* remembered for this visit only */ }
  };

  const issues = useMemo(() => checkGame({ id: 'draft', ...draftToGame(d) }), [d]);
  // The game's rule profile, from its saved sheet (COMSAC for every game so far).
  const rules = gameRules(draftToGame(d));
  const errors = issues.filter(i => i.level === 'error');
  const lineTotal = d.players.reduce((s, l) => s + linePoints(l), 0);

  const scan = async (file: File, which: 'ours' | 'opp') => {
    setBusy(which); setError('');
    try {
      const result = await scanPage(file, layout);
      const applied = applyScan(d, result, which);
      setD(applied.draft);
      setNotes(n => [...n.filter(x => !x.startsWith(which === 'ours' ? 'Our team' : 'Opponent')), ...applied.notes]);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not read the photo.');
    } finally {
      setBusy(null);
    }
  };

  const setLine = (i: number, patch: Partial<PlayerLine>) => setD(x => ({ ...x, players: x.players.map((l, j) => (j === i ? { ...l, ...patch } : l)) }));
  const valid = d.date && d.opponent.trim();
  const canSave = !!valid && (errors.length === 0 || override) && busy === null;

  const save = async () => {
    setBusy('save'); setError('');
    try { await onSave(d); } catch (e) { setError(e instanceof Error ? e.message : 'Saving failed.'); setBusy(null); }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-xl font-bold">{title}</h2>
        <button type="button" onClick={onCancel} className="text-sm font-semibold text-zinc-600 hover:text-zinc-900">Cancel</button>
      </div>

      {d.sheet && (
        <p className="rounded-lg bg-zinc-100 px-3 py-2 text-sm text-zinc-700">
          This game comes with its full live-scoring record (jersey numbers only), so coaches can download the filled-in scoresheets.
          Changes you make here update the totals, not the recorded sheets.
        </p>
      )}

      <Section title="Game">
        <div className="grid gap-3 sm:grid-cols-3">
          <label className="text-sm">
            <span className="mb-1 block text-zinc-600">Date</span>
            <input type="date" value={d.date} onChange={e => setD({ ...d, date: e.target.value })} className="w-full rounded-md border border-zinc-300 px-2 py-1.5" />
            {!d.date && <span className="mt-1 block text-xs text-zinc-500">Filled in from the scan if the DATE box is readable.</span>}
          </label>
          <label className="text-sm">
            <span className="mb-1 block text-zinc-600">Opponent</span>
            <input value={d.opponent} maxLength={80} onChange={e => setD({ ...d, opponent: e.target.value })} placeholder="School or team" className="w-full rounded-md border border-zinc-300 px-2 py-1.5" />
          </label>
          <fieldset className="text-sm">
            <legend className="mb-1 text-zinc-600">Where</legend>
            <div className="flex gap-2">
              {(['home', 'away'] as const).map(s => (
                <label key={s} className={`flex-1 cursor-pointer rounded-md border px-3 py-1.5 text-center font-medium ${d.site === s ? 'border-zinc-900 bg-zinc-900 text-white' : 'border-zinc-300'}`}>
                  <input type="radio" name="site" value={s} checked={d.site === s} onChange={() => setD({ ...d, site: s })} className="sr-only" />
                  {s === 'home' ? 'Home' : 'Away'}
                </label>
              ))}
            </div>
          </fieldset>
        </div>
      </Section>

      {SCANNING && !d.sheet && (
        <fieldset className="rounded-xl border border-zinc-200 bg-white px-4 py-3 text-sm">
          <legend className="px-1 font-semibold text-zinc-700">Photos come from</legend>
          <div className="flex flex-wrap gap-2">
            {([['current', 'Norup scorebook (5 periods)'], ['older', 'Older book (4 quarters)']] as const).map(([v, label]) => (
              <label key={v} className={`cursor-pointer rounded-md border px-3 py-1.5 font-medium ${layout === v ? 'border-zinc-900 bg-zinc-900 text-white' : 'border-zinc-300'}`}>
                <input type="radio" name="layout" value={v} checked={layout === v} onChange={() => setLayout(v)} className="sr-only" />
                {label}
              </label>
            ))}
          </div>
          {layout === 'older' && (
            <p className="mt-2 text-xs text-zinc-600">
              Reads the marks in the period columns: 2 and 3 for baskets, a filled dot for a made free throw, a circled X for a miss.
              The line drawn in the 2ND QTR column splits periods 2 and 3; 3RD QTR is period 4 and 4TH QTR is period 5.
              Periods played counts the strokes through QUARTERS PLAYED (an X in 2Q is two). The 5th-period team fouls come from the tally at the bottom of the page.
            </p>
          )}
        </fieldset>
      )}

      <Section title="Our team" aside={SCANNING && <ScanButton label="Scan our page" busy={busy === 'ours'} onFile={f => scan(f, 'ours')} />}>
        <div className="overflow-x-auto">
          <table className="num w-full text-sm">
            <thead className="text-xs text-zinc-500">
              <tr>
                <th className="pr-1 text-left font-medium">No.</th>
                {PLAYER_COLS.map(c => <th key={c.k} title={c.title} className="px-0.5 font-medium">{c.label}</th>)}
                <th className="px-1 text-right font-medium">PTS</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {d.players.map((l, i) => (
                <tr key={i}>
                  <td className="py-0.5 pr-1">
                    <input value={l.jersey} inputMode="numeric" maxLength={2} aria-label="Jersey number" onChange={e => setLine(i, { jersey: e.target.value.replace(/\D/g, '') })}
                      className="w-10 rounded-md border border-zinc-300 px-1 py-1.5 text-right font-semibold sm:w-11" />
                  </td>
                  {PLAYER_COLS.map(c => (
                    <td key={c.k} className="px-0.5 py-0.5">
                      {colKept(l, c.k)
                        ? <Num value={l[c.k]} onChange={v => setLine(i, { [c.k]: v })} label={`#${l.jersey} ${c.title}`} />
                        : <span title="Not kept on this game's sheet" className="block text-center text-zinc-400">—</span>}
                    </td>
                  ))}
                  {keptShooting(l)
                    ? <td className="px-1 text-right font-bold">{linePoints(l)}</td>
                    : <td className="px-0.5 py-0.5 text-right"><Num value={l.points ?? 0} onChange={v => setLine(i, { points: v })} label={`#${l.jersey} points`} /></td>}
                  <td className="pl-1">
                    <button type="button" aria-label={`Remove #${l.jersey}`} onClick={() => setD({ ...d, players: d.players.filter((_, j) => j !== i) })} className="px-1 text-zinc-400 hover:text-red-700">✕</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="mt-2 flex flex-wrap items-center justify-between gap-3">
          <button type="button" onClick={() => setD({ ...d, players: [...d.players, likeOthers(d.players)] })} className="text-sm font-semibold text-accent underline">Add player row</button>
          <div className="flex items-center gap-2 text-sm">
            <span className="text-zinc-600">Final score</span>
            <Num value={d.ourScore} onChange={v => setD({ ...d, ourScore: v })} label="Our final score" wide />
            <span className={`text-xs ${lineTotal === d.ourScore ? 'text-zinc-500' : 'font-semibold text-red-700'}`}>players add to {lineTotal}</span>
          </div>
        </div>
        <div className="mt-4 border-t border-zinc-100 pt-3">
          {d.ourPeriods ? (
            <>
              <div className="mb-1 flex items-center justify-between text-xs">
                <span className="font-semibold text-zinc-600">By period</span>
                <button type="button" className="text-zinc-500 underline" onClick={() => setD({ ...d, ourPeriods: null })}>Leave out</button>
              </div>
              <PeriodInputs rules={rules} who="Our" value={d.ourPeriods} onChange={p => setD({ ...d, ourPeriods: p })} />
            </>
          ) : <button type="button" className="text-sm text-accent underline" onClick={() => setD({ ...d, ourPeriods: blankPeriods(rules) })}>Add period scores and team fouls</button>}
        </div>
      </Section>

      <Section title="Opponent (team totals only)" aside={SCANNING && <ScanButton label="Scan their page" busy={busy === 'opp'} onFile={f => scan(f, 'opp')} />}>
        <div className="flex items-center gap-2 text-sm">
          <span className="text-zinc-600">Final score</span>
          <Num value={d.oppScore} onChange={v => setD({ ...d, oppScore: v })} label="Opponent final score" wide />
        </div>
        <div className="mt-3 border-t border-zinc-100 pt-3">
          {d.oppTotals ? (
            <>
              <div className="mb-1 flex items-center justify-between text-xs">
                <span className="font-semibold text-zinc-600">Team totals</span>
                <button type="button" className="text-zinc-500 underline" onClick={() => setD({ ...d, oppTotals: null })}>Leave out</button>
              </div>
              <div className="flex flex-wrap gap-2">
                {TOTAL_COLS.map(c => (
                  <label key={c.k} className="flex flex-col items-center text-xs text-zinc-500">
                    {c.label}
                    <Num value={d.oppTotals![c.k]} onChange={v => setD({ ...d, oppTotals: { ...d.oppTotals!, [c.k]: v } })} label={`Opponent ${c.label}`} />
                  </label>
                ))}
              </div>
            </>
          ) : <button type="button" className="text-sm text-accent underline" onClick={() => setD({ ...d, oppTotals: blankTotals() })}>Add opponent team totals</button>}
        </div>
        <div className="mt-3 border-t border-zinc-100 pt-3">
          {d.oppPeriods ? (
            <>
              <div className="mb-1 flex items-center justify-between text-xs">
                <span className="font-semibold text-zinc-600">By period</span>
                <button type="button" className="text-zinc-500 underline" onClick={() => setD({ ...d, oppPeriods: null })}>Leave out</button>
              </div>
              <PeriodInputs rules={rules} who="Opponent" value={d.oppPeriods} onChange={p => setD({ ...d, oppPeriods: p })} />
            </>
          ) : <button type="button" className="text-sm text-accent underline" onClick={() => setD({ ...d, oppPeriods: blankPeriods(rules) })}>Add opponent period scores and team fouls</button>}
        </div>
      </Section>

      {(notes.length > 0 || issues.length > 0) && (
        <Section title="Check before saving">
          {issues.length > 0 && (
            <ul className="space-y-1 text-sm">
              {issues.map((i, k) => (
                <li key={k} className={i.level === 'error' ? 'text-red-800' : 'text-amber-800'}>
                  <span className="font-semibold">{i.where}:</span> {i.message}
                </li>
              ))}
            </ul>
          )}
          {notes.length > 0 && (
            <>
              <h4 className="mt-3 text-xs font-semibold uppercase tracking-wide text-zinc-500">From the scan</h4>
              <ul className="mt-1 list-disc space-y-1 pl-5 text-sm text-zinc-700">{notes.map((n, k) => <li key={k}>{n}</li>)}</ul>
            </>
          )}
        </Section>
      )}

      {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p>}

      <div className="sticky bottom-0 -mx-3 flex flex-wrap items-center justify-end gap-3 border-t border-zinc-200 bg-zinc-50/95 px-3 py-3 backdrop-blur sm:mx-0 sm:rounded-xl sm:border">
        {errors.length > 0 && (
          <label className="mr-auto flex items-center gap-2 text-sm text-zinc-700">
            <input type="checkbox" checked={override} onChange={e => setOverride(e.target.checked)} />
            The paper sheet really says this; save anyway
          </label>
        )}
        {!valid && <span className="mr-auto text-sm text-zinc-500">Add the date and opponent to save.</span>}
        <button type="button" onClick={save} disabled={!canSave} className="rounded-lg bg-accent px-5 py-2.5 font-semibold text-white disabled:cursor-not-allowed disabled:opacity-40">
          {busy === 'save' ? 'Saving…' : 'Save game'}
        </button>
      </div>
    </div>
  );
}
