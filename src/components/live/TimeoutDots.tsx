import { useEffect, useState } from 'react';
import type { LiveGame, Side } from '../../live/game.ts';
import * as G from '../../live/game.ts';

/**
 * PROTOTYPE (Ben, 2026-12-11): time-outs left at a glance, beside the score, for the officials. Under split rules
 * (high school): an orange circle for each 60-second ("full") time-out left and a black half circle for each 30 left;
 * a dot disappears when that time-out is used (Ben, 2026-12-11). Overtime fulls (dark ring) appear in overtime. Overtime boxes appear once the game is in overtime. Two placements to compare:
 * one strip for both teams, or each team's dots under its own name.
 */
export type RefPlace = 'strip' | 'split';
const KEY = 'scorebook-hs-timeout-place';
export const readPlace = (): RefPlace => { try { return localStorage.getItem(KEY) === 'split' ? 'split' : 'strip'; } catch { return 'strip'; } };

export function useRefPlace(): [RefPlace, (p: RefPlace) => void] {
  const [place, setState] = useState<RefPlace>(readPlace);
  useEffect(() => { const on = () => setState(readPlace()); window.addEventListener('hs-place', on); return () => window.removeEventListener('hs-place', on); }, []);
  const set = (p: RefPlace) => { setState(p); try { localStorage.setItem(KEY, p); } catch { /* this visit only */ } window.dispatchEvent(new Event('hs-place')); };
  return [place, set];
}

function Dot({ len, used, ot }: { len: 60 | 30; used: boolean; ot: boolean }) {
  const title = `${len === 60 ? 'Full (60-second)' : '30-second'}${ot ? ' overtime' : ''} time-out${used ? ', used' : ', available'}`;
  if (len === 60) {
    return (
      <svg width="16" height="16" viewBox="0 0 16 16" role="img" aria-label={title}><title>{title}</title>
        <circle cx="8" cy="8" r="6.25" fill="#ea580c" stroke={ot ? '#18181b' : 'none'} strokeWidth={ot ? 1.5 : 0} />
      </svg>
    );
  }
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" role="img" aria-label={title}><title>{title}</title>
      <path d="M8 1.75 A6.25 6.25 0 0 0 8 14.25 Z" fill="#18181b" />
    </svg>
  );
}

/** One team's dots: fulls, 30s, then any overtime time-outs once in overtime. */
export function TimeoutDots({ g, side }: { g: LiveGame; side: Side }) {
  const reg = G.regulationOf(g), otNow = g.period >= reg ? g.period - reg : null;
  const boxes = G.lenTimeoutBoxes(g, side).filter(b => b.ot === null || (otNow !== null && b.ot <= otNow));
  // Only the time-outs still available are drawn.
  const left = boxes.filter(b => !b.mark);
  const full = left.filter(b => b.len === 60), short = left.filter(b => b.len === 30);
  if (!left.length) return <span className="text-[10px] font-semibold uppercase text-red-700">none</span>;
  return (
    <span className="inline-flex items-center gap-1" aria-label={`Time-outs left: ${left.filter(b => b.len === 60).length} full, ${left.filter(b => b.len === 30).length} thirty`}>
      <span className="inline-flex">{full.map((b, i) => <Dot key={i} len={60} used={!!b.mark} ot={b.ot !== null} />)}</span>
      <span className="inline-flex">{short.map((b, i) => <Dot key={i} len={30} used={!!b.mark} ot={false} />)}</span>
    </span>
  );
}

/** The switch between the two placements (prototype only). */
export function PlaceSwitch() {
  const [place, set] = useRefPlace();
  return (
    <span className="inline-flex overflow-hidden rounded border border-dashed border-accent text-[10px] font-semibold" title="Prototype: where the time-outs-left dots go">
      {(['strip', 'split'] as RefPlace[]).map(p => (
        <button key={p} type="button" onClick={() => set(p)} className={`px-1.5 py-0.5 ${place === p ? 'bg-accent text-white' : 'bg-white text-accent'}`}>{p === 'strip' ? 'One strip' : 'Under names'}</button>
      ))}
    </span>
  );
}

/** Placement 1: one small strip beside the score, both teams, by their POB letters. */
export function TimeoutStrip({ g }: { g: LiveGame }) {
  const letters = G.teamLetters(g);
  return (
    <span className="inline-flex items-center gap-2 rounded-lg border border-zinc-300 bg-white px-2 py-1 text-xs font-bold text-zinc-700" title="Time-outs left: orange circle = full, black half circle = 30">
      <span className="text-[10px] font-semibold uppercase text-zinc-500">T/O</span>
      <span className="inline-flex items-center gap-1">{letters.us}<TimeoutDots g={g} side="us" /></span>
      <span className="h-4 w-px bg-zinc-300" />
      <span className="inline-flex items-center gap-1">{letters.them}<TimeoutDots g={g} side="them" /></span>
    </span>
  );
}
