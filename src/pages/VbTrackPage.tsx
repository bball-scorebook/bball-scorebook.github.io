import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import '../components/vb/vbapp.css';
import '../components/vb/vbtrack.css';
import { TrackCourt } from '../components/vb/TrackCourt.tsx';
import { TrackCharts } from '../components/vb/TrackCharts.tsx';
import { usePageIcon } from '../components/usePageIcon.ts';
import { useFullscreen } from '../components/useFullscreen.ts';
import { ROMAN_POS, pointText, replaySet, trackRecord, type Team, type TrackMatch, type TrackPoint } from '../volleyball/track.ts';
import { applyBookPoints, applyHostState, linkSpot, type LinkState } from '../volleyball/link.ts';
import { useTrackerLink } from '../components/vb/useLink.ts';
import { sampleTrack } from '../volleyball/trackSample.ts';
import { deleteTrack, listTrackTeams, listTracks, loadTrack, rememberTrackTeam, saveTrack } from '../volleyball/trackStorage.ts';
import { listMatches, listOurTeams } from '../volleyball/storage.ts';

// Volleyball action tracker (/vb/track): records how each rally was played, for post-game charts and the
// box score (Ben, 2026-12-07). Built for a touch screen or iPad; a mouse works too. Saved on this device.

const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const fmtDate = (v: string) => new Date(`${v}T12:00:00`).toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });
const isJersey = (n: string) => /^\d{1,2}$/.test(n);
const byJersey = (a: string, b: string) => +a - +b || a.length - b.length;
const parseSquad = (txt: string) => [...new Set(txt.split(/[\s,;]+/).filter(isJersey))].sort(byJersey);
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

function useFonts() {
  useEffect(() => {
    if (document.getElementById('vb-fonts')) return;
    const l = document.createElement('link');
    l.id = 'vb-fonts'; l.rel = 'stylesheet';
    l.href = 'https://fonts.googleapis.com/css2?family=Archivo:wght@400;600;800;900&family=Archivo+Narrow:wght@500;700&display=swap';
    document.head.appendChild(l);
  }, []);
}

export function VbTrackPage() {
  const { id } = useParams();
  useFonts();
  usePageIcon('/favicon-vb.svg', 'Volleyball action tracker');
  const fs = useFullscreen();
  return (
    <div className="vbapp">
      <header className="flex flex-wrap items-center gap-3 bg-[#1d3f9b] px-4 py-2 text-white" style={{ minHeight: 52 }}>
        <Link to="/vb/track" className="text-lg font-black">Volleyball action tracker</Link>
        <span className="flex-1" />
        {fs.supported && (
          <button type="button" onClick={fs.toggle} className="rounded-lg border border-white/40 px-3 py-1.5 text-sm font-semibold" title="Esc also leaves full screen">
            {fs.on ? '⤡ Exit full screen' : '⤢ Full screen'}
          </button>
        )}
        <Link to="/vb/live" className="rounded-lg border border-white/40 px-3 py-1.5 text-sm font-semibold">Scorebook</Link>
      </header>
      {id === 'sample' ? <SampleView /> : id ? <TrackView key={id} id={id} /> : <ListView />}
    </div>
  );
}

/* ------------------------------------------------------------------ list + setup */

