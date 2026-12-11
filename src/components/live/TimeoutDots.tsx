import type { LiveGame, Side } from '../../live/game.ts';
import * as G from '../../live/game.ts';

/**
 * Time-outs left at a glance, under each team's name beside the score, for the officials (Ben, 2026-12-11). Under
 * split rules (high school): an orange circle for each 60-second ("full") time-out left and a black half circle for
 * each 30 left; a dot disappears when that time-out is used. In overtime, that overtime's full appears with a dark ring.
 */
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
