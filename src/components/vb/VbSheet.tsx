import { useEffect, useRef } from 'react';
import { ROMAN, commentLine, playSet, sides, type Match, type SetState, type SheetMark, type Side } from '../../volleyball/match.ts';

const COLS = 20;
const SUB_HEX = { red: '#d4162e', blue: '#1559e6', green: '#13883e', '': '' } as const;
// Drawn in the cell's own 23×24 box (Ben, 2026-12-05): the loss bar fills the right edge top to bottom with the line
// running into it; the unsuccessful-serve X runs nearly the full height, with the line running into its crossing.
const LOSS = <><path d="M3.5 12H17.5" strokeWidth="1.6" strokeLinecap="butt" /><rect x="17" y="0" width="6" height="24" stroke="none" /></>;
const UNS = <path d="M2.5 12H15.75M11 2.5L20.5 21.5M20.5 2.5L11 21.5" strokeWidth="1.6" fill="none" />; // same weight as the loss line (Ben)
const Glyph = ({ kind, color = '#111' }: { kind: 'loss' | 'serr'; color?: string }) =>
  <svg className="lm" viewBox="0 0 23 24" preserveAspectRatio="none" stroke={color} fill={color}>{kind === 'loss' ? LOSS : UNS}</svg>;

export interface SheetMeta { date: string; site: string; start: string; end: string; scorer: string }
const fmtDate = (v: string) => (v ? new Date(`${v}T12:00:00`).toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }) : '');

function Mark({ mk, last }: { mk: SheetMark; last: number }) {
  const color = 'col' in mk && mk.col ? SUB_HEX[mk.col] : undefined;
  const cls = `c${mk.ei === last ? ' new' : ''}`;
  const style = color ? { color } : undefined;
  if (mk.k === 'pt') return <span className={`${cls} pt${mk.so ? ' so' : ''}`} style={style}><b>{mk.pen ? 'P' : ''}{mk.n}{mk.ace && <sup>A</sup>}</b></span>;
  if (mk.k === 'loss') {
    if (mk.pen) return <span className={`${cls} tx`} style={style}>P-</span>;
    return <span className={cls} style={style} title={mk.serr ? 'Unsuccessful serve' : 'Loss of rally, end of service'}><Glyph kind={mk.serr ? 'serr' : 'loss'} color={color} /></span>;
  }
  if (mk.k === 'S' || mk.k === 'SX') return <span className={`${cls} tx`} title={`#${mk.inN} in for #${mk.out}`}>{mk.k}</span>;
  return <span className={`${cls} tx`} style={style}>{mk.k}</span>;
}

type PlayerClick = (t: Side, pos: number, entry: number) => void;
function Box({ m, i, d, t, mirror, live, onPlayer }: { m: Match; i: number; d: SetState; t: Side; mirror: boolean; live: boolean; onPlayer?: PlayerClick }) {
  const s = m.sets[i], last = live ? s.events.length - 1 : -9, [L, R] = sides(m), opp = t === L ? R : L;
  const nTo = Math.max(m.rules.tos, d.timeouts[t].length);
  const nSub = Math.max(m.rules.subs, d.subs[t]);
  return (
    <div className={`box${mirror ? ' mir' : ''}`}>
      <div className="g">
        <div className="bh">
          <div className="hset">Set <b>{i + 1}</b></div>
          {Array.from({ length: nTo }, (_, k) => {
            const x = d.timeouts[t][k];
            return <div key={k} className={`to${k >= m.rules.tos ? ' x' : ''}${x && x.ei === last ? ' new' : ''}`}>Time out {k + 1}<b>{x ? `${x.score[t]}-${x.score[opp]}` : ' '}</b></div>;
          })}
          <div className="wl">W / L<b>{s.done ? (d.winner === t ? 'W' : 'L') : ' '}</b></div>
          <div className="fsv">First serve<b>{s.first === t ? '✓' : ' '}</b></div>
          <div className="ref">Ref. initials<b>{' '}</b></div>
        </div>
        <div className="ch"><span>SRV</span><span>PLAYER'S #</span><span className="tn">TEAM <em>{m.names[t]} · {t === 'home' ? 'Home' : 'Visitor'}</em> PLAY-BY-PLAY</span></div>
        {ROMAN.map((r, p) => {
          const marks = d.rows[t][p], n = Math.max(COLS * 2, Math.ceil((marks.length + 1) / COLS) * COLS);
          const col = d.players[t][p];
          const cur = live && d.serving === t && d.ridx[t] === p, nxt = live && d.serving !== t && d.ridx[t] === p;
          return (
            <div key={r} className={`row${p % 2 ? ' alt' : ''}`}>
              <div className={`rn${cur ? ' cur' : ''}${nxt ? ' nxt' : ''}`}>{r}</div>
              <div className={`pl${col.length < 2 ? '' : col.length < 7 ? ' z2' : ' z4'}`}>
                {col.map((x, k) => onPlayer
                  ? <button type="button" key={k} className="fix" title={k ? 'Fix this substitution' : 'Fix the lineup'} style={x.col ? { color: SUB_HEX[x.col] } : undefined} onClick={() => onPlayer(t, p, k)}>{x.num}</button>
                  : <span key={k} style={x.col ? { color: SUB_HEX[x.col] } : undefined}>{x.num}</span>)}
              </div>
              <div className="pbp">{Array.from({ length: n }, (_, k) => (marks[k] ? <Mark key={k} mk={marks[k]} last={last} /> : <span key={k} className="c" />))}</div>
            </div>
          );
        })}
        <div className="subs">SUBS:&nbsp;{Array.from({ length: nSub }, (_, k) => <i key={k} className={`${k < d.subs[t] ? 'u' : ''}${k >= m.rules.subs ? ' over' : ''}`}>{k + 1}</i>)}</div>
      </div>
      <div className="pc">
        <div className="rl">RALLY SCORING:<br />CIRCLE THE<br />SIDEOUT POINTS</div>
        <div className="ph">POINTS</div>
        <div className="pts">
          {Array.from({ length: 36 }, (_, k) => {
            const r = Math.floor(k / 3), c = k % 3, nn = r + 1 + c * 12, x = d.points[t][nn - 1];
            return (
              <span key={k} className={`${[15, 25, 30].includes(nn) ? 'sh' : ''}${x ? ' d' : ''}${x && x.so ? ' ci' : ''}${x && x.ei === last ? ' new' : ''}`}>
                {nn}{x && !x.so && <svg className="sl" viewBox="0 0 10 10" preserveAspectRatio="none"><path d="M1 9.5L9 .5" stroke="#111" strokeWidth="1.2" fill="none" vectorEffect="non-scaling-stroke" /></svg>}
              </span>
            );
          })}
        </div>
        {d.points[t].length > 36 && <div className="more">+ points 37–{d.points[t].length}</div>}
        <div className="fs"><span>FINAL<br />SCORE</span> <b>{s.done ? d.score[t] : ''}</b></div>
      </div>
    </div>
  );
}

