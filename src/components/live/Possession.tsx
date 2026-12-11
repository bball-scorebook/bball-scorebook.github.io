import { useEffect, useRef, useState } from 'react';
import type { LiveGame, Side } from '../../live/game.ts';
import * as G from '../../live/game.ts';

const ROW = 40;
const possessive = (n: string) => (n.endsWith('s') ? `${n}’` : `${n}’s`);

/** A scrolling number wheel (like a phone's time picker). */
function Wheel({ count, value, onChange, label, pad }: { count: number; value: number; onChange: (v: number) => void; label: string; pad?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const timer = useRef<number | undefined>(undefined);
  const settling = useRef(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (Math.round(el.scrollTop / ROW) !== value) { settling.current = true; el.scrollTo({ top: value * ROW, behavior: 'smooth' }); }
  }, [value]);
  useEffect(() => { if (ref.current) ref.current.scrollTop = value * ROW; }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="relative h-[120px] w-14">
      <div
        ref={ref}
        role="listbox"
        aria-label={label}
        aria-activedescendant={`${label}-${value}`}
        tabIndex={0}
        onScroll={() => {
          window.clearTimeout(timer.current);
          timer.current = window.setTimeout(() => {
            const el = ref.current;
            if (!el) return;
            const v = Math.max(0, Math.min(count - 1, Math.round(el.scrollTop / ROW)));
            if (settling.current) { settling.current = false; if (v === value) return; }
            if (v !== value) onChange(v);
          }, 90);
        }}
        onKeyDown={e => {
          if (e.key === 'ArrowUp') { e.preventDefault(); onChange(Math.max(0, value - 1)); }
          if (e.key === 'ArrowDown') { e.preventDefault(); onChange(Math.min(count - 1, value + 1)); }
        }}
        className="h-full snap-y snap-mandatory overflow-y-auto py-[40px] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {Array.from({ length: count }, (_, i) => (
          <div key={i} id={`${label}-${i}`} role="option" aria-selected={i === value} onClick={() => onChange(i)}
            className={`flex h-10 cursor-pointer snap-center items-center justify-center font-mono text-[28px] font-bold ${i === value ? 'text-orange-400' : 'text-orange-400/30'}`}>
            {pad ? String(i).padStart(2, '0') : i}
          </div>
        ))}
      </div>
      <div className="pointer-events-none absolute inset-x-0 top-0 h-10 bg-gradient-to-b from-zinc-900 to-transparent" />
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-10 bg-gradient-to-t from-zinc-900 to-transparent" />
    </div>
  );
}

/** Minutes and seconds update separately (functional updates), so two quick wheel moves never overwrite each other. */
function ClockPicker({ maxMin, m, s, setM, setS }: { maxMin: number; m: number; s: number; setM: (f: (m: number) => number) => void; setS: (f: (s: number) => number) => void }) {
  const step = (dm: number, ds: number) => {
    if (dm) setM(x => Math.max(0, Math.min(maxMin, x + dm)));
    if (ds) setS(x => (x + ds > 59 ? 0 : x + ds < 0 ? 59 : x + ds));
  };
  const btn = 'h-7 w-9 rounded-md border border-zinc-600 bg-zinc-800 text-xs text-zinc-200 hover:bg-zinc-700';
  return (
    <div className="flex items-center gap-1.5 rounded-xl bg-zinc-900 px-2 py-1">
      <div className="flex flex-col gap-1"><button type="button" className={btn} aria-label="One more minute" onClick={() => step(1, 0)}>▲</button><button type="button" className={btn} aria-label="One less minute" onClick={() => step(-1, 0)}>▼</button></div>
      <Wheel count={maxMin + 1} value={m} onChange={v => setM(() => v)} label="Minutes" />
      <span className="pb-1 font-mono text-[28px] font-bold text-orange-400">:</span>
      <Wheel count={60} value={s} onChange={v => setS(() => v)} label="Seconds" pad />
      <div className="flex flex-col gap-1"><button type="button" className={btn} aria-label="One more second" onClick={() => step(0, 1)}>▲</button><button type="button" className={btn} aria-label="One less second" onClick={() => step(0, -1)}>▼</button></div>
    </div>
  );
}