function ListView() {
  const navigate = useNavigate();
  const [items, setItems] = useState(listTracks);
  const [setup, setSetup] = useState(false);
  if (setup) return <Setup onCancel={() => setSetup(false)} onCreate={m => { saveTrack(m); navigate(`/vb/track/${m.id}`); }} />;
  return (
    <main className="mx-auto max-w-4xl p-4">
      <section className="card">
        <h2>Matches tracked on this device</h2>
        <p className="lede">The tracker records how each rally was played: who passed, set and attacked, where the ball went and how the point ended. The charts and box score fill in from that, for the coaches after the match. Use it on a touch screen or iPad beside the scorebook laptop.</p>
        <LinkStart onGo={m => { saveTrack(m); navigate(`/vb/track/${m.id}`); }} />
        <div className="actions" style={{ justifyContent: 'flex-start' }}>
          <button type="button" className="pri" onClick={() => setSetup(true)}>+ New match (not linked)</button>
          <Link className="sec" to="/vb/track/sample" style={{ display: 'inline-block' }}>See the charts with a sample match</Link>
        </div>
        {items.length ? (
          <table className="list" style={{ marginTop: 14 }}>
            <thead><tr><th>Date</th><th>Match</th><th>Points</th><th /></tr></thead>
            <tbody>
              {items.map(m => {
                const n = m.sets.reduce((a, s) => a + s.events.filter(e => e.t === 'pt').length, 0);
                return (
                  <tr key={m.id}>
                    <td>{fmtDate(m.date)}</td>
                    <td>{m.ours} vs. {m.opp}{m.practice ? ' (practice)' : ''}</td>
                    <td>{n} in {m.sets.length} set{m.sets.length === 1 ? '' : 's'}</td>
                    <td style={{ whiteSpace: 'nowrap' }}>
                      <Link className="sec" style={{ display: 'inline-block' }} to={`/vb/track/${m.id}`}>Open</Link>
                      <DeleteBtn onYes={() => { deleteTrack(m.id); setItems(listTracks()); }} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        ) : <p className="note" style={{ marginTop: 12 }}>No matches tracked on this device yet.</p>}
      </section>
    </main>
  );
}

const cleanCode = (v: string) => v.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);

/** Start tracking linked to the scorebook laptop: type the code it shows. Team names, roster and lineups come from it. */
function LinkStart({ onGo }: { onGo: (m: TrackMatch) => void }) {
  const [code, setCode] = useState('');
  const [grade, setGrade] = useState(false);
  // A scorebook match with a link code on this same device (e.g. the practice match in another window).
  const here = listMatches().filter(v => v.linkCode && !v.match.done);
  const go = (c: string) => onGo({ id: newId(), created: Date.now(), date: today(), ours: '', opp: '', roster: [], gradePerfect: grade, sets: [], link: c });
  return (
    <div style={{ border: '2px solid var(--b)', borderRadius: 12, padding: '12px 14px', margin: '12px 0' }}>
      <h3 style={{ margin: 0 }}>Link to the scorebook</h3>
      <p className="note" style={{ margin: '4px 0 8px' }}>On the scorebook laptop, tap <b>📡 Tracker</b> and <b>Make a link code</b>. Type that code here. Both devices need internet (gym Wi-Fi or a phone hotspot) to pair.</p>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
        <input type="text" value={code} onChange={e => setCode(cleanCode(e.target.value))} placeholder="CODE" autoCapitalize="characters" aria-label="Link code"
          style={{ width: 170, minHeight: 52, font: '900 28px Archivo, sans-serif', letterSpacing: '.12em', textAlign: 'center', border: '2px solid var(--line)', borderRadius: 10 }} />
        <label className="chk" style={{ display: 'flex', gap: 8, alignItems: 'center' }}><input type="checkbox" checked={grade} onChange={e => setGrade(e.target.checked)} style={{ width: 22, height: 22 }} /> Grade perfect passes</label>
        <button type="button" className="pri" disabled={code.length !== 6} onClick={() => go(code)}>Link</button>
      </div>
      {here.length > 0 && (
        <div style={{ marginTop: 10 }}>
          <p className="note" style={{ margin: '0 0 6px' }}>Scorebook matches open on this device:</p>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            {here.map(v => <button type="button" key={v.id} className="sec" onClick={() => go(v.linkCode!)}>
              Link to {v.match.names.away} at {v.match.names.home}{v.practice ? ' (practice)' : ''} · {v.linkCode}</button>)}
          </div>
        </div>
      )}
    </div>
  );
}

function DeleteBtn({ onYes }: { onYes: () => void }) {
  const [ask, setAsk] = useState(false);
  return ask
    ? <><button type="button" className="sec" style={{ marginLeft: 6, color: '#b4233a' }} onClick={onYes}>Delete it</button><button type="button" className="sec" style={{ marginLeft: 6 }} onClick={() => setAsk(false)}>Keep</button></>
    : <button type="button" className="sec" style={{ marginLeft: 6 }} onClick={() => setAsk(true)}>Delete</button>;
}

function Setup({ onCancel, onCreate }: { onCancel: () => void; onCreate: (m: TrackMatch) => void }) {
  // Our team: teams typed on this device before, plus the scorebook's saved teams if this is the scorebook laptop.
  const known = [...listTrackTeams(), ...listOurTeams().map(t => ({ name: t.name, roster: t.roster }))].filter((t, i, a) => a.findIndex(x => x.name === t.name) === i);
  const [f, setF] = useState({ ours: known[0]?.name ?? '', opp: '', date: today(), roster: (known[0]?.roster ?? []).join(' '), grade: false });
  const [err, setErr] = useState('');
  const set = (p: Partial<typeof f>) => setF(x => ({ ...x, ...p }));
  const create = () => {
    const roster = parseSquad(f.roster);
    if (!f.ours.trim() || !f.opp.trim()) return setErr('Type both team names.');
    if (roster.length < 6) return setErr('Type at least six uniform numbers for our team.');
    rememberTrackTeam({ name: f.ours.trim(), roster });
    onCreate({ id: newId(), created: Date.now(), date: f.date, ours: f.ours.trim(), opp: f.opp.trim(), roster, gradePerfect: f.grade, sets: [] });
  };
  return (
    <main className="mx-auto max-w-4xl p-4">
      <section className="card">
        <h2>New tracked match</h2>
        <p className="lede">Players are uniform numbers only. The starting six for each set come next.</p>
        <div className="fg">
          <label className="f">Our team<input type="text" list="trk-teams" value={f.ours} onChange={e => { const t = known.find(k => k.name === e.target.value); set({ ours: e.target.value, ...(t ? { roster: t.roster.join(' ') } : {}) }); }} placeholder="e.g. Norup Hawks" />
            <datalist id="trk-teams">{known.map(t => <option key={t.name} value={t.name} />)}</datalist></label>
          <label className="f">Opponent<input type="text" value={f.opp} onChange={e => set({ opp: e.target.value })} placeholder="e.g. Anderson Eagles" /></label>
          <label className="f">Date<input type="date" value={f.date} onChange={e => set({ date: e.target.value })} /></label>
        </div>
        <label className="f" style={{ display: 'grid', marginTop: 10 }}>Our uniform numbers <small>every player who may play, separated by spaces</small>
          <input type="text" inputMode="numeric" value={f.roster} onChange={e => set({ roster: e.target.value })} placeholder="e.g. 2 3 4 7 8 10 12 15" /></label>
        <label className="chk" style={{ display: 'flex', gap: 10, alignItems: 'flex-start', marginTop: 14 }}>
          <input type="checkbox" checked={f.grade} onChange={e => set({ grade: e.target.checked })} style={{ width: 22, height: 22 }} />
          <span><b>Grade perfect passes</b><br /><small>Adds a green PERFECT button to the receiver's menu on serve receive. Every pass is still graded 0, 1 or good automatically; the 0–3 pass rating only counts matches with this on.</small></span>
        </label>
        {err && <p className="err">{err}</p>}
        <div className="actions"><button type="button" className="sec" onClick={onCancel}>Cancel</button><button type="button" className="pri" onClick={create}>Next: starting six</button></div>
      </section>
    </main>
  );
}

/* ------------------------------------------------------------------ lineup for a set */

function Lineup({ m, onStart, onCancel }: { m: TrackMatch; onStart: (lineup: string[], first: Team, roster: string[]) => void; onCancel?: () => void }) {
  const prev = m.sets[m.sets.length - 1];
  const [six, setSix] = useState<string[]>(prev ? [...prev.lineup] : ['', '', '', '', '', '']);
  const [first, setFirst] = useState<Team | null>(prev ? (prev.first === 'us' ? 'them' : 'us') : null);
  const [roster, setRoster] = useState(m.roster);
  const [more, setMore] = useState('');
  const ok = six.every(isJersey) && new Set(six).size === 6 && !!first;
  const next = six.findIndex(n => !n);
  const put = (n: string) => { const j = six.indexOf(n); const s = [...six]; if (j >= 0) s[j] = ''; else if (next >= 0) s[next] = n; setSix(s); };
  return (
    <main className="mx-auto max-w-4xl p-4">
      <section className="card">
        <h2>Set {m.sets.length + 1}: starting six</h2>
        <p className="lede">Our serving order I–VI, as on the lineup card (I serves first). Tap numbers below to fill the next box; tap again to take one out.</p>
        <div className="trk-six">
          {six.map((n, i) => (
            <label key={i}>{ROMAN_POS[i]}
              <input className={i === next ? 'next' : ''} inputMode="numeric" value={n} onChange={e => { const s = [...six]; s[i] = e.target.value.replace(/\D/g, '').slice(0, 2); setSix(s); }} />
            </label>
          ))}
        </div>
        <div className="trk-chiprow">
          {roster.map(n => <button type="button" key={n} className={six.includes(n) ? 'used' : ''} onClick={() => put(n)}>{n}</button>)}
          <input type="text" inputMode="numeric" value={more} onChange={e => setMore(e.target.value)} placeholder="+ numbers" style={{ width: 120, minHeight: 44, borderRadius: 10, border: '1px solid var(--line)', padding: '0 8px' }}
            onKeyDown={e => { if (e.key === 'Enter') { setRoster(parseSquad(`${roster.join(' ')} ${more}`)); setMore(''); } }}
            onBlur={() => { if (more.trim()) { setRoster(parseSquad(`${roster.join(' ')} ${more}`)); setMore(''); } }} />
        </div>
        <div className="f" style={{ marginTop: 10 }}>Who serves first?
          <div className="seg">{(['us', 'them'] as Team[]).map(t => <button type="button" key={t} className={first === t ? 'on home' : ''} onClick={() => setFirst(t)}>{t === 'us' ? m.ours : m.opp}</button>)}</div>
        </div>
        {six.some(n => n) && new Set(six.filter(Boolean)).size !== six.filter(Boolean).length && <p className="err">A number is in two boxes.</p>}
        <div className="actions">
          {onCancel && <button type="button" className="sec" onClick={onCancel}>Back</button>}
          <button type="button" className="pri" disabled={!ok} onClick={() => first && onStart(six, first, roster)}>Start set {m.sets.length + 1}</button>
        </div>
      </section>
    </main>
  );
}

/* ------------------------------------------------------------------ tracking */

function TrackView({ id }: { id: string }) {
  const navigate = useNavigate();
  const [m, setM] = useState<TrackMatch | null>(() => loadTrack(id));
  const [panel, setPanel] = useState<'' | 'log' | 'charts' | 'link'>('');
  const [lineup, setLineup] = useState(false);
  const [endAsk, setEndAsk] = useState(false);
  const [host, setHost] = useState<LinkState | null>(null);
  const [codeIn, setCodeIn] = useState('');
  const mref = useRef(m); mref.current = m;
  const rec = useMemo(() => (m && m.sets.length ? trackRecord(m) : null), [m]);
  const link = useTrackerLink(m?.link ?? null, rec, hs => {
    setHost(hs);
    const cur = mref.current;
    if (!cur) return;
    // One tracked match per scorebook match: a new link to a match tracked before continues that one.
    if (!cur.liveId && !cur.sets.length) {
      const before = listTracks().find(x => x.liveId === hs.matchId && x.id !== cur.id);
      if (before) { saveTrack({ ...before, link: cur.link }); deleteTrack(cur.id); navigate(`/vb/track/${before.id}`, { replace: true }); return; }
    }
    const a = applyHostState(cur, hs), b = applyBookPoints(a ?? cur, hs), next = b ?? a;
    if (next) { saveTrack(next); setM(next); }
  });
  if (!m) return <main className="mx-auto max-w-xl p-6"><p>That match isn't on this device. <Link to="/vb/track" className="underline">All tracked matches</Link></p></main>;
  // Linked: a scorebook penalty point waiting for this rally goes in right after it.
  const change = (x: TrackMatch) => { const y = (x.link && host ? applyBookPoints(x, host) : null) ?? x; saveTrack(y); setM(y); };
  const setLink = (code: string | undefined) => { const x = { ...m, link: code }; if (!code) delete x.link; change(x); setHost(null); setPanel(''); };
  const cur = m.sets[m.sets.length - 1];
  const linked = !!m.link;
  const live = linked && host?.cur && host.cur.set === m.sets.length - 1 ? host.cur : null;

  const linkPanel = panel === 'link' && (
    <aside className="trk-over" style={{ top: 60 }}>
      <h2>Scorebook link</h2>
      {linked ? <>
        <p>Code <b style={{ letterSpacing: '.1em' }}>{m.link}</b>: {link.status === 'connected' ? 'linked.' : link.status === 'error' ? link.error : 'connecting (needs internet)…'}</p>
        {link.got != null && <p>The scorebook has {link.got} of this match's tracked rallies; they're saved with the match when the scorekeeper saves it to the website.</p>}
        <p style={{ color: '#a9bbd2' }}>Linked, our six, the server and new sets come from the scorebook, and SUB is grayed out there.</p>
        <button type="button" onClick={() => setLink(undefined)}>Unlink</button>
      </> : <>
        <p>On the scorebook laptop, tap 📡 Tracker and Make a link code, then type it here. This match's rallies so far are sent to the scorebook too.</p>
        <input type="text" value={codeIn} onChange={e => setCodeIn(cleanCode(e.target.value))} placeholder="CODE" aria-label="Link code"
          style={{ width: 170, minHeight: 52, font: '900 28px Archivo, sans-serif', letterSpacing: '.12em', textAlign: 'center', borderRadius: 10, border: 0, marginRight: 10 }} />
        <button type="button" disabled={codeIn.length !== 6} onClick={() => setLink(codeIn)}>Link</button>
      </>}
    </aside>
  );

  // Linked but the scorebook hasn't started a set we can track (connecting, or lineup cards between sets).
  if (linked && (!cur || (host && !host.cur && !host.done && !(cur && !cur.done)))) {
    const n = host ? host.sets.findIndex(x => !x.done) + 1 || host.sets.length + 1 : 0;
    return (
      <main className="mx-auto max-w-4xl p-4">
        <section className="card">
          <h2>{link.status === 'connected' ? `Waiting for the scorebook to start set ${n}` : 'Connecting to the scorebook…'}</h2>
          <p className="lede">{link.status === 'error' ? link.error : link.status === 'connected'
            ? 'The lineup cards are being filled in on the scorebook laptop. The court opens here as soon as the set starts.'
            : `Code ${m.link}. Both devices need internet to pair.`}</p>
          <div className="actions" style={{ justifyContent: 'flex-start' }}>
            {m.sets.length > 0 && <button type="button" className="sec" onClick={() => setPanel('charts')}>Charts so far</button>}
            <button type="button" className="sec" onClick={() => setLink(undefined)}>Unlink{m.sets.length ? '' : ' and set up by hand'}</button>
          </div>
        </section>
        {panel === 'charts' && <div className="trk-full" style={{ position: 'fixed', inset: '52px 0 0 0' }}>
          <div className="trk-bar"><b>Charts</b><span style={{ flex: 1 }} /><button type="button" onClick={() => setPanel('')}>Back</button></div>
          <TrackCharts matches={[m]} /></div>}
      </main>
    );
  }
  if (!cur || (lineup && !linked)) {
    return <Lineup m={m} onCancel={cur ? () => setLineup(false) : undefined} onStart={(six, first, roster) => {
      const x: TrackMatch = structuredClone(m);
      if (x.sets.length) x.sets[x.sets.length - 1].done = true;
      const last = x.sets[x.sets.length - 1];
      x.sets.push({ lineup: six, first, events: [], done: false, ...(last?.flip ? { flip: true } : {}) });
      x.roster = roster;
      rememberTrackTeam({ name: x.ours, roster });
      change(x); setLineup(false); setEndAsk(false);
    }} />;
  }
  const st = replaySet(cur);
  const pts = cur.events.filter((e): e is TrackPoint => e.t === 'pt');
  const official = live ? live.score : null, same = official && official.us === st.score.us && official.them === st.score.them;
  // Behind the scorebook? Show the six and server for the next rally still to record here (Ben, 2026-12-08).
  const spot = live ? linkSpot(live, st.score) : null, behind = official ? official.us + official.them - st.score.us - st.score.them : 0;
  return (
    <div style={{ position: 'relative' }}>
      <TrackCourt m={m} onChange={change} ext={spot} toolbar={(buttons, status) => (
        <div className="trk-bar">
          <div className="trk-score"><small>Set {m.sets.length} · {m.ours} vs. {m.opp}{official ? ' · here' : ''}</small><b><i>US</i>{st.score.us}–{st.score.them}<i>OPP</i></b></div>
          {linked && (
            <div className={`trk-score trk-book ${!official ? '' : same ? 'ok' : 'lag'}`} title="The official score on the scorebook laptop">
              <small>{link.status === 'connected' ? (same ? 'Scorebook ✓ matches' : behind > 0 ? `Scorebook (${behind} ahead)` : official ? 'Scorebook (differs)' : 'Scorebook') : 'Scorebook: reconnecting…'}</small>
              <b>{official ? `${official.us}–${official.them}` : '–'}</b>
            </div>
          )}
          <div className="trk-status" aria-live="polite">{status}</div>
          {buttons}
          <button type="button" className={panel === 'log' ? 'on' : ''} onClick={() => setPanel(panel === 'log' ? '' : 'log')}>Log</button>
          <button type="button" onClick={() => setPanel('charts')}>Charts</button>
          <button type="button" className={panel === 'link' || (linked && link.status === 'connected') ? 'on' : ''} onClick={() => setPanel(panel === 'link' ? '' : 'link')}>📡 {linked ? 'Linked' : 'Link'}</button>
          {!linked && (endAsk
            ? <><button type="button" className="on" onClick={() => setLineup(true)}>End set {m.sets.length}: next set's six</button><button type="button" onClick={() => setEndAsk(false)}>Keep playing</button></>
            : <button type="button" onClick={() => setEndAsk(true)}>End set</button>)}
        </div>
      )} />
      {linkPanel}
      {panel === 'log' && (
        <aside className="trk-over" style={{ top: 60 }}>
          <h2>Set {m.sets.length} log</h2>
          <ol>{pts.length ? [...pts].reverse().map((p, i) => <li key={i}><b>{p.sc.us}–{p.sc.them}</b><span>{pointText(p)}</span></li>) : <li>Nothing recorded yet.</li>}</ol>
        </aside>
      )}
      {panel === 'charts' && (
        <div className="trk-full">
          <div className="trk-bar"><div className="trk-score"><small>{m.ours} vs. {m.opp} · {fmtDate(m.date)}</small><b>Charts</b></div><span style={{ flex: 1 }} /><button type="button" onClick={() => setPanel('')}>Back to the court</button></div>
          <TrackCharts matches={[m]} />
        </div>
      )}
    </div>
  );
}

function SampleView() {
  const [m] = useState(sampleTrack);
  return (
    <div className="trk-full" style={{ position: 'relative', height: 'calc(100vh - 52px)' }}>
      <div className="trk-bar"><div className="trk-score"><small>{m.ours} vs. {m.opp} (sample)</small><b>Charts</b></div><span style={{ flex: 1 }} /><Link to="/vb/track" className="rounded-lg border border-white/40 px-3 py-2 text-sm font-semibold">All tracked matches</Link></div>
      <TrackCharts matches={[m]} sample />
    </div>
  );
}