export function KeyLine({ withScores }: { withScores: boolean }) {
  return (
    <div className="foot"><div className="key">
      <span><b>7</b>Point (serving)</span><span><b className="so"><i>7</i></b>Sideout point</span><span><b>7<sup style={{ fontSize: 8 }}>A</sup></b>Ace</span>
      <span><b className="w"><Glyph kind="loss" /></b>Loss of rally, end of service</span><span><b className="w"><Glyph kind="serr" /></b>Unsuccessful serve</span>
      <span><b>P7</b>Penalty point</span><span><b>P-</b>Penalty loss of rally</span><span><b>T</b>Time-out · <b>TX</b>opponent's</span><span><b>S</b>Sub · <b>SX</b>opponent's</span>
      {withScores && <span><b className="w">9-7</b>Score after a comment: when it happened, left team first</span>}
    </div></div>
  );
}

/** The current set's sheet, scaled to fit its container. */
export function VbSheet({ m, i, meta, live, onPlayer }: { m: Match; i: number; meta: SheetMeta; live: boolean; onPlayer?: PlayerClick }) {
  const wrap = useRef<HTMLDivElement>(null), sheet = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const w = wrap.current, s = sheet.current;
    if (!w || !s) return;
    const fit = () => { s.style.zoom = '1'; s.style.zoom = Math.min(1.3, (w.clientWidth - 2) / s.offsetWidth).toFixed(3); };
    const ro = new ResizeObserver(fit); ro.observe(w); fit();
    return () => ro.disconnect();
  }, []);
  const d = playSet(m, i), [L, R] = sides(m), com = commentLine(m, i);
  return (
    <div className="sheetwrap" ref={wrap}>
      <div className="sheet" ref={sheet}>
        <div className="shd">
          <div className="tt"><b>Rally scoring</b> · {m.names.home} vs. {m.names.away}</div>
          <div className="f">Site<span>{meta.site || ' '}</span></div><div className="f">Date<span>{fmtDate(meta.date)}</span></div>
          <div className="f">Start<span>{meta.start || ' '}</span></div><div className="f">End<span>{meta.end || ' '}</span></div>
          <div className="f">Official scorekeeper<span>{meta.scorer || ' '}</span></div>
        </div>
        <div className="spread"><Box m={m} i={i} d={d} t={L} mirror={false} live={live} onPlayer={onPlayer} /><Box m={m} i={i} d={d} t={R} mirror live={live} onPlayer={onPlayer} /></div>
        <div className="com">COMMENTS <span>{com}</span></div>
        <KeyLine withScores={!!com} />
      </div>
    </div>
  );
}
