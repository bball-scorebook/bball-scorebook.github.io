import { useState } from 'react';
import { ROMAN_POS, blockIndex, contactText, killIndex, missKind, type Team, type TrackMatch, type TrackPoint } from '../../volleyball/track.ts';

type Tracked = Pick<TrackMatch, 'gradePerfect' | 'sets'>;
import { hitPct, pctOf, rating, trackStats, type Line } from '../../volleyball/trackStats.ts';

// Post-game charts for coaches (Ben, 2026-12-07): box score, team phases and rotations, serve misses,
// untouched landings and attacks, drawn on the same court as the tracker.
const NX = 710, ROWS = [240, 420, 600];
const OOB = [...ROWS.map(y => ({ x: 40, y })), ...ROWS.map(y => ({ x: 1380, y })),
  ...[440, 710, 980].map(x => ({ x, y: 55 })), ...[440, 710, 980].map(x => ({ x, y: 785 }))];
const at = (p: string) => { const [k, v] = p.split(':'), i = +v; return k === 'oob' ? OOB[i] : k === 'net' ? { x: NX, y: ROWS[i] } : { x: NX, y: i ? 722 : 118 }; };
const ALL = [...OOB.map((_, i) => `oob:${i}`), 'net:0', 'net:1', 'net:2', 'post:0', 'post:1'];
const xy = (side: Team, fromNet: number, fromTop: number) => ({ x: NX + (side === 'us' ? 1 : -1) * fromNet * 60, y: 150 + fromTop * 60 });

type Tab = 'box' | 'team' | 'miss' | 'land' | 'atk';
const TABS: [Tab, string][] = [['box', 'Box score'], ['team', 'Sideout & rotations'], ['miss', 'Serve misses'], ['land', 'Untouched landings'], ['atk', 'Attacks']];

function Court({ children }: { children: React.ReactNode }) {
  return (
    <svg viewBox="0 30 1420 800" preserveAspectRatio="xMidYMid meet" className="trk-chart" role="img" aria-label="Court chart">
      <defs>
        <pattern id="trk-hatch2" width="12" height="12" patternUnits="userSpaceOnUse" patternTransform="rotate(-35)">
          <rect width="12" height="12" fill="#e8edf3" /><line x1="0" y1="0" x2="0" y2="12" stroke="#4b5563" strokeWidth="4" />
        </pattern>
      </defs>
      <rect y="0" width="1420" height="860" fill="var(--zone)" />
      <rect x="170" y="150" width="1080" height="540" fill="var(--court)" stroke="#fff" strokeWidth="5" />
      <line x1="530" y1="150" x2="530" y2="690" stroke="#fff" strokeWidth="4" /><line x1="890" y1="150" x2="890" y2="690" stroke="#fff" strokeWidth="4" />
      <text x="440" y="420" fontSize="46" fill="#7a4a1c" opacity=".35">OPPONENT</text><text x="980" y="420" fontSize="46" fill="#7a4a1c" opacity=".35">US</text>
      <rect x="699" y="118" width="22" height="604" fill="url(#trk-hatch2)" stroke="#fff" strokeWidth="2" />
      {children}
    </svg>
  );
}
const X = ({ x, y, c }: { x: number; y: number; c: string }) => (
  <g><path d={`M${x - 13} ${y - 13}L${x + 13} ${y + 13}M${x + 13} ${y - 13}L${x - 13} ${y + 13}`} stroke="#fff" strokeWidth={10} strokeLinecap="round" opacity=".7" />
    <path d={`M${x - 13} ${y - 13}L${x + 13} ${y + 13}M${x + 13} ${y - 13}L${x - 13} ${y + 13}`} stroke={c} strokeWidth={6} strokeLinecap="round" /></g>
);
const Bubble = ({ x, y, n }: { x: number; y: number; n: number }) => (
  <g><circle cx={x} cy={y} r={Math.min(46, 16 + 10 * Math.sqrt(n))} fill="#d61f26" fillOpacity=".85" stroke="#fff" strokeWidth={3} /><text x={x} y={y} fontSize={22} fill="#fff">{n}</text></g>
);
function Rows({ pairs, total }: { pairs: [string, number][]; total: number }) {
  return <>{pairs.map(([l, c]) => (
    <div className="trk-row" key={l}><span>{l}</span><span>{c}</span><i><b style={{ width: `${total ? Math.round((c / total) * 100) : 0}%` }} /></i></div>
  ))}</>;
}
const group = <T,>(arr: T[], f: (e: T) => string) => { const m: Record<string, number> = {}; arr.forEach(e => { const k = f(e); m[k] = (m[k] ?? 0) + 1; }); return Object.entries(m).sort((a, b) => b[1] - a[1]); };

