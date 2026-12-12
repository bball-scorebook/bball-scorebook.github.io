import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import '../components/tracker/bbtrack.css';
import { useFullscreen } from '../components/useFullscreen.ts';
import { useBbTracker, type LinkStatus } from '../components/tracker/useBbLink.ts';
import { courtSVG } from '../tracker/court.ts';
import {
  DEF, OFF, OTOL, TOL, TOS, VIOL, addEvent, boxScore, boxTotals, diffs, jsort, ord, points, pname, pshort, replay, replayOf, resolution,
  shotValue, spotName, bookPoints, type DefKind, type Diff, type NewEvent, type Team, type TrackGame, type TrackState,
} from '../tracker/track.ts';
import { applyHost, bookItems, hostTimeouts, trackPeriod, trackRecord } from '../tracker/link.ts';
import { deleteTrackGame, listTrackGames, loadTrackGame, saveTrackGame } from '../tracker/storage.ts';
import { listGames } from '../live/storage.ts';
import { shortDate } from '../components/format.ts';
import { regulation, rulesFor } from '../rules/profiles.ts';

// Basketball action tracker (/track): records passes, shots, rebounds, turnovers and defense by jersey number on a
// tablet beside the scorebook laptop, linked to it (Ben, 2026-12-09). Prototype: claude.ai artifact
// "Basketball Tracker Prototype". Layout rule (Ben): every button sits on the side of the team that does the action —
// theirs on the left, ours on the right. Saved on this device after every tap.

const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const parseRoster = (txt: string) => [...new Set(txt.split(/[\s,;]+/).filter(v => /^\d{1,2}$/.test(v)))];
const cleanCode = (v: string) => v.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
const SAMPLE_ROSTER = ['3', '5', '10', '11', '12', '15', '21', '23', '24', '32'];
function newTrack(v: Partial<TrackGame>): TrackGame {
  return { id: newId(), created: Date.now(), date: today(), us: '', them: '', roster: [], events: [], seq: 1, rot: 0, shots: 'period', court: 'gym', ...v };
}

export function TrackPage() {
  const { id } = useParams();
  return id ? <TrackView key={id} id={id} /> : <ListView />;
}

/* ------------------------------------------------------------------ list + start */

function ListView() {
  const navigate = useNavigate();
  const [items, setItems] = useState(listTrackGames);
  const [code, setCode] = useState('');
  const [setup, setSetup] = useState(false);
  const [names, setNames] = useState({ us: '', them: '', roster: '' });
  const here = listGames().filter(g => g.linkCode && !g.past);
  const go = (t: TrackGame) => { saveTrackGame(t); navigate(`/track/${t.id}`); };
  return (
    <main className="mx-auto max-w-3xl px-4 py-8">
      <Link to="/live" className="text-sm font-medium text-zinc-500 hover:text-zinc-800">Live scoring</Link>
      <h1 className="text-2xl font-bold tracking-tight">Basketball action tracker</h1>
      <p className="mt-2 text-sm text-zinc-600">
        Records how each possession was played: passes, where shots came from, rebounds, turnovers and defense, by jersey
        number. Use it on a tablet beside the scorebook laptop. Linked, it checks its score against the scorebook and shows
        the scorebook's time-outs, period and possession arrow. Saved on this device after every tap.
      </p>
      <section className="mt-5 rounded-xl border-2 border-zinc-900 bg-white p-4">
        <h2 className="font-bold">Link to the scorebook</h2>
        <p className="mt-1 text-sm text-zinc-600">On the scorebook laptop, open the game and tap <b>📡 Tracker</b>, then <b>Make a link code</b>. Type that code here. Both devices need internet (gym Wi-Fi or a phone hotspot) to pair.</p>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <input value={code} onChange={e => setCode(cleanCode(e.target.value))} placeholder="CODE" aria-label="Link code" autoCapitalize="characters"
            className="num w-44 rounded-lg border-2 border-zinc-300 px-3 py-2 text-center text-3xl font-black tracking-[.12em]" />
          <button type="button" disabled={code.length !== 6} onClick={() => go(newTrack({ link: code }))}
            className="rounded-lg bg-accent px-5 py-3 font-semibold text-white disabled:opacity-40">Link</button>
        </div>
        {here.length > 0 && (
          <div className="mt-3 text-sm">
            <p className="text-zinc-600">Scorebook games with a code on this device:</p>
            <div className="mt-1 flex flex-wrap gap-2">
              {here.map(g => (
                <button key={g.id} type="button" onClick={() => go(newTrack({ link: g.linkCode, practice: g.usName.startsWith('Practice') }))}
                  className="rounded-lg border border-zinc-300 bg-white px-3 py-2 font-semibold hover:bg-zinc-100">
                  {g.usName || 'Our team'} vs. {g.themName || 'Opponent'} · {g.linkCode}
                </button>
              ))}
            </div>
          </div>
        )}
      </section>
      {setup ? (
        <section className="mt-4 rounded-xl border border-zinc-200 bg-white p-4">
          <h2 className="font-bold">New game, not linked</h2>
          <div className="mt-3 flex flex-wrap gap-3">
            <label className="text-sm text-zinc-600">Our team<input className="mt-1 block rounded-lg border border-zinc-300 px-3 py-2 text-base text-zinc-900" value={names.us} onChange={e => setNames({ ...names, us: e.target.value })} /></label>
            <label className="text-sm text-zinc-600">Opponent<input className="mt-1 block rounded-lg border border-zinc-300 px-3 py-2 text-base text-zinc-900" value={names.them} onChange={e => setNames({ ...names, them: e.target.value })} /></label>
          </div>
          <label className="mt-3 block text-sm text-zinc-600">Our jersey numbers (the first five start)
            <textarea className="mt-1 block w-full rounded-lg border border-zinc-300 px-3 py-2 text-base text-zinc-900" value={names.roster} onChange={e => setNames({ ...names, roster: e.target.value })} placeholder="3 5 10 11 12 15 21" />
          </label>
          <div className="mt-3 flex gap-2">
            <button type="button" disabled={parseRoster(names.roster).length < 5} onClick={() => go(newTrack({ us: names.us.trim() || 'Us', them: names.them.trim() || 'Opponent', roster: parseRoster(names.roster) }))}
              className="rounded-lg bg-accent px-4 py-2 font-semibold text-white disabled:opacity-40">Start tracking</button>
            <button type="button" onClick={() => setSetup(false)} className="rounded-lg border border-zinc-300 px-4 py-2 font-semibold">Cancel</button>
          </div>
        </section>
      ) : (
        <div className="mt-4 flex flex-wrap gap-3">
          <button type="button" onClick={() => setSetup(true)} className="rounded-lg border border-zinc-300 bg-white px-4 py-2 font-semibold hover:bg-zinc-100">+ New game (not linked)</button>
          <button type="button" onClick={() => go(newTrack({ us: 'Practice Hawks', them: 'Practice Owls', roster: SAMPLE_ROSTER, practice: true }))}
            className="rounded-lg border border-zinc-300 bg-white px-4 py-2 font-semibold hover:bg-zinc-100">Practice (sample roster, not linked)</button>
        </div>
      )}
      <ul className="mt-6 divide-y divide-zinc-200 rounded-xl border border-zinc-200 bg-white">
        {items.length === 0 && <li className="p-4 text-sm text-zinc-500">No games tracked on this device yet.</li>}
        {items.map(t => (
          <li key={t.id} className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm">
            <Link to={`/track/${t.id}`} className="font-medium hover:underline">
              {shortDate(t.date)} · {t.us || 'Our team'} vs. {t.them || 'Opponent'} · {t.events.length} taps
              {t.link ? <span className="ml-2 rounded bg-emerald-100 px-1.5 py-0.5 text-xs text-emerald-900">linked · {t.link}</span> : null}
              {t.practice ? <span className="ml-2 rounded bg-zinc-100 px-1.5 py-0.5 text-xs text-zinc-700">practice</span> : null}
            </Link>
            <button type="button" className="text-red-700 underline" onClick={() => {
              if (!window.confirm('Delete this tracked game from this device? A linked game\'s taps stay saved on the scorebook laptop.')) return;
              deleteTrackGame(t.id); setItems(listTrackGames());
            }}>Delete</button>
          </li>
        ))}
      </ul>
    </main>
  );
}

