import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  ROMAN_POS, blockNeighbours, contactText, isFront, otherTeam, pointText, replaySet,
  type Contact, type Landing, type Place, type RefCall, type Team, type TrackMatch, type TrackPoint, type TrackState,
} from '../../volleyball/track.ts';

// Court geometry (SVG units, 60 per meter): the court runs x 170-1250, y 150-690; the net is at x 710.
// Our team plays on the right (Ben's sketch, 2026-12-07).
const NX = 710, ROWS = [240, 420, 600];
const POS: [number, number][] = [[1100, 240], [800, 240], [800, 420], [800, 600], [1100, 600], [1100, 420]]; // positions I-VI
const SERVE: [number, number] = [1305, 240], OPPSERVE: [number, number] = [115, 600];
const NETS = ROWS.map(y => ({ x: NX, y }));
const POSTS = [{ x: NX, y: 118 }, { x: NX, y: 722 }];
const OOB = [...ROWS.map(y => ({ x: 40, y })), ...ROWS.map(y => ({ x: 1380, y })),
  ...[440, 710, 980].map(x => ({ x, y: 55 })), ...[440, 710, 980].map(x => ({ x, y: 785 }))];
// Opponent side (Ben, 2026-12-08): RECEIVED = they controlled it (then say how it came back over: SPIKE / TIP / FREE, or
// BHE), TOUCH = uncontrolled. If the rally ends on their side after RECEIVED (OUT, NET, COURT), it is their error.
const OPP = [{ x: 300, y: 268, h: 'received', r: 52 }, { x: 520, y: 268, h: 'touch', r: 40 }] as const;
const RET = [{ x: 235, y: 610, h: 'spike' }, { x: 345, y: 610, h: 'tip' }, { x: 455, y: 610, h: 'free' }, { x: 565, y: 610, h: 'bhe' }] as const;
const LANDBTN: Record<Team, { x: number; y: number; x0: number; x1: number }> = {
  them: { x: 440, y: 420, x0: 170, x1: 699 }, us: { x: 950, y: 420, x0: 721, x1: 1250 },
};

type Kind = 'good' | 'bad' | 'atk' | 'blk' | 'touch' | 'perf' | 'perfOn' | 'bhe';
interface Opt { l: string; k?: Kind; f: () => void; sug?: boolean }
interface Menu { key: string; x: number; y: number; sub?: string }
type Mode =
  | { k: 'sub'; idx?: number }
  | { k: 'place'; side: Team; ace?: boolean }
  | { k: 'who'; land: Landing; near: number }
  | { k: 'block'; pos: number; with: number[] };

const placeAt = (p: Place) => { const [k, v] = p.split(':'), i = +v; return k === 'oob' ? OOB[i] : k === 'net' ? NETS[i] : POSTS[i]; };

function Txt({ x = 0, y = 0, size, fill = '#fff', children, start }: { x?: number; y?: number; size: number; fill?: string; children: string; start?: boolean }) {
  const lines = children.split('\n'), lh = size * 1.02;
  return <>{lines.map((s, j) => <text key={j} x={x} y={y + (j - (lines.length - 1) / 2) * lh} fontSize={size} fill={fill} style={start ? { textAnchor: 'start' } : undefined}>{s}</text>)}</>;
}

/**
 * The tracker's court: tap the server, players, the opponent's hit buttons, the net, posts, out-of-bounds spots and
 * COURT (ball landed in). Each finished rally is saved as one point (see track.ts).
 */