/** Charts for one or more tracked matches. `sample` marks made-up data. */
export function TrackCharts({ matches, sample }: { matches: Tracked[]; sample?: boolean }) {
  const [tab, setTab] = useState<Tab>('box');
  const [filt, setFilt] = useState('all');
  const pts: TrackPoint[] = matches.flatMap(m => m.sets.flatMap(s => s.events.filter((e): e is TrackPoint => e.t === 'pt')));
  const S = trackStats(matches);
  let chips: [string, string][] = [], figure: React.ReactNode = null, side: React.ReactNode = null;
  const f = (opts: [string, string][], dflt: string) => { chips = opts; return opts.some(o => o[0] === filt) ? filt : dflt; };

  if (tab === 'miss') {
    const M = pts.filter(p => p.end === 'serr');
    const nums = [...new Set(M.filter(p => p.srv === 'us').map(p => p.on[0]))].sort((a, b) => +a - +b);
    const fl = f([['all', 'All our servers'], ...nums.map(n => [n, `#${n}`] as [string, string]), ['opp', 'Opponent']], 'all');
    const F = M.filter(p => (fl === 'opp' ? p.srv === 'them' : p.srv === 'us' && (fl === 'all' || p.on[0] === fl)));
    const cnt: Record<string, number> = {}; F.forEach(p => { cnt[p.at ?? 'other'] = (cnt[p.at ?? 'other'] ?? 0) + 1; });
    const srvT: Team = fl === 'opp' ? 'them' : 'us', [sx, sy] = srvT === 'them' ? [115, 600] : [1305, 240];
    figure = (
      <Court>
        {ALL.map(k => { const p = at(k); return cnt[k] ? <Bubble key={k} x={p.x} y={p.y} n={cnt[k]} /> : <circle key={k} cx={p.x} cy={p.y} r={7} fill="#fff" opacity=".3" />; })}
        <circle cx={sx} cy={sy} r={26} fill={srvT === 'them' ? '#8a4f1d' : 'var(--us)'} stroke="#fff" strokeWidth={3} /><text x={sx} y={sy} fontSize={15} fill="#fff">SRV</text>
        {cnt.other ? <text x={sx} y={sy + 58} fontSize={18} fill="#fff">+{cnt.other} other</text> : null}
      </Court>
    );
    side = F.length ? <>
      <h3>{F.length} missed serve{F.length > 1 ? 's' : ''}</h3>
      <Rows pairs={group(F, p => missKind(p.at ?? 'other', p.srv))} total={F.length} />
      {fl === 'all' && <><h3>By server</h3><Rows pairs={group(F, p => `#${p.on[0]}`)} total={F.length} /></>}
    </> : <p className="mute">No missed serves for this choice yet.</p>;
  } else if (tab === 'land') {
    const L = pts.filter(p => p.land);
    const fl = f([['all', 'Both courts'], ['us', 'Our court (we let it drop)'], ['them', 'Their court (our winners)']], 'all');
    const F = fl === 'all' ? L : L.filter(p => p.land!.side === fl);
    const by = (p: TrackPoint) => { const r = p.rally, c = r[r.length - 1]; return p.end === 'ace' ? (p.srv === 'us' ? `our ace (#${p.on[0]})` : `opponent ace${p.re ? (p.re === 'team' ? ' (team)' : ` on #${p.re}`) : ''}`) : c ? `after ${contactText(c)}` : 'unknown'; };
    figure = <Court>{F.map((p, i) => { const q = xy(p.land!.side, p.land!.fromNet, p.land!.fromTop); return <X key={i} x={q.x} y={q.y} c={p.land!.side === 'us' ? '#d61f26' : '#0b3d91'} />; })}</Court>;
    side = F.length ? <>{(['us', 'them'] as Team[]).map(t => {
      const A = F.filter(p => p.land!.side === t);
      return A.length ? <div key={t}>
        <h3>{t === 'us' ? 'Our court' : 'Their court'}: {A.length}</h3>
        <Rows pairs={group(A, by)} total={A.length} />
        <Rows pairs={group(A, p => (p.land!.fromNet <= 3 ? 'Front zone (within 3 m of the net)' : 'Back zone'))} total={A.length} />
      </div> : null;
    })}<p className="mute">Red ✕: landed on our court. Navy ✕: landed on theirs.</p></> : <p className="mute">No untouched landings for this choice yet.</p>;
  } else if (tab === 'atk') {
    const fl = f([['us', 'Our team'], ['them', 'Opponent']], 'us') as Team;
    const marks: React.ReactNode[] = [], errAt: Record<string, number> = {};
    let touchK = 0;
    pts.forEach((p, i) => {
      const ki = killIndex(p), bi = blockIndex(p);
      if (ki >= 0 && p.rally[ki].team === fl) {
        if (p.land) { const q = xy(p.land.side, p.land.fromNet, p.land.fromTop); marks.push(<X key={`k${i}`} x={q.x} y={q.y} c={p.rally[ki].how === 'tip' ? '#7b3fb5' : '#0b3d91'} />); } else touchK++;
      }
      if (bi >= 0 && p.rally[bi].team === fl && p.land) { const q = xy(p.land.side, p.land.fromNet, p.land.fromTop); marks.push(<X key={`b${i}`} x={q.x} y={q.y} c="#0f7a7a" />); }
      const last = p.rally[p.rally.length - 1];
      if (p.end === 'dead' && p.at && last?.hit === 'attack' && last.team === fl && p.win !== fl) errAt[p.at] = (errAt[p.at] ?? 0) + 1;
    });
    figure = <Court>{marks}{Object.entries(errAt).map(([k, n]) => { const p = at(k); return <Bubble key={k} x={p.x} y={p.y} n={n} />; })}</Court>;
    const tl = S.line[fl];
    const kills = pts.map(p => killIndex(p) >= 0 ? p.rally[killIndex(p)] : null).filter(c => c && c.team === fl);
    side = <>
      <h3>Attacks: {tl.ta} · Kills: {tl.k} · Errors: {tl.e} · Pct {hitPct(tl)}</h3>
      <Rows pairs={[['Spike kills', kills.filter(c => c!.how !== 'tip').length], ['Tip kills', kills.filter(c => c!.how === 'tip').length]]} total={tl.k} />
      {touchK ? <p className="mute">{touchK} kill{touchK > 1 ? 's' : ''} came off a touch, so no landing spot.</p> : null}
      <p className="mute">Navy ✕ spike kill, purple ✕ tip kill, teal ✕ block point, red bubble: where attack errors went.</p>
    </>;
  } else if (tab === 'team') {
    const U = S.team.us, T = S.team.them;
    figure = (
      <div className="trk-tablewrap"><table className="trk-table">
        <thead><tr><th>Rotation</th><th>Serving W–L</th><th>Receiving W–L</th><th>Sideout %</th><th>Point-scoring %</th></tr></thead>
        <tbody>{U.rot.map((r, i) => (
          <tr key={i}><td>{ROMAN_POS[i]}</td><td>{r.srvW}–{r.srvL}</td><td>{r.rcvW}–{r.rcvL}</td><td>{pctOf(r.rcvW, r.rcvW + r.rcvL)}</td><td>{pctOf(r.srvW, r.srvW + r.srvL)}</td></tr>
        ))}</tbody>
      </table></div>
    );
    const row = (l: string, a: string, b: string) => <tr key={l}><td>{l}</td><td>{a}</td><td>{b}</td></tr>;
    side = <>
      <table className="trk-table small"><thead><tr><th /><th>Us</th><th>Opp</th></tr></thead><tbody>
        {row('Sideout %', pctOf(U.soW, U.soN), pctOf(T.soW, T.soN))}
        {row('Point-scoring %', pctOf(U.psW, U.psN), pctOf(T.psW, T.psN))}
        {row('First-ball kill %', pctOf(U.fbK, U.fbN), pctOf(T.fbK, T.fbN))}
        {row('Transition kills', String(U.trK), String(T.trK))}
        {row('Free balls sent', String(U.free), String(T.free))}
        {row('Referee calls against', String(U.ref), String(T.ref))}
        {row('Good-pass %', pctOf(S.line.us.good, S.line.us.r), pctOf(S.line.them.good, S.line.them.r))}
      </tbody></table>
      <p className="mute">Sideout %: rallies won when the opponent served. Point-scoring %: rallies won on our serve. First ball: the first attack after serve receive; transition: later attacks. Good pass: a serve receive that led to a set and an attack. Rotation: which serving-order spot (I–VI on the lineup card) stood in position I.</p>
    </>;
  } else {
    const keys = Object.keys(S.players).sort((a, b) => +a - +b);
    const tr = (l: string, s: Line, tot?: boolean) => (
      <tr key={l} className={tot ? 'tot' : undefined}>
        <td>{l}</td><td>{s.ta}</td><td>{s.k}</td><td>{s.e}</td><td>{hitPct(s)}</td><td>{s.a}</td><td>{s.sa}</td><td>{s.se}</td>
        <td>{s.r}</td><td>{s.re}</td><td>{pctOf(s.good, s.r)}</td><td>{rating(s)}</td><td>{s.d}</td><td>{s.bs}</td><td>{s.ba}</td><td>{s.bhe}</td>
      </tr>
    );
    figure = (
      <div className="trk-tablewrap"><table className="trk-table boxsc">
        <thead>
          <tr className="grp"><th /><th colSpan={4}>Attack</th><th>Set</th><th colSpan={2}>Serve</th><th colSpan={4}>Serve receive</th><th>Def</th><th colSpan={2}>Block</th><th /></tr>
          <tr><th>Player</th><th>Att</th><th>K</th><th>E</th><th>Pct</th><th>A</th><th>SA</th><th>SE</th><th>R</th><th>RE</th><th>Good</th><th>Rtg</th><th>D</th><th>BS</th><th>BA</th><th>BHE</th></tr>
        </thead>
        <tbody>
          {keys.length ? keys.map(k => tr(`#${k}`, S.players[k])) : <tr><td colSpan={16} className="mute">Nothing recorded yet.</td></tr>}
          {tr('Team', S.line.us, true)}{tr('Opponent', S.line.them, true)}
        </tbody>
      </table></div>
    );
    side = <>
      <h3>What the columns mean</h3>
      <p className="mute">Att attacks (spike or tip) · K kills · E attack errors (out, into the net, or blocked for a point) · Pct (K − E) ÷ Att · A assists: the pass, set or dig just before a teammate's kill · SA aces · SE serve errors · R serve receptions · RE reception errors (the receiver on an ace; Team when it fell between two) · Good: receptions that led to a set and an attack · Rtg pass rating 0–3, only from matches with PERFECT grading on{S.graded ? ` (${S.graded} of ${S.matches})` : ' (none yet)'} · D digs · BS solo blocks · BA block assists · BHE ball-handling errors.</p>
      <p className="mute">The opponent row has no player numbers; its reception errors are our aces.</p>
    </>;
  }
  return (
    <div className="trk-charts">
      <div className="trk-fig">{sample && <p className="trk-sample">Sample data: made-up numbers.</p>}{figure}</div>
      <aside className="trk-side">
        <div className="trk-tabs">{TABS.map(([k, l]) => <button type="button" key={k} className={tab === k ? 'on' : ''} onClick={() => { setTab(k); setFilt('all'); }}>{l}</button>)}</div>
        {chips.length > 0 && <div className="trk-chips">{chips.map(([k, l]) => <button type="button" key={k} className={(chips.some(c => c[0] === filt) ? filt : chips[0][0]) === k ? 'on' : ''} onClick={() => setFilt(k)}>{l}</button>)}</div>}
        {side}
      </aside>
    </div>
  );
}