/* ------------------------------------------------------------------ the tracker */

type UI = {
  m: 'jumpWho' | 'held1' | 'held2' | 'dWho' | 'viol' | 'inSpot' | 'inWho' | 'sub1' | 'sub2' | 'weFoul' | 'gain' | 'fouled';
  auto?: boolean; side?: 'd' | 'o' | 'r' | null; by?: string | null; k?: DefKind; spot?: string; in?: string; j?: string;
} | null;
type Btn = [string, string, string?];
const autoUI = (st: TrackState): UI => st.phase === 'needIn' ? (st.needSpot ? { m: 'inWho', spot: st.needSpot, auto: true } : { m: 'inSpot', auto: true }) : null;
const mmss = (ms: number) => { const t = Math.round(ms / 1000); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`; };
const secs = (ms: number) => `${(ms / 1000).toFixed(1)}s`;

function floatUp(text: string, side: 'us' | 'op') {
  requestAnimationFrame(() => {
    const el = document.querySelector(side === 'us' ? '.bbt [data-basket]' : '.bbt #bbt-oppsc');
    if (!el) return;
    const r = el.getBoundingClientRect(), d = document.createElement('div');
    d.className = `bbt-fl${side === 'op' ? ' op' : ''}`; d.textContent = text;
    d.style.left = `${r.left + r.width / 2}px`; d.style.top = `${r.top + r.height / 2}px`;
    document.body.appendChild(d); setTimeout(() => d.remove(), 1400);
  });
}

function TrackView({ id }: { id: string }) {
  const [g, setG] = useState<TrackGame | null>(() => loadTrackGame(id));
  const gRef = useRef(g);
  const [ui, setUi] = useState<UI>(() => (g ? autoUI(replay(replayOf(g))) : null));
  const [modal, setModal] = useState<null | 'rec' | 'stats' | 'setup'>(null);
  const [advance, setAdvance] = useState(false);
  const [hint, setHintText] = useState('');
  const [hiddenTo, setHiddenTo] = useState<number | null>(null);
  const [saveFailed, setSaveFailed] = useState(false);
  const hintT = useRef(0);
  const full = useFullscreen();
  const commit = (next: TrackGame) => { gRef.current = next; setG(next); setSaveFailed(!saveTrackGame(next)); };
  const record = useMemo(() => (g ? trackRecord(g) : null), [g]);
  const link = useBbTracker(g?.link ?? null, record, s => { const cur = gRef.current; if (cur) commit(applyHost(cur, s, Date.now())); });
  const timeouts = useMemo(() => hostTimeouts(g?.host, g?.offset), [g?.host, g?.offset]);
  const stops = useMemo(() => timeouts.flatMap(t => (t.at ? [t.at] : [])), [timeouts]);
  const stopsRef = useRef(stops); stopsRef.current = stops;
  const st = useMemo(() => (g ? replay(replayOf(g), stops) : null), [g, stops]);
  // The scorebook game's rule profile (COMSAC until a game says otherwise).
  const R = rulesFor(g?.rules), REG = regulation(R);
  const book = useMemo(() => bookItems(g?.host), [g?.host]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); undo(); }
      else if (e.key === 'Escape') { if (modal) setModal(null); else setUi(u => (u && !u.auto ? null : u)); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  if (!g || !st) return <main className="mx-auto max-w-xl p-6"><p>This game is not on this device.</p><Link to="/track" className="text-accent underline">Action tracker</Link></main>;

  const linked = !!g.link, host = linked ? g.host : undefined;
  const p = st.pending, ps = p?.kind === 'shot' ? p : null, pf = p?.kind === 'ft' ? p : null;
  const US = g.us || 'Us', THEM = g.them || 'Opponent';
  const hostPer = host ? trackPeriod(host.period) : null;
  const samePer = hostPer === st.period;

  const hint1 = (t: string) => { setHintText(t); clearTimeout(hintT.current); hintT.current = window.setTimeout(() => setHintText(''), 2600); };
  function dispatch(e: NewEvent) {
    const cur = gRef.current!;
    const before = replay(replayOf(cur), stopsRef.current);
    const next = addEvent(cur, e, Date.now());
    const after = replay(replayOf(next), stopsRef.current);
    commit(next); setUi(autoUI(after));
    const du = points(after, 'us') - points(before, 'us'), dt = points(after, 'them') - points(before, 'them');
    if (du > 0 && e.t === 'make') floatUp(`+${du}`, 'us');
    if (dt > 0 && e.t === 'opp') floatUp(`+${dt}`, 'op');
  }
  function undo() {
    if (ui && !ui.auto) { setUi(null); return; }
    const cur = gRef.current;
    if (!cur?.events.length) return;
    const next = { ...cur, events: cur.events.slice(0, -1) };
    commit(next); setUi(autoUI(replay(replayOf(next), stopsRef.current)));
  }
  const startHeld = () => {
    if (st.phase === 'pregame' && (st.period === 1 || st.period > REG)) return setUi({ m: 'jumpWho' });
    if (st.phase === 'theirs') return setUi({ m: 'held1', side: 'd' });
    if (st.phase === 'shot' || st.phase === 'dblock') return setUi({ m: 'held1', side: 'r' });
    if (OFF.includes(st.phase)) return setUi({ m: 'held2', side: 'o', by: st.handler ?? st.lastHandler });
    setUi({ m: 'held2', side: null, by: null });
  };

  function playerTap(j: string, zone: 'active' | 'bench') {
    if (ui) {
      if (ui.m === 'sub1') { if (zone === 'bench') setUi({ m: 'sub2', in: j }); else hint1('Tap the bench player coming in first.'); return; }
      if (ui.m === 'sub2') { if (zone === 'bench') setUi({ m: 'sub2', in: j }); else dispatch({ t: 'sub', in: ui.in!, out: j }); return; }
      if (zone !== 'active') return;
      if (ui.m === 'jumpWho') return dispatch({ t: 'jump', j });
      if (ui.m === 'inWho') return dispatch({ t: 'inbound', j, spot: ui.spot! });
      if (ui.m === 'weFoul') return dispatch({ t: 'weFoul', j });
      if (ui.m === 'dWho') return dispatch({ t: 'def', j, k: ui.k! });
      if (ui.m === 'held1') return setUi({ m: 'held2', side: ui.side, by: j });
      if (ui.m === 'gain') return setUi({ m: 'gain', j });
      return;
    }
    if (zone !== 'active') return hint1('Use Sub to bring a bench player in.');
    switch (st!.phase) {
      case 'tip': return dispatch({ t: 'tipWon', j });
      case 'ours': if (j !== st!.handler) dispatch({ t: 'pass', j }); return;
      case 'loose': return dispatch({ t: 'recover', j });
      case 'dblock': return dispatch({ t: 'dbRec', j });
      case 'shot': if (!ps!.fouled) dispatch({ t: 'miss', reb: j }); else hint1('Tap the basket if it counted, or Missed.'); return;
      case 'ft': if (pf!.n === pf!.total) dispatch({ t: 'miss', reb: j }); else hint1(`Tap the basket or Missed ${ord(pf!.n)}.`); return;
      case 'theirs': return setUi({ m: 'gain', j });
      case 'pregame': return hint1('Start with Jump ball, Inbound or Their ball.');
      case 'needIn': return setUi({ m: 'inSpot', auto: true });
    }
  }
  function courtTap(ev: React.MouseEvent<HTMLDivElement>) {
    const t = ev.target as Element, sp = t.closest('[data-spot]');
    if (ui && (ui.m === 'inSpot' || ui.m === 'inWho')) { if (sp) setUi({ m: 'inWho', spot: sp.getAttribute('data-spot')!, auto: ui.auto }); return; }
    if (ui) return;
    const cg = (ev.currentTarget.querySelector('[data-cg]') as SVGGElement | null);
    const m = cg?.getScreenCTM();
    if (!cg || !m) return;
    const pt = new DOMPoint(ev.clientX, ev.clientY).matrixTransform(m.inverse()), x = Math.round(pt.x), y = Math.round(pt.y);
    if (t.closest('[data-basket]') && (st!.phase === 'shot' || st!.phase === 'ft')) return dispatch({ t: 'make' });
    const inFront = y <= 425 && y >= -8 && x >= -8 && x <= 508;
    if (st!.phase === 'ours') {
      if (st!.inbounding) return hint1('The inbounder can’t shoot — tap who catches the inbound pass.');
      if (!inFront) return hint1('Shots are tapped in the front half of the court.');
      return dispatch({ t: 'shot', x, y, v: shotValue(x, y) });
    }
    if (st!.phase === 'shot' && inFront) return dispatch({ t: 'moveShot', x, y, v: shotValue(x, y) });
    if (st!.phase === 'theirs') hint1(`${THEM} have the ball — use our defense box or tap our player.`);
  }
  const shotPend = st.phase === 'shot' && ps;
  const act = (a: string) => {
    if (a.startsWith('to:')) return dispatch({ t: 'to', k: a.slice(3) });
    if (a.startsWith('fk:')) { const [k, n] = a.slice(3).split('.'); return dispatch({ t: 'fouled', k: k as 'shoot' | 'bonus' | 'oob', n: +n || 0 }); }
    if (a.startsWith('gain:')) return dispatch({ t: 'def', j: ui!.j!, k: a.slice(5) as DefKind });
    if (a.startsWith('d:')) return setUi({ m: 'dWho', k: a.slice(2) as DefKind });
    if (a.startsWith('ot:')) return dispatch({ t: 'oppTO', k: a.slice(3) });
    if (a.startsWith('hb:')) return dispatch({ t: 'held', side: ui!.side ?? null, by: ui!.by ?? null, to: a.slice(3) as Team });
    if (/^opp[123]$/.test(a)) return dispatch({ t: 'opp', pts: +a.slice(3) });
    switch (a) {
      case 'cancel': return setUi(st ? autoUI(st) : null);
      case 'skip': return setUi({ m: 'held2', side: ui!.side, by: null });
      case 'viol': return setUi({ m: 'viol' });
      case 'inbound': return setUi({ m: 'inSpot' });
      case 'fouled': if (shotPend && !ps!.fouled) return dispatch({ t: 'shotFoul' }); return setUi({ m: 'fouled' });
      case 'defl': return dispatch({ t: 'defl' });
      case 'reb': return dispatch(st!.phase === 'dblock' ? { t: 'dbTheirs' } : { t: 'miss', reb: 'opp' });
      case 'outUs': return dispatch(st!.phase === 'dblock' ? { t: 'dbOut', to: 'them' } : { t: 'miss', reb: 'outUs' });
      case 'outThem': return dispatch(st!.phase === 'dblock' ? { t: 'dbOut', to: 'us' } : { t: 'miss', reb: 'out' });
      case 'oppTip': return dispatch({ t: 'oppTip' });
      case 'oppBall': return dispatch({ t: 'oppBall' });
      case 'val': return dispatch({ t: 'value', v: ps!.v === 3 ? 2 : 3 });
      case 'air': return dispatch({ t: 'air' });
      case 'oblk': return dispatch({ t: 'oblk' });
      case 'missF': return dispatch({ t: 'miss' });
      case 'ftMiss': return dispatch({ t: 'ftMiss' });
      case 'ftFoot': return dispatch({ t: 'ftFoot' });
      case 'ftRim': return dispatch({ t: 'ftRim' });
      case 'end': {
        const cur = host ? diffs(st!, book).filter(d => d.per === st!.period) : [];
        if (cur.length) { setAdvance(true); setModal('rec'); return; }
        return dispatch({ t: 'end' });
      }
    }
  };

  /* ---------- prompt bar ---------- */
  const arrow = host ? host.arrow : st.arrow;
  const arrowSays = arrow ? <small> Arrow points to {arrow === 'us' ? US : THEM}.</small> : null;
  const theirFoulsNow = host && samePer ? host.fouls.them : st.tf.them[st.period] ?? 0;
  const ourFoulsNow = host && samePer ? host.fouls.us : st.tf.us[st.period] ?? 0;
  const cancel: Btn = ['cancel', 'Cancel'];
  let txt: ReactNode = '', btns: Btn[] = [];
  if (ui) {
    switch (ui.m) {
      case 'jumpWho': txt = 'Who’s jumping? Tap one of the active players.'; btns = [cancel]; break;
      case 'held1': txt = <>Held ball — {ui.side === 'd' ? 'who tied it up' : 'which of ours tied up on the rebound'}? <small>Tap our player, or skip.</small></>; btns = [['skip', 'Skip'], cancel]; break;
      case 'held2': txt = <>Held ball{ui.by != null ? ` (#${ui.by})` : ''} — who gets possession?{arrowSays}</>; btns = [['hb:us', `${US} ball`, arrow === 'us' ? 'pri' : ''], ['hb:them', `${THEM} ball`, arrow === 'them' ? 'pri' : ''], cancel]; break;
      case 'dWho': txt = <>{DEF[ui.k!][1]} <small>Tap our player.</small></>; btns = [cancel]; break;
      case 'viol': txt = <>{THEM} violation — which one? <small>Then our inbound.</small></>; btns = [...VIOL.map(([k, l]) => [`ot:${k}`, l] as Btn), cancel]; break;
      case 'inSpot': txt = 'Where is it inbounded? Tap a spot around the court.'; btns = ui.auto ? [] : [cancel]; break;
      case 'inWho': txt = <>Who’s inbounding from {spotName(ui.spot!)}? <small>Tap another spot to change it.</small></>; btns = ui.auto ? [] : [cancel]; break;
      case 'sub1': txt = 'Sub: tap the bench player coming in.'; btns = [cancel]; break;
      case 'sub2': txt = `#${ui.in} coming in — tap the active player going out.`; btns = [cancel]; break;
      case 'weFoul': txt = st.andOneOpen ? 'Who fouled on their basket? Tap our player (they shoot 1).' : 'Who fouled? Tap our player.'; btns = [cancel]; break;
      case 'gain': txt = <>What did #{ui.j} do? <small>(Tap another player to change.)</small></>; btns = [...(Object.keys(DEF) as DefKind[]).map(k => [`gain:${k}`, DEF[k][0], ['reb', 'steal', 'loose'].includes(k) ? 'go' : ''] as Btn), cancel]; break;
      case 'fouled': {
        const n = theirFoulsNow + 1, bonus = n >= 5;
        txt = <>Their foul on #{st.handler} — what kind? <small>{THEM} foul {n} this period{bonus ? ' · bonus: 2 shots' : ''}</small></>;
        btns = [['fk:shoot.2', 'Shooting · 2', 'go'], ['fk:shoot.3', 'Shooting · 3'], ...(bonus ? [['fk:bonus.2', 'Not shooting · bonus 2', 'go'], ['fk:oob.0', 'Inbound anyway']] as Btn[] : [['fk:oob.0', 'Not shooting · inbound']] as Btn[]), cancel];
        break;
      }
    }
  } else {
    switch (st.phase) {
      case 'pregame': txt = st.period === 1 ? 'Start of game: set the five with Sub if needed, then Jump ball.' : st.period > REG ? 'Overtime starts with a jump ball.' : <>Start of {pname(st.period, R)}: Inbound (our ball) or Their ball.{arrowSays}</>; break;
      case 'tip': txt = `#${st.jumper} jumping — tap who on our team got the tip, or Won the tip on their side (left).`; break;
      case 'ours': txt = st.inbounding ? <><b className="gtxt">#{st.handler}</b> inbounding — tap who catches the pass.</> : <><b className="gtxt">#{st.handler}</b> has the ball — tap a teammate (pass) or the court (shot). Their defense is on the left.</>; break;
      case 'loose': txt = 'Deflected — tap who recovered it, or Loose ball on their side if they got it.'; break;
      case 'dblock': txt = <><b className="otxt">#{st.blocker} blocked it!</b> Who came up with the ball? Tap our player, or:</>; btns = [['reb', 'Their ball'], ['outThem', 'Out off them · our ball'], ['outUs', 'Out off us · their ball']]; break;
      case 'shot':
        if (ps!.fouled) { txt = `#${ps!.j} fouled on a ${ps!.v} — tap the basket if it counted, or Missed.`; btns = [['missF', `Missed → ${ps!.v} free throws`, 'go']]; }
        else if (ps!.blocked) { txt = <><b className="otxt">{THEM} blocked #{ps!.j}’s shot.</b> Who came up with the ball? Tap our player, or:</>; btns = [['reb', 'Their ball'], ['outThem', 'Out off them · our ball'], ['outUs', 'Out off us · their ball']]; }
        else { txt = <>#{ps!.j} shot a <b>{ps!.v}</b> — tap the basket if it went in, or the rebounder. <small>Tap the court again to move the shot.</small></>; btns = [['val', `Make it a ${ps!.v === 3 ? 2 : 3}`], ['air', ps!.air ? 'Air ball ✓' : 'Air ball'], ['outThem', 'Out · our ball'], ['outUs', 'Out · their ball']]; }
        break;
      case 'ft': {
        const last = pf!.n === pf!.total;
        txt = `#${pf!.j} shooting ${pf!.total} — ${ord(pf!.n)} shot. Tap the basket if it’s good${last ? ', or the rebounder' : ''}.`;
        btns = last ? [['ftRim', 'Missed the rim'], ['ftFoot', 'Foot fault']] : [['ftMiss', `Missed ${ord(pf!.n)}`, 'go'], ['ftFoot', 'Foot fault']];
        break;
      }
      case 'theirs': txt = st.theirFT ? <><b className="otxt">Their and-one free throw</b> — made: tap <b>+1</b> on the left (then it's our inbound). Missed: tap our rebounder under Our defense, or nothing if they got it.</>
        : <><b className="otxt">On defense</b> — our defense box is on the right; their scoring and turnovers are on the left.</>; break;
      case 'needIn': txt = 'Our ball out of bounds — tap Inbound, then the spot.'; btns = [['inbound', 'Inbound', 'go']]; break;
    }
  }

  // Banners from the scorebook: a time-out since the last tap; the scorebook already in the next period.
  const lastAt = g.events.at(-1)?.at ?? 0;
  const lastTo = timeouts.at(-1);
  const showTo = lastTo && lastTo.at && lastTo.at > lastAt && lastTo.id !== hiddenTo;
  const perAhead = hostPer != null && hostPer > st.period;

  /* ---------- sync + scoreboard ---------- */
  const usPts = points(st, 'us'), thPts = points(st, 'them');
  const sync = host ? host.score.us === usPts && host.score.them === thPts : null;
  const ballUs = OFF.includes(st.phase) || st.phase === 'needIn', ballThem = st.phase === 'theirs';
  const statusText = (s: LinkStatus) => s === 'connected' ? 'linked' : s === 'error' ? link.error : s === 'waiting' || s === 'starting' ? 'connecting…' : '';

  /* ---------- players ---------- */
  const selA = ui ? ['jumpWho', 'inWho', 'weFoul', 'sub2', 'gain', 'dWho', 'held1'].includes(ui.m)
    : st.phase === 'tip' || st.phase === 'loose' || st.phase === 'dblock' || (st.phase === 'shot' && !ps!.fouled) || (st.phase === 'ft' && pf!.n === pf!.total);
  const outOf = new Map((host?.out ?? []).map(o => [o.j, o.why]));
  const tile = (j: string, zone: 'active' | 'bench') => {
    let c = 'pl', tag = '';
    const pfls = st.m[j]?.pf ?? 0;
    if (zone === 'active') {
      if (st.phase === 'ours' && st.handler === j && !(ui && selA)) { c += ' g'; tag = st.inbounding ? 'inbounding' : 'ball'; }
      else if (selA) c += ' s'; else if (st.phase === 'ours' && !ui) c += ' y'; else if (st.phase === 'theirs' && !ui) c += ' t';
      if (ui?.m === 'gain' && ui.j === j) c += ' chosen';
      if (st.phase === 'tip' && st.jumper === j) tag = 'jumped';
      if (p && p.j === j) tag = p.kind === 'ft' ? 'free throws' : 'shot';
    } else {
      if (ui?.m === 'sub1') c += ' s';
      if (ui?.m === 'sub2' && ui.in === j) c += ' chosen';
    }
    if (pfls >= 4) c += ' foul4';
    const why = outOf.get(j);
    if (why) { c += ' outp'; tag = tag || 'out'; }
    return <button key={j} type="button" className={c} title={why ? `Scorebook: ${why}` : undefined} onClick={() => playerTap(j, zone)}><b>{j}</b><i>{tag}{pfls ? `${tag ? ' · ' : ''}${pfls} PF` : ''}</i></button>;
  };
  const canJump = !ui && st.phase !== 'tip' && st.phase !== 'ft';
  const on = (f: boolean) => !f;
  const rebOn = !ui && (st.phase === 'dblock' || (st.phase === 'shot' && !ps!.fouled) || (st.phase === 'ft' && pf!.n === pf!.total));
  const hasBall = !ui && st.phase === 'ours', canFoul = !ui && ((st.phase === 'ours' && st.handler != null) || (st.phase === 'shot' && !ps!.fouled));
  const scDis = !!ui && !ui.auto;
  const B = ({ a, l, c, d }: { a: string; l: ReactNode; c?: string; d?: boolean }) => <button type="button" className={`btn ${c ?? ''}`} disabled={d} onClick={() => act(a)}>{l}</button>;

  return (
    <div className="bbt">
      <header className="hdr">
        <Link to="/track" className="back">← Games</Link>
        <span className="per">{pshort(st.period, R)}</span>
        <button type="button" className={`sb ${sync === null ? '' : sync ? 'ok' : 'off'}`} onClick={() => { setAdvance(false); setModal('rec'); }} title="Tracker score — tap to compare with the scorebook">
          <span className="tm"><small>{US}</small><i className={ballUs ? 'on' : ''} /><b>{usPts}</b></span>
          <span className="mid">{arrow ? <><b>{arrow === 'us' ? '◀' : '▶'}</b>POSS</> : null}</span>
          <span className="tm"><small style={{ textAlign: 'right' }}>{THEM}</small><b>{thPts}</b><i className={ballThem ? 'on' : ''} /></span>
        </button>
        <div className={`bk${!linked ? ' nolink' : sync === false ? ' off' : ''}`}>
          {!linked ? <><span><span className="dot" />Not linked</span><span>no scorebook check</span></>
            : host ? <><span><span className="dot" />Scorebook <b>{host.score.us}–{host.score.them}</b></span><span>{link.status !== 'connected' ? statusText(link.status) : sync ? 'in sync' : 'not in sync · tap the score'}</span></>
            : <><span><span className="dot" />Scorebook · {g.link}</span><span>{statusText(link.status) || 'connecting…'}</span></>}
        </div>
        <nav>
          <button type="button" className="btn" onClick={undo}>↶ Undo</button>
          <button type="button" className="btn" onClick={() => commit({ ...g, rot: (g.rot + 90) % 360 })}>⟳ Rotate</button>
          <button type="button" className="btn" onClick={() => commit({ ...g, shots: g.shots === 'period' ? 'game' : g.shots === 'game' ? 'off' : 'period' })}>Shots: {g.shots}</button>
          <button type="button" className="btn" onClick={() => setModal('stats')}>Stats</button>
          <button type="button" className="btn" onClick={() => setModal('setup')}>Setup</button>
          {full.supported && <button type="button" className="btn" onClick={full.toggle}>{full.on ? '⤡' : '⤢'}</button>}
          <button type="button" className={`btn pri${perAhead ? ' pulse' : ''}`} onClick={() => act('end')}>End {pshort(st.period, R)}</button>
        </nav>
      </header>

      <div className="bar">
        <div className="msg">
          {saveFailed && <span className="hint" role="alert">This device could not save the last tap. Don’t close this page.</span>}
          {showTo && lastTo && (
            <div className={`tob${lastTo.team === 'them' ? ' them' : ''}`}><b>TIME-OUT</b><span className="who">{lastTo.team === 'us' ? US : THEM}</span>
              <small>{lastTo.per > REG ? 'overtime' : `${ord(lastTo.n)} of ${R.timeouts.regulation}`} · {lastTo.clock ? `${lastTo.clock} left in ${pshort(lastTo.per, R)}` : pshort(lastTo.per, R)} · from the scorebook</small>
              <button type="button" onClick={() => setHiddenTo(lastTo.id)}>Hide</button></div>
          )}
          {perAhead && <div className="tob per"><b>{pshort(hostPer!, R)}</b><small>The scorebook has moved to {pname(hostPer!, R)}.</small><button type="button" onClick={() => act('end')}>End {pshort(st.period, R)} here</button></div>}
          {hint && <span className="hint">{hint}</span>}
          {txt}
        </div>
        <div className="ctx">{btns.map(([a, l, c]) => <B key={a} a={a} l={l} c={c} />)}</div>
      </div>

      <div className="main">
        {/* Their side (left): what THEY do. */}
        <div className="col opp">
          <div className="nm">{THEM}</div><p className="lab">Their score</p>
          <div id="bbt-oppsc" className="three">{[2, 3, 1].map(n => <B key={n} a={`opp${n}`} l={`+${n}`} c="sc" d={scDis} />)}</div>
          <div className="box2">
            {st.phase === 'theirs' ? (
              <>
                <div className="ttl">Their turnovers</div><p className="lab">Our ball, inbound</p>
                <B a="ot:oob" l="Out of bounds" d={on(!ui)} />
                <div className="two"><B a="viol" l="Violation" d={on(!ui)} /><B a="ot:other" l="Other" d={on(!ui)} /></div>
              </>
            ) : (
              <>
                <div className="ttl">Their defense</div><p className="lab">They get it</p>
                {st.phase === 'tip' ? <B a="oppTip" l="Won the tip" c={!ui ? 'pulse' : ''} d={on(!ui)} />
                  : st.phase === 'pregame' ? <B a="oppBall" l="Their ball" d={on(!ui)} />
                  : <B a="reb" l="Rebound" c={rebOn ? 'pulse' : ''} d={on(rebOn)} />}
                <B a="to:dribble" l="Steal" d={on(hasBall && !st.inbounding)} />
                <B a="to:pass" l="Pass stolen" d={on(hasBall)} />
                <B a="to:loose" l="Loose ball" d={on(!ui && (st.phase === 'ours' || st.phase === 'loose'))} />
                <B a="to:charge" l="Charge taken" d={on(hasBall && !st.inbounding)} />
                <p className="lab">We keep it</p>
                <B a="defl" l="Deflection" d={on(hasBall && !st.inbounding)} />
                <B a="oblk" l={shotPend && ps!.blocked ? 'Blocked ✓' : 'Blocked shot'} c={shotPend && ps!.blocked ? 'on' : ''} d={on(!ui && !!shotPend && !ps!.fouled)} />
                <button type="button" className="btn" style={{ marginTop: 6 }} disabled={!canFoul} onClick={() => act('fouled')}>Their foul{shotPend && !ps!.fouled ? ' · on the shot' : ''}</button>
              </>
            )}
          </div>
          <div className="tf">Team fouls {pshort(st.period, R)}: <b>{theirFoulsNow}</b>{theirFoulsNow >= 5 && <span className="bonus"> · we’re in the bonus</span>}</div>
        </div>

        <div className="courtw">
          <div className="court" onClick={courtTap} dangerouslySetInnerHTML={{ __html: courtSVG({ rot: g.rot, style: g.court, st, shots: g.shots, spots: ui && (ui.m === 'inSpot' || ui.m === 'inWho') ? { pulse: ui.m === 'inSpot', on: ui.spot } : null }) }} />
        </div>

        {/* Our side (right): our players and what WE do. */}
        <div className="col">
          <div className="box"><div className="hd"><p className="lab">Active players</p></div><div className="act">{st.active.map(j => tile(j, 'active'))}</div></div>
          <div className="box">
            <div className="hd"><p className="lab">Bench</p>
              <button type="button" className={`btn ${ui?.m.startsWith('sub') ? 'go' : 'soft'}`} style={{ width: 'auto', minHeight: 36 }} onClick={() => setUi(ui?.m.startsWith('sub') ? null : { m: 'sub1' })}>Sub</button></div>
            <div className="bench">{st.bench.length ? st.bench.map(j => tile(j, 'bench')) : <span className="tf">No bench players</span>}</div>
          </div>
          <div className="ours">
            <button type="button" className={`btn${st.phase === 'pregame' && (st.period === 1 || st.period > REG) && !ui ? ' pri' : ''}`} disabled={!canJump} onClick={startHeld} title="Opening tip, or a held ball any time">Jump ball</button>
            <B a="inbound" l="Inbound" d={on(!ui && ['pregame', 'ours', 'theirs', 'needIn', 'loose'].includes(st.phase))} />
            <button type="button" className={`btn${st.andOneOpen && ui?.auto ? ' pulse' : ''}`} disabled={!!ui && !ui.auto} onClick={() => setUi({ m: 'weFoul' })}
              title={st.andOneOpen ? 'Fouled on their basket? Tap here for the and-one' : undefined}>Our foul{st.andOneOpen && ui?.auto ? ' · and-one' : ''}</button>
          </div>
          <div className="tf">Our team fouls {pshort(st.period, R)}: <b>{ourFoulsNow}</b>{ourFoulsNow >= 5 && <span className="bonus"> · they shoot 2</span>}</div>
        </div>
        <div className="col">
          {st.phase === 'theirs' || st.phase === 'dblock' ? (
            <div className="side def"><div className="ttl">Our defense</div>
              <p className="lab">We get it</p>{(['reb', 'steal', 'loose', 'charge'] as DefKind[]).map(k => <B key={k} a={`d:${k}`} l={DEF[k][0]} d={!!ui || st.phase === 'dblock'} />)}
              <p className="lab">They keep it</p>{(['defl', 'block'] as DefKind[]).map(k => <B key={k} a={`d:${k}`} l={DEF[k][0]} d={!!ui || st.phase === 'dblock'} />)}
            </div>
          ) : (
            <div className="side"><div className="ttl">Our turnovers</div>{TOS.map(([k, l]) => <B key={k} a={`to:${k}`} l={l} d={!!ui || !(st.phase === 'ours' || st.phase === 'loose')} />)}</div>
          )}
        </div>
      </div>
      <div className="log">
        {[...st.log.map((l, i) => ({ ...l, i })), ...timeouts.map(t => ({ per: t.per, at: t.at, i: 1e9 + t.id, t: `Time-out — ${t.team === 'us' ? US : THEM}${t.clock ? ` (${t.clock})` : ''}` }))]
          .sort((a, b) => ((a.at ?? 0) - (b.at ?? 0)) || (a.i - b.i)).slice(-5).reverse()
          .map(l => <span key={l.i}>{pshort(l.per, R)} · {l.t}</span>)}
        {!st.log.length && <span>Play-by-play shows here.</span>}
      </div>

      {modal && (
        <div className="ov" onClick={e => { if (e.target === e.currentTarget) setModal(null); }}>
          <div className="md">
            {modal === 'rec' && <Reconcile st={st} g={g} advance={advance} onFix={(d, how) => dispatch(resolution(d, how))} onNext={() => { setModal(null); dispatch({ t: 'end' }); }} onClose={() => setModal(null)} book={book} />}
            {modal === 'stats' && <Stats st={st} g={g} onClose={() => setModal(null)} />}
            {modal === 'setup' && <Setup g={g} onSave={x => { commit(x); setModal(null); }} onClose={() => setModal(null)} />}
          </div>
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ dialogs */

function Reconcile({ st, g, book, advance, onFix, onNext, onClose }: { st: TrackState; g: TrackGame; book: ReturnType<typeof bookItems>; advance: boolean; onFix: (d: Diff, how: 'fix' | 'keep') => void; onNext: () => void; onClose: () => void }) {
  const US = g.us || 'Us', THEM = g.them || 'Opponent';
  const R = rulesFor(g.rules);
  if (!g.link || !g.host) return (
    <>
      <h2>Tracker vs. scorebook</h2>
      <p>{g.link ? 'Waiting for the scorebook to connect.' : 'This game isn’t linked to a scorebook, so there’s nothing to compare.'}</p>
      <div className="row">{advance && <button type="button" className="btn pri" onClick={onNext}>Start {pshort(st.period + 1, R)}</button>}<button type="button" className="btn" onClick={onClose}>Close</button></div>
    </>
  );
  const all = diffs(st, book), cur = all.filter(d => d.per === st.period);
  const lbl = (v: number) => (v === 1 ? 'free throw' : `${v}-pointer`);
  return (
    <>
      <h2>{advance ? `End of ${pname(st.period, R)}: reconcile` : 'Tracker vs. scorebook'}</h2>
      <p>The tracker never changes the scorebook. Fix the tracker, or keep it and tell the scorer.</p>
      {!all.length && <p className="okt">Tracker and scorebook agree ({points(st, 'us')}–{points(st, 'them')}).</p>}
      {all.map(d => {
        let q: ReactNode, y: string, n: string;
        const t = 't' in d ? d.t : null;
        if (d.type === 'value') { q = <><b>#{d.t.j}</b>: the tracker has a {lbl(d.t.v)}, the scorebook a {lbl(d.b.pts)}. Was it called a {d.b.pts}?</>; y = `Yes, a ${d.b.pts} · fix tracker`; n = `No, a ${d.t.v} · scorebook needs fixing`; }
        else if (d.type === 'shooter') { q = <>A {lbl(d.t.v)}: the tracker credits <b>#{d.t.j}</b>, the scorebook <b>#{d.b.j}</b>. Who scored it?</>; y = `#${d.b.j} · fix tracker`; n = `#${d.t.j} · scorebook needs fixing`; }
        else if (d.type === 'trackerOnly') { q = <>The tracker has <b>#{d.t.j}</b> scoring a {lbl(d.t.v)}; the scorebook doesn’t.</>; y = 'Remove from tracker'; n = 'Keep · scorebook missed it'; }
        else if (d.type === 'bookOnly') { q = <>The scorebook has <b>#{d.b.j}</b> scoring a {lbl(d.b.pts)}; the tracker doesn’t.</>; y = 'Add to tracker'; n = 'Leave it out'; }
        else { q = <>{THEM} in {pname(d.per, R)}: scorebook {bookPoints(book, 'them', d.per)}, tracker {points(st, 'them', d.per)}.</>; y = 'Match the scorebook'; n = 'Leave it'; }
        return (
          <div key={d.key} className="card">
            {t?.x != null && <span dangerouslySetInnerHTML={{ __html: courtSVG({ rot: 0, style: g.court, mini: true, dot: t }) }} />}
            <div className="tx"><span className="lab">{pshort(d.per, R)}</span><br />{q}
              <div className="row"><button type="button" className="btn pri" onClick={() => onFix(d, 'fix')}>{y}</button><button type="button" className="btn" onClick={() => onFix(d, 'keep')}>{n}</button></div>
            </div>
          </div>
        );
      })}
      <div className="row">
        {advance ? <><button type="button" className="btn pri" onClick={onNext}>{cur.length ? 'Finish later · ' : ''}Start {pshort(st.period + 1, R)}</button><button type="button" className="btn" onClick={onClose}>Back to the game</button></>
          : <button type="button" className="btn" onClick={onClose}>Close</button>}
      </div>
      <p style={{ fontSize: 12 }}>{US}: scorebook {g.host.score.us}, tracker {points(st, 'us')}. {THEM}: scorebook {g.host.score.them}, tracker {points(st, 'them')}.</p>
    </>
  );
}

function Stats({ st, g, onClose }: { st: TrackState; g: TrackGame; onClose: () => void }) {
  const [copied, setCopied] = useState('');
  const rows = boxScore(st, [...g.roster].sort(jsort)), tot = boxTotals(rows);
  const any = (r: typeof tot) => r.fga || r.fta || r.ps || r.or || r.dr || r.stl || r.to || r.pf || r.dfl || r.blk || r.chg || r.hbF || r.hbL;
  const tr = (r: typeof tot, c = '') => (
    <tr key={r.j || 'team'} className={c}><td>{r.j ? `#${r.j}` : 'Team'}</td><td>{r.pts}</td><td>{r.fgm}-{r.fga}</td><td>{r.tpm}-{r.tpa}</td><td>{r.ftm}-{r.fta}</td><td>{r.or}</td><td>{r.dr}</td><td>{r.ast}</td><td>{r.stl}</td><td>{r.dfl}</td><td>{r.blk}</td><td>{r.chg}</td><td>{r.to}</td><td>+{r.hbF} / −{r.hbL}</td><td>{r.ps}</td><td>{r.pf}</td></tr>
  );
  const T = st.time, total = T.us + T.them, touched = [...g.roster].sort(jsort).filter(j => T.touch[j]);
  return (
    <>
      <h2>Stats so far</h2>
      <p>Whole game. AST = the pass right before a made basket. FG leaves out misses that drew a shooting foul. Held balls: + tied them up on defense, − got tied up with the ball.</p>
      <div className="scroll"><table>
        <thead><tr><th>No.</th><th>PTS</th><th>FG</th><th>3P</th><th>FT</th><th>OREB</th><th>DREB</th><th>AST</th><th>STL</th><th>DEFL</th><th>BLK</th><th>CHG</th><th>TO</th><th>Held</th><th>Passes</th><th>PF</th></tr></thead>
        <tbody>{rows.filter(any).map(r => tr(r))}{tr(tot, 'tot')}</tbody>
      </table></div>
      <h3 className="lab">Time with the ball (from the taps)</h3>
      {total || touched.length ? (
        <>
          <p><b>{g.us || 'Us'} {mmss(T.us)}</b> ({total ? Math.round(T.us / total * 100) : 0}%) · {g.them || 'Opponent'} {mmss(T.them)}. Dead balls the tracker knows about (free throws, our inbounds, between periods, after a scorebook time-out) don’t count; their time still includes their inbounds.</p>
          <div className="scroll"><table><thead><tr><th>No.</th><th>Touches</th><th>Holding</th><th>Per touch</th><th>Longest</th></tr></thead><tbody>
            {touched.map(j => <tr key={j}><td>#{j}</td><td>{T.touch[j]}</td><td>{mmss(T.hold[j] ?? 0)}</td><td>{secs((T.hold[j] ?? 0) / T.touch[j])}</td><td>{secs(Math.max(T.longest[j] ?? 0, st.handler === j ? st.curHold : 0))}</td></tr>)}
          </tbody></table></div>
        </>
      ) : <p>Starts counting with the taps.</p>}
      <h3 className="lab">Our turnovers</h3>
      <div className="chips">{Object.entries(st.toKinds).map(([k, n]) => <span key={k}>{TOL[k] ?? k} {n}</span>)}{!Object.keys(st.toKinds).length && <span>None yet</span>}<span>Deflected, still ours {st.defl}</span><span>Our shots blocked {st.shots.filter(x => x.blocked && !x.void).length}</span></div>
      <h3 className="lab">{g.them || 'Opponent'} turnovers we forced or got</h3>
      <div className="chips">{Object.entries(st.oppTO).map(([k, n]) => <span key={k}>{OTOL[k] ?? k} {n}</span>)}{!Object.keys(st.oppTO).length && <span>None yet</span>}</div>
      <div className="row">
        <button type="button" className="btn" onClick={async () => {
          try { await navigator.clipboard.writeText(JSON.stringify(trackRecord(g))); setCopied('Copied. Paste it somewhere safe (an email to yourself works).'); }
          catch { setCopied('This browser wouldn’t copy. A linked game’s taps are also saved on the scorebook laptop.'); }
        }}>Copy game data</button>
        <button type="button" className="btn" onClick={onClose}>Close</button>
        {copied && <span className="tf">{copied}</span>}
      </div>
    </>
  );
}

function Setup({ g, onSave, onClose }: { g: TrackGame; onSave: (g: TrackGame) => void; onClose: () => void }) {
  const [us, setUs] = useState(g.us), [them, setThem] = useState(g.them), [roster, setRoster] = useState(g.roster.join(' ')), [court, setCourt] = useState(g.court);
  const lockRoster = !!g.link || g.events.length > 0;
  return (
    <>
      <h2>Setup</h2>
      <p>{g.link ? `Linked to the scorebook (code ${g.link}): the roster comes from the scorebook.` : 'Not linked. The first five numbers start; change the five with Sub before the tip.'}</p>
      <div className="row"><label>Our team<input value={us} onChange={e => setUs(e.target.value)} /></label><label>Opponent<input value={them} onChange={e => setThem(e.target.value)} /></label></div>
      <label>Our roster (jersey numbers){lockRoster ? ' · new numbers join the bench' : ''}<textarea value={roster} onChange={e => setRoster(e.target.value)} /></label>
      <div className="row"><span className="lab">Court</span><span className="seg">
        <button type="button" className={court === 'gym' ? 'on' : ''} onClick={() => setCourt('gym')}>Gym colours</button>
        <button type="button" className={court === 'lines' ? 'on' : ''} onClick={() => setCourt('lines')}>Clean lines</button>
      </span></div>
      <div className="row">
        <button type="button" className="btn pri" onClick={() => {
          const typed = parseRoster(roster);
          const next = lockRoster ? [...g.roster, ...typed.filter(j => !g.roster.includes(j))] : typed;
          onSave({ ...g, us: us.trim(), them: them.trim(), court, roster: next.length >= 5 ? next : g.roster });
        }}>Save</button>
        <button type="button" className="btn" onClick={onClose}>Close</button>
      </div>
    </>
  );
}