export function TrackCourt({ m, onChange, ext, toolbar }: {
  m: TrackMatch; onChange: (m: TrackMatch) => void;
  /** Linked to the scorebook: our six, the server and rotation come from it (SUB is grayed out). */
  ext?: Pick<TrackState, 'on' | 'serving' | 'rot'> | null;
  toolbar: (buttons: ReactNode, status: string) => ReactNode;
}) {
  const set = m.sets[m.sets.length - 1], base = replaySet(set), flip = !!set.flip, linked = !!ext;
  const [snap, setSnap] = useState<Pick<TrackState, 'on' | 'serving' | 'rot'> | null>(null);
  const [live, setLiveRaw] = useState<Contact[] | null>(null);
  const [menu, setMenu] = useState<Menu | null>(null);
  const [mode, setMode] = useState<Mode | null>(null);
  const [perfect, setPerfect] = useState(false);
  const [flash, setFlash] = useState<string | null>(null);
  const [ghost, setGhost] = useState<Landing | null>(null);
  const [ret, setRet] = useState(false); // the return tray after RECEIVED
  const svg = useRef<SVGSVGElement>(null);
  // While a rally is being recorded, keep the six and the server it started with, even if the scorebook moves on.
  const now = ext ?? base;
  const st = { ...(live && snap ? snap : now), score: base.score };
  const setLive = (r: Contact[] | null) => {
    if (r && !live) setSnap({ on: [...now.on], serving: now.serving, rot: now.rot });
    if (!r) setSnap(null);
    setLiveRaw(r);
  };
  useEffect(() => { if (!flash) return; const t = setTimeout(() => setFlash(null), 350); return () => clearTimeout(t); }, [flash]);
  const nEvents = set.events.length;
  useEffect(() => { setLiveRaw(l => (l && l.length === 1 && l[0].hit === 'serve' ? null : l)); }, [nEvents]);
  useEffect(() => { if (!ghost) return; const t = setTimeout(() => setGhost(null), 1400); return () => clearTimeout(t); }, [ghost]);
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { setMenu(null); setMode(null); } };
    addEventListener('keydown', esc); return () => removeEventListener('keydown', esc);
  }, []);

  const update = (fn: (s: typeof set) => void) => { const c: TrackMatch = structuredClone(m); fn(c.sets[c.sets.length - 1]); onChange(c); };
  const reset = () => { setLive(null); setMenu(null); setMode(null); setPerfect(false); setRet(false); };
  // Serve (Ben, 2026-12-08): tap the server to start the rally (no menu); the receiving side then pulses. Where the
  // serve goes says the rest: OUT / NET / POST = serve error, COURT on the receiving side = ace, a receiver = in play.
  const serveC = (): Contact => (st.serving === 'us' ? { team: 'us', num: st.on[0], hit: 'serve' } : { team: 'them', hit: 'serve' });
  const commit = (p: Pick<TrackPoint, 'end' | 'win'> & Partial<TrackPoint>, rally?: Contact[]) => {
    const sc = { ...st.score }; sc[p.win]++;
    const pt: TrackPoint = { t: 'pt', srv: st.serving, on: [...st.on], rot: st.rot, rally: rally ?? live ?? [serveC()], sc, ...p };
    update(s => { s.events.push(pt); });
    reset();
  };
  const add = (c: Contact) => { setLive([...(live ?? [serveC()]), perfect ? { ...c, perfect: true } : c]); setMenu(null); setPerfect(false); };
  const dead = (at: Place, x: number, y: number) => {
    if (!live || onlyServe) return commit({ end: 'serr', at, win: otherTeam(st.serving) }, []); // the serve went out or into the net
    const last = live[live.length - 1];
    if (!last) return setMenu({ key: `hand:${at}`, x, y });
    commit({ end: 'dead', at, win: otherTeam(last.team) });
  };
  const undo = () => {
    if (menu || mode) { setMenu(null); setMode(null); return; }
    if (live) { setLive(live.length > 1 ? live.slice(0, -1) : null); return; }
    if (set.events.length) update(s => { s.events.pop(); });
  };

  const free = !menu && !mode, inPlay = !!live, serveUs = !live && st.serving === 'us', serveThem = !live && st.serving === 'them';
  const onlyServe = !!live && live.length === 1 && live[0].hit === 'serve';
  const firstAfterTheirServe = onlyServe && live![0].team === 'them';
  const receiving = onlyServe ? otherTeam(live![0].team) : null; // the side that pulses right after the serve

  // ---------- option menus (built at render so toggles like PERFECT redraw)
  function opts(mn: Menu): Opt[] {
    const [key, arg] = mn.key.split(':'), i = +arg, go = (sub: string) => () => setMenu({ ...mn, sub });
    if (key === 'pl') {
      const n = st.on[i];
      // Suggested action (Ben, 2026-12-08): our 1st contact in a possession is usually a bump, the 2nd a set, the 3rd an
      // attack (a block doesn't count as a hit). Shown bigger, always in the middle of the fan.
      let hits = 0;
      for (let j = (live?.length ?? 0) - 1; j >= 0 && live![j].team === 'us'; j--) if (live![j].hit !== 'block' && live![j].hit !== 'serve') hits++;
      const sug = hits === 0 ? 'BUMP' : hits === 1 ? 'SET' : hits === 2 && !firstAfterTheirServe ? 'ATTACK' : '';
      if (mn.sub === 'atk') return [{ l: 'SPIKE', k: 'atk', f: () => add({ team: 'us', num: n, hit: 'attack', how: 'spike' }) }, { l: 'TIP', k: 'atk', f: () => add({ team: 'us', num: n, hit: 'attack', how: 'tip' }) }];
      if (mn.sub === 'bhe') return (['held', 'double'] as const).map(b => ({ l: b === 'held' ? 'HELD\nlift/carry\n/throw' : 'DOUBLE\ncontact', k: 'bhe' as Kind, f: () => commit({ end: 'bhe', by: 'us', num: n, bhe: b, win: 'them' }) }));
      return ([
        ...(m.gradePerfect && firstAfterTheirServe ? [{ l: 'PERFECT\npass', k: (perfect ? 'perfOn' : 'perf') as Kind, f: () => setPerfect(v => !v) }] : []),
        { l: 'BUMP', f: () => add({ team: 'us', num: n, hit: 'bump' }) },
        { l: 'SET', f: () => add({ team: 'us', num: n, hit: 'set' }) },
        ...(firstAfterTheirServe ? [] : [{ l: 'ATTACK', k: 'atk' as Kind, f: go('atk') }]),
        ...(isFront(i) && !firstAfterTheirServe ? [{ l: 'BLOCK', k: 'blk' as Kind, f: () => { setMenu(null); setMode({ k: 'block', pos: i, with: [] }); } }] : []),
        { l: 'TOUCH', k: 'touch', f: () => add({ team: 'us', num: n, hit: 'touch' }) },
        { l: 'BHE', k: 'bhe', f: go('bhe') },
      ] as Opt[]).map(o => (o.l === sug ? { ...o, sug: true } : o));
    }
    if (key === 'obhe') {
      // The whistle was on their RECEIVED contact itself, so that contact isn't kept (on serve receive it's our ace).
      const r = live && live[live.length - 1]?.team === 'them' && live[live.length - 1].hit === 'bump' ? live.slice(0, -1) : live ?? [serveC()];
      return (['held', 'double'] as const).map(b => ({ l: b === 'held' ? 'HELD\nlift/carry\n/throw' : 'DOUBLE\ncontact', k: 'bhe' as Kind, f: () => commit({ end: 'bhe', by: 'them', bhe: b, win: 'us' }, r) }));
    }
    if (key === 'net') {
      const at = `net:${i}`;
      if (mn.sub === 'hit') return [{ l: 'Ends\nplay', k: 'bad', f: () => dead(at, mn.x, mn.y) }, { l: 'Still in\nplay', k: 'good', f: () => setMenu(null) }];
      if (mn.sub) return [
        { l: 'OUR\nTEAM', k: 'bad', f: () => commit({ end: 'net', by: 'us', under: mn.sub === 'under', win: 'them' }) },
        { l: 'OPPO-\nNENT', k: 'good', f: () => commit({ end: 'net', by: 'them', under: mn.sub === 'under', win: 'us' }) },
      ];
      return [{ l: 'Hit into\nnet', f: go('hit') }, { l: 'Player\nin net', f: go('in') }, { l: 'Player\nunder net', f: go('under') }];
    }
    if (key === 'ref') {
      // REF (Ben, 2026-12-08): who committed the fault, then what it was; the point goes to the other team.
      if (!mn.sub) return [{ l: 'OUR\nTEAM', k: 'bad', f: go('us') }, { l: 'OPPO-\nNENT', k: 'good', f: go('them') }];
      const by = mn.sub as Team, call = (ref: RefCall) => () => commit({ end: 'ref', ref, by, win: otherTeam(by) }, live ?? []);
      return [{ l: 'OVER-\nLAP', f: call('overlap') }, { l: 'FOUR\nHITS', f: call('four') }, { l: 'BACK\nROW', f: call('backrow') }, { l: 'OTHER', f: call('other') }];
    }
    if (key === 'hand') {
      const at = mn.key.slice(5);
      return [{ l: 'Our\npoint', k: 'good', f: () => commit({ end: 'dead', at, win: 'us' }) }, { l: 'Their\npoint', k: 'bad', f: () => commit({ end: 'dead', at, win: 'them' }) }];
    }
    return [];
  }
  function spots(mn: Menu, n: number): [number, number][] {
    if (mn.key === 'ref') { // a row beside the REF button in the corner
      return Array.from({ length: n }, (_, j) => { const x = 205 + j * 118, y = 150; return flip ? [1420 - x, 840 - y] : [x, y]; });
    }
    let base = Math.atan2(420 - mn.y, 710 - mn.x);
    if (Math.hypot(710 - mn.x, 420 - mn.y) < 1) base = Math.PI;
    const step = n <= 2 ? 0.95 : 0.68, R = n <= 3 ? 116 : 160;
    return Array.from({ length: n }, (_, j) => {
      const a = base + (j - (n - 1) / 2) * step;
      return [Math.max(56, Math.min(1364, mn.x + Math.cos(a) * R)), Math.max(flip ? -64 : 56, Math.min(flip ? 784 : 904, mn.y + Math.sin(a) * R))];
    });
  }

  // ---------- taps
  const tap = (key: string, e?: React.MouseEvent) => {
    if (menu) { setMenu(null); return; }
    const [k, arg] = key.split(':'), i = +arg;
    if (k === 'ret') {
      setRet(false);
      if (arg === 'spike' || arg === 'tip') add({ team: 'them', hit: 'attack', how: arg });
      else if (arg === 'bhe') { const b = RET[3]; setMenu({ key: 'obhe', x: b.x, y: b.y }); }
      return; // FREE: their RECEIVED contact went over as it was
    }
    if (ret) setRet(false);
    if (mode?.k === 'sub') {
      if (k === 'bn') setMode({ k: 'sub', idx: i });
      else if (k === 'pl' && mode.idx != null) { const inN = bench[mode.idx]; update(s => { s.events.push({ t: 'sub', pos: i, inN }); }); setMode(null); }
      else if (k === 'sub') setMode(null);
      return;
    }
    if (mode?.k === 'place') {
      if (k === 'land' && e && svg.current) {
        const pt = svg.current.createSVGPoint(); pt.x = e.clientX; pt.y = e.clientY;
        const q = pt.matrixTransform(svg.current.getScreenCTM()!.inverse()), L = LANDBTN[mode.side];
        const p = flip ? { x: 1420 - q.x, y: 840 - q.y } : q;
        // One tap places the X and records it (Ben, 2026-12-08: no confirm tap); Undo fixes a wrong one.
        const x = Math.max(L.x0, Math.min(L.x1, p.x)), y = Math.max(150, Math.min(690, p.y));
        const land: Landing = { side: mode.side, fromNet: +(Math.abs(x - NX) / 60).toFixed(1), fromTop: +((y - 150) / 60).toFixed(1) };
        setGhost(land);
        if (mode.ace && mode.side === 'us') {
          const d = POS.map(([px, py]) => Math.hypot(px - x, py - y));
          setMode({ k: 'who', land, near: d.indexOf(Math.min(...d)) });
        } else if (mode.ace) commit({ end: 'ace', land, win: 'us' }, [serveC()]);
        else commit({ end: 'land', land, win: otherTeam(mode.side) });
      } else if (k === 'cancel') setMode(null);
      return;
    }
    if (mode?.k === 'who') {
      if (k === 'pl') commit({ end: 'ace', win: 'them', land: mode.land, re: st.on[i] }, [{ team: 'them', hit: 'serve' }]);
      else if (k === 'team') commit({ end: 'ace', win: 'them', land: mode.land, re: 'team' }, [{ team: 'them', hit: 'serve' }]);
      else if (k === 'cancel') setMode(null);
      return;
    }
    if (mode?.k === 'block') {
      const finish = (w: number[]) => add({ team: 'us', num: st.on[mode.pos], hit: 'block', ...(w.length ? { with: w.map(q => st.on[q]) } : {}) });
      if (k === 'pl') {
        const w = [...mode.with, i], g = [mode.pos, ...w];
        const more = [1, 2, 3].filter(q => !g.includes(q) && g.some(x => blockNeighbours(x).includes(q)));
        if (more.length) setMode({ ...mode, with: w }); else { setMode(null); finish(w); }
      } else if (k === 'alone') { setMode(null); finish(mode.with); }
      else if (k === 'cancel') setMode(null);
      return;
    }
    if (k === 'sub') { if (!live && !linked) setMode({ k: 'sub' }); return; }
    if (k === 'ref') return setMenu({ key: 'ref', x: flip ? 1420 - 85 : 85, y: flip ? 840 - 62 : 62 });
    if (k === 'sfault' && (!live || onlyServe)) return commit({ end: 'serr', at: 'other', win: otherTeam(st.serving) }, []);
    if (!inPlay) {
      if ((k === 'srv' && serveUs) || (k === 'osrv' && serveThem)) { setLive([serveC()]); setFlash(k); }
      return;
    }
    if (onlyServe) {
      // Right after the serve: the receivers, COURT on their side (ace), or OUT / NET / POST (serve error).
      if (k === 'land' && arg === receiving) return setMode({ k: 'place', side: arg as Team, ace: true });
      if (k === 'net') return commit({ end: 'serr', at: key, win: otherTeam(st.serving) }, []);
      if ((k === 'pl' && receiving !== 'us') || (k === 'opp' && receiving !== 'them') || k === 'land') return;
    }
    if (k === 'pl') return setMenu({ key, x: POS[i][0], y: POS[i][1] });
    if (k === 'opp') {
      if (arg === 'received') { add({ team: 'them', hit: 'bump' }); setRet(true); setFlash(key); return; }
      add({ team: 'them', hit: 'touch' }); setFlash(key); return;
    }
    if (k === 'land') return setMode({ k: 'place', side: arg as Team });
    if (k === 'net') return setMenu({ key, x: NETS[i].x, y: NETS[i].y });
    if (k === 'post' || k === 'oob') { const p = placeAt(key); dead(key, p.x, p.y); }
  };

  // ---------- drawing
  // Flip sides turns the court view 180° (our team on the left); the data never changes. Labels stay upright.
  const bench = m.roster.filter(n => !st.on.includes(n));
  const serving = onlyServe;
  const hotDead = free && inPlay;
  const pulse = '';
  const at = (x: number, y: number) => `translate(${x} ${y})${flip ? ' rotate(180)' : ''}`;
  const sx = (x: number) => (flip ? 1420 - x : x); // screen-space items that sit under our half
  const Btn = ({ x, y, r, label, k, hot, cls, size = 15, ink = '#fff' }: { x: number; y: number; r: number; label: string; k: string; hot: boolean; cls: string; size?: number; ink?: string }) => (
    <g transform={at(x, y)}>
      <g data-k={k} className={`b ${cls} ${hot ? 'hot' : 'off'} ${flash === k ? 'flash' : ''}`} onClick={hot ? ev => { ev.stopPropagation(); tap(k, ev); } : undefined}>
        <circle r={r} /><Txt size={size} fill={ink}>{label}</Txt>
      </g>
    </g>
  );
  const Rect = ({ x, y, w, h, label, k, fill = '#22476f', ink = '#fff', size = 21, court }: { x: number; y: number; w: number; h: number; label: string; k: string; fill?: string; ink?: string; size?: number; court?: boolean }) => (
    <g transform={court ? at(x, y) : `translate(${x} ${y})`} data-k={k} className="hot" onClick={ev => { ev.stopPropagation(); tap(k); }}>
      <rect x={-w / 2} y={-h / 2} width={w} height={h} rx={12} fill={fill} stroke="#fff" strokeWidth={2.5} /><Txt size={size} fill={ink}>{label}</Txt>
    </g>
  );
  const turn = flip ? 'rotate(180 710 420)' : undefined;

  const status = mode?.k === 'place' ? 'Tap where the ball landed'
    : mode?.k === 'who' ? 'Opponent ace: tap who should have taken it (nearest is ringed), or TEAM if it was between two'
    : mode?.k === 'block' ? (mode.with.length ? 'Triple block? Tap the third blocker, or DONE' : 'Blocked with? Tap the teammate, or ALONE')
    : mode?.k === 'sub' ? (mode.idx == null ? 'Substitution: tap the bench player coming IN' : `#${bench[mode.idx]} coming in: tap the player going OUT`)
    : menu ? 'Choose an option, or tap anywhere else to cancel'
    : ret ? 'How did it come back over? SPIKE, TIP or FREE (or our player). Ended on their side? OUT, NET or COURT'
    : serveUs ? `#${st.on[0]} to serve: tap the server when the ball is served`
    : serveThem ? 'Opponent to serve: tap OPP SERVE when the ball is served'
    : onlyServe && receiving === 'them' ? 'Served: their RECEIVED or TOUCH, COURT (ace), OUT or NET'
    : onlyServe ? 'Served: our receiver, COURT (ace), OUT or NET'
    : 'Ball in play: tap a player, an opponent hit, COURT, the net, a post, or OUT';

  const subPick = mode?.k === 'sub' && mode.idx != null;
  const blockCands = mode?.k === 'block'
    ? [1, 2, 3].filter(q => ![mode.pos, ...mode.with].includes(q) && [mode.pos, ...mode.with].some(x => blockNeighbours(x).includes(q))) : [];
  const undoBtn = <button type="button" onClick={undo} disabled={!menu && !mode && !live && !set.events.length}>Undo</button>;
  const flipBtn = <button type="button" onClick={() => update(s => { s.flip = !s.flip; })} title="Show our team on the other side of the net">⇄ Flip sides</button>;
  const oppLabel = (m.opp || 'Opponent').toUpperCase();
  const strip = live?.length ? `Rally: ${live.length > 6 ? '… › ' : ''}${live.slice(-6).map(contactText).join(' › ')}` : `Rally: ${st.serving === 'us' ? `#${st.on[0]}` : 'opponent'} to serve`;
  const lastPt = [...set.events].reverse().find((e): e is TrackPoint => e.t === 'pt');
  const stripX = flip ? 1380 : 40, stripStyle = flip ? { textAnchor: 'end' as const } : { textAnchor: 'start' as const };

  return (
    <div className="trk">
      {toolbar(<>{flipBtn}{undoBtn}</>, status)}
      <div className="trk-court">
        <svg ref={svg} viewBox="0 0 1420 960" preserveAspectRatio="xMidYMid meet" role="application" aria-label="Volleyball court" onClick={() => { if (menu) setMenu(null); }}>
          <defs>
            <pattern id="trk-hatch" width="12" height="12" patternUnits="userSpaceOnUse" patternTransform="rotate(-35)">
              <rect width="12" height="12" fill="#e8edf3" /><line x1="0" y1="0" x2="0" y2="12" stroke="#4b5563" strokeWidth="4" />
            </pattern>
          </defs>
          <rect width="1420" height="960" fill="var(--zone)" />
          <g transform={turn}>
            <rect x="170" y="150" width="1080" height="540" fill="var(--court)" stroke="#fff" strokeWidth="5" />
            <line x1="530" y1="150" x2="530" y2="690" stroke="#fff" strokeWidth="4" />
            <line x1="890" y1="150" x2="890" y2="690" stroke="#fff" strokeWidth="4" />
            <g transform={at(360, 500)}><Txt size={Math.min(44, Math.floor(520 / (0.62 * Math.max(4, oppLabel.length))))} fill="#7a4a1c">{oppLabel}</Txt></g>
            <rect x="699" y="118" width="22" height="604" fill="url(#trk-hatch)" stroke="#fff" strokeWidth="2" />
            {OOB.map((o, i) => <Btn key={`o${i}`} x={o.x} y={o.y} r={25} label="OUT" k={`oob:${i}`} hot={hotDead} cls={`oob${pulse}`} />)}
            {POSTS.map((p, i) => <Btn key={`p${i}`} x={p.x} y={p.y} r={26} label="POST" k={`post:${i}`} hot={hotDead} cls={`post${pulse}`} size={14} />)}
            {NETS.map((n, i) => <Btn key={`n${i}`} x={n.x} y={n.y} r={26} label="NET" k={`net:${i}`} hot={hotDead} cls={`net${pulse}`} />)}
            {OPP.map(o => <Btn key={o.h} x={o.x} y={o.y} r={o.r} label={o.h.toUpperCase()} k={`opp:${o.h}`} hot={free && inPlay && receiving !== 'us'}
              cls={`${o.h === 'touch' ? 'opp otouch' : 'opp'}${receiving === 'them' ? ' pulse' : ''}`} size={o.h === 'received' ? 18 : 17} />)}
            {ret && free && RET.map(o => <Btn key={o.h} x={o.x} y={o.y} r={44} label={o.h === 'free' ? 'FREE\nball' : o.h.toUpperCase()} k={`ret:${o.h}`} hot
              cls={`ret ret-${o.h} pulse`} size={o.h === 'free' ? 16 : 17} />)}
            {(['them', 'us'] as Team[]).map(t => <Btn key={t} x={LANDBTN[t].x} y={LANDBTN[t].y} r={40} label={serving && t === receiving ? 'COURT\nace' : 'COURT\nball in'} k={`land:${t}`}
              hot={free && inPlay && (!onlyServe || t === receiving)} cls={`land${serving && t === receiving ? ' pulse' : ''}`} size={16} ink="#4a2a0c" />)}
            {serveThem && (
              <g transform={at(OPPSERVE[0], OPPSERVE[1])}>
                <g data-k="osrv" className={`b oppsrv ${free ? 'hot pulse' : ''} ${flash === 'osrv' ? 'flash' : ''}`} onClick={free ? ev => { ev.stopPropagation(); tap('osrv'); } : undefined}>
                  <circle r={38} /><Txt size={16}>{'OPP\nSERVE'}</Txt>
                </g>
              </g>
            )}
            {(!live || onlyServe) && free && (st.serving === 'us'
              ? <Rect court x={1300} y={335} w={104} h={52} label={'SERVE\nFAULT'} k="sfault" fill="#7a1f24" size={15} />
              : <Rect court x={120} y={505} w={100} h={52} label={'SERVE\nFAULT'} k="sfault" fill="#7a1f24" size={15} />)}
            {st.on.map((n, p) => {
              const srvr = p === 0 && serveUs, [x, y] = srvr ? SERVE : POS[p];
              const pickable = subPick || mode?.k === 'who' || blockCands.includes(p);
              const hot = pickable || (srvr && free) || (inPlay && free && receiving !== 'them');
              const ring = (mode?.k === 'who' && mode.near === p) || (mode?.k === 'block' && [mode.pos, ...mode.with].includes(p));
              return (
                <g key={`pl${p}`} transform={at(x, y)}>
                  <g data-k={srvr && !subPick ? 'srv' : `pl:${p}`} className={`pl ${hot ? 'hot pulse' : ''} ${pickable ? 'pick' : ''} ${ring ? 'ring' : ''}`}
                    onClick={hot ? ev => { ev.stopPropagation(); tap(srvr && !subPick ? 'srv' : `pl:${p}`); } : undefined}>
                    <circle r={34} /><Txt size={32}>{n}</Txt>
                  </g>
                  <text x={30} y={-30} fontSize={15} fill={srvr ? '#fff' : '#14213a'}>{ROMAN_POS[p]}</text>
                </g>
              );
            })}
            {mode?.k === 'block' && (
              <Rect court x={POS[mode.pos][0] + 100} y={POS[mode.pos][1] + (mode.pos === 3 ? -70 : 70)} w={120} h={56} label={mode.with.length ? 'DONE' : 'ALONE'} k="alone" fill="#0f7a7a" />
            )}
            {ghost && (() => {
              const x = NX + (ghost.side === 'us' ? 1 : -1) * ghost.fromNet * 60, y = 150 + ghost.fromTop * 60;
              return <path className="ghostx" d={`M${x - 18} ${y - 18}L${x + 18} ${y + 18}M${x + 18} ${y - 18}L${x - 18} ${y + 18}`} stroke="#d61f26" strokeWidth={9} strokeLinecap="round" />;
            })()}
            {mode?.k === 'who' && (() => {
              const x = NX + mode.land.fromNet * 60, y = 150 + mode.land.fromTop * 60;
              return <path d={`M${x - 16} ${y - 16}L${x + 16} ${y + 16}M${x + 16} ${y - 16}L${x - 16} ${y + 16}`} stroke="#d61f26" strokeWidth={8} strokeLinecap="round" />;
            })()}
          </g>
          <g transform={`translate(${sx(752)} 880)`} data-k="sub" className={(!live && !linked && free) || mode?.k === 'sub' ? 'hot' : 'off'}
            onClick={ev => { ev.stopPropagation(); tap('sub'); }}>
            <rect x={-52} y={-30} width={104} height={60} rx={12} fill={mode?.k === 'sub' ? '#ffd23f' : linked ? '#55606e' : '#22476f'} stroke="#fff" strokeWidth={2.5} />
            <Txt size={mode?.k === 'sub' ? 20 : linked ? 16 : 22} fill={mode?.k === 'sub' ? '#14213a' : '#fff'}>{mode?.k === 'sub' ? 'CANCEL' : linked ? 'SUB\nlinked' : 'SUB'}</Txt>
          </g>
          <text x={sx(830)} y={838} fontSize={17} fill="var(--mute2)" style={flip ? { textAnchor: 'end' } : { textAnchor: 'start' }}>BENCH</text>
          {bench.map((n, i) => {
            const step = Math.min(64, (1400 - 860) / Math.max(1, bench.length)), pick = mode?.k === 'sub' && mode.idx == null, chosen = mode?.k === 'sub' && mode.idx === i;
            return (
              <g key={`bn${n}`} transform={`translate(${sx(860 + i * step)} 884)`}>
                <g data-k={`bn:${i}`} className={`pl bench ${pick ? 'hot pulse pick' : ''} ${chosen ? 'pick' : ''}`} onClick={pick ? ev => { ev.stopPropagation(); tap(`bn:${i}`); } : undefined}>
                  <circle r={27} /><Txt size={24}>{n}</Txt>
                </g>
              </g>
            );
          })}
          <text x={stripX} y={878} fontSize={19} fill="#fff" style={stripStyle}>{strip}</text>
          {free && <Rect x={85} y={62} w={110} h={50} label="REF" k="ref" fill="#3b3b45" size={20} />}
          {!mode && lastPt && !live && <text x={stripX} y={930} fontSize={15} fill="var(--mute2)" style={stripStyle}>{`Last: ${pointText(lastPt)}`}</text>}
          {mode?.k === 'who' && <><Rect x={sx(1100)} y={790} w={130} h={56} label="TEAM" k="team" fill="#7a1f24" /><Rect x={sx(1270)} y={790} w={150} h={56} label="CANCEL" k="cancel" /></>}
          {menu && (
            <>
              <rect width="1420" height="960" fill="#04101e" opacity=".55" onClick={ev => { ev.stopPropagation(); setMenu(null); }} />
              <g transform={turn}>
                <circle cx={menu.x} cy={menu.y} r={40} fill="none" stroke="var(--hot)" strokeWidth={5} />
                {(() => {
                  const raw = opts(menu), si = raw.findIndex(x => x.sug), mid = Math.floor((raw.length - 1) / 2);
                const o = si < 0 ? raw : (() => { const r = raw.filter((_, j) => j !== si); r.splice(mid, 0, raw[si]); return r; })();
                const sp = spots(menu, o.length);
                  return o.map((op, j) => (
                    <g key={op.l}>
                      <line x1={menu.x} y1={menu.y} x2={sp[j][0]} y2={sp[j][1]} stroke="var(--hot)" strokeWidth={2} opacity=".6" />
                      <g transform={at(sp[j][0], sp[j][1])} data-k={`opt:${op.l.replace(/\n/g, ' ')}`} className={`opt hot k-${op.k ?? 'n'}`} onClick={ev => { ev.stopPropagation(); op.f(); }}>
                        <circle r={op.sug ? 58 : 48} className={op.sug ? 'sug' : undefined} /><Txt size={op.l.split('\n').length > 2 ? 14 : op.sug ? 21 : 17}>{op.l}</Txt>
                      </g>
                    </g>
                  ));
                })()}
              </g>
            </>
          )}
          {mode?.k === 'place' && (() => {
            const L = LANDBTN[mode.side];
            return (
              <>
                <rect width="1420" height="960" fill="#04101e" opacity=".7" />
                <g transform={turn}>
                  <rect data-k="land" x={L.x0} y={150} width={L.x1 - L.x0} height={540} fill="var(--court)" stroke="#fff" strokeWidth={5} style={{ cursor: 'crosshair' }}
                    onClick={ev => { ev.stopPropagation(); tap('land', ev); }} />
                </g>
                <g transform={`translate(${flip ? 1420 - (L.x0 + L.x1) / 2 : (L.x0 + L.x1) / 2} 122)`}>
                  <Txt size={22} fill="var(--hot)">{mode.ace ? (mode.side === 'us' ? 'Opponent ace: tap where it landed' : 'Our ace: tap where it landed') : 'Tap where the ball landed'}</Txt>
                </g>
                <Rect x={(mode.side === 'them') !== flip ? 1130 : 290} y={880} w={150} h={60} label="CANCEL" k="cancel" />
              </>
            );
          })()}
        </svg>
      </div>
    </div>
  );
}