/** Default wheel time: the last clock entered this period (jump ball or time-out), or just under a full period. */
function defaultClock(g: LiveGame): { m: number; s: number } {
  const maxMin = G.periodMinutes(g, g.period) - 1;
  const last = G.lastClockThisPeriod(g);
  const secs = last ? G.clockSeconds(last) : null;
  if (secs === null || secs >= (maxMin + 1) * 60) return { m: maxMin, s: 59 };
  return { m: Math.floor(secs / 60), s: secs % 60 };
}

export function PossessionPanel({ g, apply, names }: { g: LiveGame; apply: (f: (g: LiveGame) => LiveGame) => void; names: Record<Side, string> }) {
  const step = G.possessionStep(g);
  const [clock, setClock] = useState(() => defaultClock(g));
  const key = `${g.period}-${G.possessionEntries(g).length}-${step.kind}`;
  useEffect(() => { setClock(defaultClock(g)); }, [key]); // eslint-disable-line react-hooks/exhaustive-deps

  const maxMin = G.periodMinutes(g, g.period) - 1;
  const clockText = `${clock.m}:${String(clock.s).padStart(2, '0')}`;
  const last = G.lastClockThisPeriod(g);
  const lastSecs = last ? G.clockSeconds(last) : null;
  const later = step.kind === 'jump' && lastSecs !== null && clock.m * 60 + clock.s > lastSecs;
  const big = 'w-full rounded-xl px-4 py-3 text-lg font-bold leading-tight text-white';

  return (
    <section aria-label="Possession" className="rounded-xl border border-zinc-200 bg-white p-3">
      <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-zinc-500">Possession · {G.periodName(g, g.period)}</h2>
      {step.kind === 'tip' && (
        <>
          <p className="text-2xl font-extrabold">{G.inOvertime(g) ? 'OVERTIME JUMP BALL' : 'TIP-OFF'}</p>
          <p className="mb-2 text-sm text-zinc-600">Who won it? The arrow then points to the other team.</p>
          <div className="grid grid-cols-2 gap-2">
            {(['us', 'them'] as Side[]).map(s => (
              <button key={s} type="button" onClick={() => apply(x => G.recordTip(x, s))}
                className="min-h-14 rounded-xl border-2 border-zinc-300 bg-white px-2 text-base font-bold hover:border-accent hover:bg-accent-soft">{names[s]}</button>
            ))}
          </div>
        </>
      )}
      {step.kind === 'start' && (
        <>
          <p className="text-xl font-extrabold">Start of the {G.periodName(g, g.period)} {G.rulesOfGame(g).periodWord}</p>
          <div className="my-2 flex items-center gap-3">
            <span className="rounded-xl bg-zinc-900 px-3 py-1 font-mono text-3xl font-bold text-orange-400">{G.fullClock(g, g.period)}</span>
            <span className="text-sm text-zinc-600">Full period, set for you.</span>
          </div>
          <button type="button" className={`${big} bg-accent`} onClick={() => apply(x => G.recordPeriodStart(x))}>
            {names[step.side]} has in-bounded the ball at start of quarter
          </button>
        </>
      )}
      {step.kind === 'jump' && (
        <>
          <p className="text-2xl font-extrabold">{possessive(names[step.side])} ball</p>
          <div className="my-2 flex flex-wrap items-center gap-3">
            <ClockPicker maxMin={maxMin} m={Math.min(clock.m, maxMin)} s={clock.s}
              setM={f => setClock(c => ({ ...c, m: f(c.m) }))} setS={f => setClock(c => ({ ...c, s: f(c.s) }))} />
            <span className="max-w-[11rem] text-xs text-zinc-600">Time left when the ball was in-bounded (0–{maxMin} min).</span>
          </div>
          {later && <p role="alert" className="mb-2 rounded bg-orange-100 px-2 py-1 text-sm text-orange-900">More time than the last entry this period ({last}); the clock only runs down.</p>}
          <button type="button" className={`${big} bg-accent`} onClick={() => apply(x => G.recordJumpInbound(x, clockText))}>
            {names[step.side]} has in-bounded the ball
          </button>
          <button type="button" onClick={() => apply(x => G.cancelJumpBall(x))} className="mt-2 text-sm font-semibold text-zinc-600 underline">Cancel</button>
        </>
      )}
      {step.kind === 'idle' && (
        <>
          <button type="button" className={`${big} bg-zinc-900 py-4 text-xl tracking-wide`} onClick={() => apply(x => G.callJumpBall(x))}>JUMP BALL</button>
          <p className="mt-2 text-sm text-zinc-600">Arrow: <strong>{names[step.side]}</strong> gets the next held ball.</p>
        </>
      )}
    </section>
  );
}

/** Time-out: the scorekeeper sets the time left on the same wheels, then records it. */
export function TimeoutDialog({ g, team, onRecord, onCancel }: { g: LiveGame; team: string; onRecord: (clock: string) => void; onCancel: () => void }) {
  const [clock, setClock] = useState(() => defaultClock(g));
  const maxMin = G.periodMinutes(g, g.period) - 1;
  const clockText = `${Math.min(clock.m, maxMin)}:${String(clock.s).padStart(2, '0')}`;
  const last = G.lastClockThisPeriod(g);
  const lastSecs = last ? G.clockSeconds(last) : null;
  const later = lastSecs !== null && clock.m * 60 + clock.s > lastSecs;
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.querySelector<HTMLElement>('[role=listbox]')?.focus();
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') onCancel(); };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [onCancel]);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={onCancel}>
      <div ref={ref} role="dialog" aria-modal="true" aria-labelledby="timeout-title" onClick={e => e.stopPropagation()}
        className="w-full max-w-sm rounded-2xl bg-white p-4 shadow-xl">
        <p id="timeout-title" className="text-2xl font-extrabold">Time-out: {team}</p>
        <p className="text-sm text-zinc-600">{G.periodName(g, g.period)}{G.inOvertime(g) ? '' : ` ${G.rulesOfGame(g).periodWord}`} · time left when it was called (0–{maxMin} min)</p>
        <div className="my-3 flex justify-center">
          <ClockPicker maxMin={maxMin} m={Math.min(clock.m, maxMin)} s={clock.s}
            setM={f => setClock(c => ({ ...c, m: f(c.m) }))} setS={f => setClock(c => ({ ...c, s: f(c.s) }))} />
        </div>
        {later && <p role="alert" className="mb-2 rounded bg-orange-100 px-2 py-1 text-sm text-orange-900">More time than the last entry this period ({last}); the clock only runs down.</p>}
        <button type="button" onClick={() => onRecord(clockText)} className="w-full rounded-xl bg-accent px-4 py-3 text-lg font-bold text-white">
          Record time-out at {clockText}
        </button>
        <button type="button" onClick={onCancel} className="mt-2 w-full text-sm font-semibold text-zinc-600 underline">Cancel</button>
      </div>
    </div>
  );
}

const KIND = { tip: 'Tip-off won by', start: 'In-bounded to start:', jump: 'Jump ball, in-bounded by' } as const;

export function PobStrip({ g, names, short }: { g: LiveGame; names: Record<Side, string>; short: Record<Side, string> }) {
  const entries = G.possessionEntries(g);
  const rows = Math.max(2, Math.ceil(entries.length / 10));
  return (
    <section aria-label="POB strip" className="min-w-0 rounded-xl border border-zinc-200 bg-white p-3">
      <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-zinc-500">POB (fills in automatically)</h2>
      <div className="grid grid-cols-10 overflow-hidden rounded border-[1.5px] border-zinc-800">
        {Array.from({ length: rows * 10 }, (_, i) => {
          const e = entries[i];
          const cut = e && i > 0 && entries[i - 1].period !== e.period;
          return (
            <div key={i} title={e ? `${G.periodName(g, e.period)}: ${KIND[e.ap ?? 'jump']} ${names[e.side]}` : undefined}
              className={`grid h-9 grid-cols-[38%_62%] border-b border-r-[1.5px] border-b-zinc-300 border-r-zinc-800 text-sm font-bold [&:nth-child(10n)]:border-r-0 ${cut ? 'shadow-[inset_4px_0_0_#18181b]' : ''}`}>
              <span className="flex items-center justify-center border-r border-dashed border-zinc-400 bg-zinc-100">{e ? short[e.side] : ''}</span>
              <span className="num flex items-center justify-center">{e?.clock ?? ''}</span>
            </div>
          );
        })}
      </div>
      <ol className="num mt-2 max-h-28 space-y-0.5 overflow-y-auto pl-5 text-xs text-zinc-700" aria-label="Possession log">
        {entries.length === 0 && <li className="list-none text-zinc-500">No entries yet.</li>}
        {entries.map(e => (
          <li key={e.id}>{G.periodName(g, e.period)} · {e.clock} · {KIND[e.ap ?? 'jump']} {names[e.side]} → arrow to {names[e.side === 'us' ? 'them' : 'us']}</li>
        ))}
      </ol>
    </section>
  );
}
