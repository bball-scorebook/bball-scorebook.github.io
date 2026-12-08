import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import '../components/vb/vbapp.css';
import { VbSheet } from '../components/vb/VbSheet.tsx';
import { SharePanel } from '../components/SharePanel.tsx';
import { usePageIcon } from '../components/usePageIcon.ts';
import { useFullscreen } from '../components/useFullscreen.ts';
import { supabase } from '../data/client.ts';
import { listTeams, saveVbMatch, type TeamRecord } from '../data/editor.ts';
import { vbPageUrl } from '../data/vb.ts';
import { linkCode, linkState } from '../volleyball/link.ts';
import { useHostLink } from '../components/vb/useLink.ts';
import { vbScoresheetPdf, vbSheetFileName } from '../export/vbSheetPdf.ts';
import {
  LEAGUE_RULES, PENALTIES, ROMAN, SIDES, cap, checkSub, nextDelay, subText, deciding, firstTurnForPosition, isJersey, matchOverAfter, matchRecord, nextFirstServe, onCourt,
  other, playSet, setsWon, sides, target, type Match, type MatchEvent, type PenaltyCode, type Rules, type Side, type VbSet,
} from '../volleyball/match.ts';
import { deleteMatch, deleteOurTeam, listMatches, listOurTeams, loadMatch, newId, saveMatch, saveOurTeam, type VbLive } from '../volleyball/storage.ts';

const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const clock = () => new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
const byJersey = (a: string, b: string) => +a - +b || a.length - b.length;
const fmtDate = (v: string) => new Date(`${v}T12:00:00`).toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });
const blankSet = (lineup?: Record<Side, string[]>, first: Side | null = null): VbSet =>
  ({ lineup: lineup ?? { home: ['', '', '', '', '', ''], away: ['', '', '', '', '', ''] }, first, events: [], notes: [], started: false, done: false });
export const TEAM_COLORS: [string, string][] = [
  ['Navy', '#1e3a8a'], ['Royal blue', '#1f4fbf'], ['Light blue', '#4a90d9'], ['Teal', '#0f766e'], ['Green', '#15803d'], ['Forest green', '#14532d'],
  ['Red', '#c8102e'], ['Maroon', '#7a1f2b'], ['Orange', '#e8650c'], ['Gold', '#f2b705'], ['Purple', '#5b2a86'], ['Pink', '#db2777'], ['Black', '#18181b'], ['Gray', '#6b7280'],
];
const inkFor = (hex: string) => {
  const n = parseInt(hex.slice(1), 16), r = n >> 16, g = (n >> 8) & 255, b = n & 255;
  return 0.299 * r + 0.587 * g + 0.114 * b > 170 ? '#111' : '#fff';
};
/** CSS variables that colour each team's buttons and score. */
export const colorVars = (c?: Record<Side, string>) => (c ? {
  '--home': c.home, '--away': c.away, '--home-ink': inkFor(c.home), '--away-ink': inkFor(c.away),
} as React.CSSProperties : undefined);
function ColorPick({ value, onPick, label }: { value: string; onPick: (hex: string) => void; label: string }) {
  return (
    <div className="sw" role="radiogroup" aria-label={label}>
      {TEAM_COLORS.map(([name, hex]) => (
        <button type="button" key={hex} role="radio" aria-checked={value === hex} title={name} aria-label={name}
          className={value === hex ? 'on' : ''} style={{ background: hex, ['--k' as string]: inkFor(hex) }} onClick={() => onPick(hex)} />
      ))}
    </div>
  );
}
const parseSquad = (txt: string) => [...new Set(txt.split(/[\s,;]+/).filter(isJersey))].sort(byJersey);
/** Full squad for a side: our saved roster, or the opponent's numbers for this match. */
const squadOf = (v: VbLive, t: Side) => (t === v.match.our ? v.roster : v.oppRoster ?? []);
/** Every uniform number the scorebook knows for a side: squad list, lineup cards, lineups and subs. */
const knownOf = (v: VbLive, t: Side) => {
  const k = new Set<string>(squadOf(v, t));
  (v.plan ?? []).forEach(c => c?.[t]?.forEach(n => { if (isJersey(n)) k.add(n); }));
  v.match.sets.forEach(ss => {
    ss.lineup[t].forEach(n => { if (isJersey(n)) k.add(n); });
    ss.events.forEach(e => { if (e.t === 'sub' && e.team === t) k.add(e.inN); });
  });
  return [...k].sort(byJersey);
};
const blankCard = (): Record<Side, string[]> => ({ home: ['', '', '', '', '', ''], away: ['', '', '', '', '', ''] });
const cardOk = (c?: string[]) => !!c && c.every(isJersey) && new Set(c).size === 6;
/** Keep our saved team's numbers growing with every number seen for us. */
function rememberOurs(x: VbLive) {
  const ot = x.ourTeamId ? listOurTeams().find(o => o.id === x.ourTeamId) : undefined;
  if (!ot) return;
  const all = [...new Set([...ot.roster, ...knownOf(x, x.match.our)])].sort(byJersey);
  x.roster = all;
  if (all.join() !== ot.roster.join()) saveOurTeam({ ...ot, roster: all });
}
const teamLabel = (t: { name: string; school?: string; mascot?: string; label?: string }) =>
  [`${t.school ?? t.name} ${t.mascot ?? ''}`.trim(), t.label].filter(Boolean).join(' · ');
const lineupsIn = (s: VbSet) => SIDES.every(t => s.lineup[t].every(isJersey) && new Set(s.lineup[t]).size === 6);

function useFonts() {
  useEffect(() => {
    if (document.getElementById('vb-fonts')) return;
    const l = document.createElement('link');
    l.id = 'vb-fonts'; l.rel = 'stylesheet';
    l.href = 'https://fonts.googleapis.com/css2?family=Archivo:wght@400;600;800;900&family=Archivo+Narrow:wght@500;700&display=swap';
    document.head.appendChild(l);
  }, []);
}

export function VbLivePage() {
  const { id } = useParams();
  useFonts();
  usePageIcon('/favicon-vb.svg', 'Volleyball scoring');
  const fs = useFullscreen();
  return (
    <div className="vbapp">
      <header className="flex flex-wrap items-center gap-3 bg-[#1d3f9b] px-4 py-2.5 text-white">
        <Link to="/vb/live" className="text-lg font-black">Volleyball live scorebook</Link>
        <span className="flex-1" />
        {fs.supported && (
          <button type="button" onClick={fs.toggle} className="rounded-lg border border-white/40 px-3 py-1.5 text-sm font-semibold" title="Esc also leaves full screen">
            {fs.on ? '⤡ Exit full screen' : '⤢ Full screen'}
          </button>
        )}
        <Link to="/vb/track" className="rounded-lg border border-white/40 px-3 py-1.5 text-sm font-semibold">Action tracker</Link>
        <Link to="/scorekeeper" className="rounded-lg border border-white/40 px-3 py-1.5 text-sm font-semibold">Scorekeeper</Link>
      </header>
      {id ? <MatchView key={id} id={id} /> : <ListView />}
    </div>
  );
}

/* ------------------------------------------------------------------ list + setup */

function ListView() {
  const navigate = useNavigate();
  const [items, setItems] = useState(listMatches);
  const [saved, setSaved] = useState(listOurTeams);
  const [setup, setSetup] = useState(false);
  if (setup) return <Setup onCancel={() => setSetup(false)} onCreate={v => { saveMatch(v); navigate(`/vb/live/${v.id}`); }} />;
  const practice = () => {
    const v: VbLive = {
      id: newId(), created: Date.now(), date: today(), site: 'Practice gym', scorer: '', start: '', end: '', practice: true,
      roster: ['1', '2', '3', '4', '5', '7', '8', '10', '11', '12', '14', '15'], oppRoster: ['2', '4', '6', '9', '11', '13', '17', '21', '22'],
      // Ben, 2026-12-08: two complete teams, all three lineup cards, set 1 under way, and a tracker link code ready.
      plan: [0, 1, 2].map(() => ({ home: ['3', '7', '10', '12', '1', '5'], away: ['2', '6', '9', '11', '13', '21'] })),
      linkCode: linkCode(),
      match: { our: 'home', names: { home: 'Practice Owls', away: 'Practice Foxes' }, rules: { ...LEAGUE_RULES }, done: false, colors: { home: '#1f4fbf', away: '#e8650c' },
        sets: [{ ...blankSet({ home: ['3', '7', '10', '12', '1', '5'], away: ['2', '6', '9', '11', '13', '21'] }, 'home'), started: true }] },
    };
    saveMatch(v); navigate(`/vb/live/${v.id}`);
  };
  return (
    <main className="mx-auto max-w-4xl p-4">
      <section className="card">
        <h2>Matches on this laptop</h2>
        <p className="lede">Enter each side's starting six, say who serves first, then score with one button per rally. The sheet fills in above the buttons as you go.</p>
        <div className="actions" style={{ justifyContent: 'flex-start' }}>
          <button type="button" className="pri" onClick={() => setSetup(true)}>+ New match</button>
          <button type="button" className="sec" onClick={practice}>Practice match (sample teams, tracker code ready)</button>
        </div>
        {items.length ? (
          <table className="list" style={{ marginTop: 14 }}>
            <thead><tr><th>Date</th><th>Match</th><th>Status</th><th /></tr></thead>
            <tbody>
              {items.map(v => {
                const m = v.match, w = setsWon(m), i = m.sets.length - 1;
                return (
                  <tr key={v.id}>
                    <td>{fmtDate(v.date)}</td>
                    <td>{m.names.away} at {m.names.home}{v.practice && <span className="tag"> practice</span>}</td>
                    <td><span className="tag">{m.done ? `Final ${w.home}–${w.away}${v.submittedId ? ' · saved' : ''}` : m.sets[i].started ? `Set ${i + 1} in progress` : `Set ${i + 1} lineups`}</span></td>
                    <td>
                      <Link className="sec" style={{ display: 'inline-block', marginLeft: 6 }} to={`/vb/live/${v.id}`}>Open</Link>
                      <button type="button" className="sec" onClick={() => { if (window.confirm('Delete this match from this laptop?')) { deleteMatch(v.id); setItems(listMatches()); } }}>Delete</button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        ) : <p className="note" style={{ marginTop: 14 }}>No matches on this laptop yet.</p>}
        <p className="note">Matches stay on this laptop until you save them to the website at the end.</p>
      </section>
      <section className="card">
        <h3>Saved teams on this laptop</h3>
        <p className="note">Offered as "our team" on New match, with their uniform numbers and button color. Deleting one doesn't touch any match already scored or anything on the website.</p>
        {saved.length ? (
          <table className="list">
            <tbody>
              {saved.map(t => (
                <tr key={t.id}>
                  <td><span style={{ display: 'inline-block', width: 14, height: 14, borderRadius: 7, background: t.color ?? '#1f4fbf', marginRight: 8, verticalAlign: -2 }} />{teamLabel(t)}</td>
                  <td className="note">{t.roster.length ? `${t.roster.length} uniform numbers` : 'no numbers yet'}</td>
                  <td><button type="button" className="sec" onClick={() => { if (window.confirm(`Delete the saved team "${teamLabel(t)}" from this laptop?`)) { deleteOurTeam(t.id); setSaved(listOurTeams()); } }}>Delete</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : <p className="note">None yet. A team is saved when you start a new match with it.</p>}
      </section>
    </main>
  );
}

function Setup({ onCancel, onCreate }: { onCancel: () => void; onCreate: (v: VbLive) => void }) {
  const teams = listOurTeams();
  const t0 = teams[0];
  const [f, setF] = useState({ teamId: t0?.id ?? '', school: t0 ? (t0.school ?? t0.name) : '', mascot: t0?.mascot ?? '', label: t0?.label ?? '', side: 'home' as Side,
    oppSchool: '', oppMascot: '', colorUs: t0?.color ?? '#1f4fbf', colorThem: '#c8102e', date: today(), site: '', scorer: '', fmt: '3all', pts: 25, capPts: 28, dec: 15, capDec: 18, tos: 2, subs: 18 });
  const [err, setErr] = useState('');
  const set = (p: Partial<typeof f>) => setF(x => ({ ...x, ...p }));
  const create = () => {
    if (!f.school.trim() || !f.oppSchool.trim()) { setErr("Type both teams' school."); return; }
    const tid = f.teamId || newId();
    const prev = teams.find(t => t.id === tid);
    const ours = `${f.school.trim()} ${f.mascot.trim()}`.trim(), theirs = `${f.oppSchool.trim()} ${f.oppMascot.trim()}`.trim();
    saveOurTeam({ id: tid, name: ours, school: f.school.trim(), mascot: f.mascot.trim(), label: f.label.trim(), roster: prev?.roster ?? [], color: f.colorUs, ...(prev?.link ? { link: prev.link } : {}) });
    const rules: Rules = { bestOf: f.fmt === '3all' ? 3 : +f.fmt, all: f.fmt === '3all', pts: f.pts, capPts: f.capPts || 0, dec: f.dec, capDec: f.capDec || 0, tos: f.tos, subs: f.subs };
    const names = f.side === 'home' ? { home: ours, away: theirs } : { home: theirs, away: ours };
    onCreate({ id: newId(), created: Date.now(), date: f.date, site: f.site.trim(), scorer: f.scorer.trim(), start: '', end: '', roster: prev?.roster ?? [], oppRoster: [], ourTeamId: tid,
      plan: Array.from({ length: rules.bestOf }, blankCard),
      match: { our: f.side, names, rules, sets: [blankSet()], done: false,
        colors: f.side === 'home' ? { home: f.colorUs, away: f.colorThem } : { home: f.colorThem, away: f.colorUs } } });
  };
  const num = (k: 'pts' | 'capPts' | 'dec' | 'capDec' | 'tos' | 'subs', label: string, hint?: string) => (
    <label className="f">{label}{hint && <small>{hint}</small>}<input type="number" value={f[k] || ''} onChange={e => set({ [k]: +e.target.value } as Partial<typeof f>)} /></label>
  );
  return (
    <main className="mx-auto max-w-4xl p-4">
      <section className="card">
        <h2>New match</h2>
        <p className="lede">Choose the teams here. Uniform numbers come next, on the lineup cards.</p>
        <h3>Our team</h3>
        <div className="fg">
          <label className="f">Saved team
            <select value={f.teamId} onChange={e => { const t = teams.find(x => x.id === e.target.value); set({ teamId: t?.id ?? '', school: t ? (t.school ?? t.name) : '', mascot: t?.mascot ?? '', label: t?.label ?? '', colorUs: t?.color ?? f.colorUs }); }}>
              <option value="">+ New team</option>{teams.map(t => <option key={t.id} value={t.id}>{teamLabel(t)}</option>)}
            </select></label>
          <label className="f">School<input type="text" value={f.school} onChange={e => set({ school: e.target.value, teamId: '' })} placeholder="e.g. Norup" /></label>
          <label className="f">Mascot<input type="text" value={f.mascot} onChange={e => set({ mascot: e.target.value, teamId: '' })} placeholder="optional" /></label>
          <label className="f">Which team <small>for your saved list, e.g. 8th Grade Girls (optional)</small><input type="text" value={f.label} onChange={e => set({ label: e.target.value, teamId: '' })} /></label>
          <div className="f">Button color<ColorPick label="Our team's color" value={f.colorUs} onPick={c => set({ colorUs: c })} /></div>
          <div className="f">We are<div className="seg">{SIDES.map(t => <button type="button" key={t} className={f.side === t ? `on ${t}` : ''} onClick={() => set({ side: t })}>{t === 'home' ? 'Home' : 'Visitor'}</button>)}</div></div>
        </div>
        {!f.teamId && teams.length > 0 && f.school.trim() && <p className="note">This will be saved as a new team. To use a saved team as it is, pick it from Saved team.</p>}
        <h3>Opponent</h3>
        <div className="fg">
          <label className="f">School<input type="text" value={f.oppSchool} onChange={e => set({ oppSchool: e.target.value })} placeholder="e.g. Anderson" /></label>
          <label className="f">Mascot<input type="text" value={f.oppMascot} onChange={e => set({ oppMascot: e.target.value })} placeholder="optional" /></label>
          <div className="f">Button color<ColorPick label="Opponent's color" value={f.colorThem} onPick={c => set({ colorThem: c })} /></div>
        </div>
        {f.colorUs === f.colorThem && <p className="note">Both teams have the same color; pick a different one for one of them so the buttons are easy to tell apart.</p>}
        <h3>Match</h3>
        <div className="fg">
          <label className="f">Date<input type="date" value={f.date} onChange={e => set({ date: e.target.value })} /></label>
          <label className="f">Site<input type="text" value={f.site} onChange={e => set({ site: e.target.value })} /></label>
          <label className="f">Official scorekeeper<input type="text" value={f.scorer} onChange={e => set({ scorer: e.target.value })} /></label>
        </div>
        <details><summary className="note" style={{ cursor: 'pointer' }}>Format: all 3 sets, 25 / 25 / 15, capped at 28 / 28 / 18 (change)</summary>
          <div className="fg" style={{ marginTop: 10 }}>
            <label className="f">Format<select value={f.fmt} onChange={e => set({ fmt: e.target.value })}>
              {[['3all', '3 sets, always all 3'], ['3', 'Best of 3'], ['5', 'Best of 5'], ['1', 'One set']].map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
            {num('pts', 'Sets to')}{num('capPts', 'Capped at', 'blank = no cap')}{num('dec', 'Last set to')}{num('capDec', 'Last set capped at')}{num('tos', 'Time-outs per set')}{num('subs', 'Subs per set')}
          </div>
        </details>
        {err && <p className="err">{err}</p>}
        <div className="actions"><button type="button" className="sec" onClick={onCancel}>Cancel</button><button type="button" className="pri" onClick={create}>Continue to lineup cards</button></div>
      </section>
    </main>
  );
}

/* ------------------------------------------------------------------ one match */

type Modal =
  | { type: 'sub'; team: Side; pos: number | null; inN: string }
  | { type: 'pen'; team: Side | null; code: PenaltyCode | null; player: string }
  | { type: 'ooo'; step: 1 | 2; pending: { winner: Side; kind: 'n' | 'ace' | 'serr' } }
  | { type: 'lineup'; set: number; team: Side; nums: string[]; hint?: string }
  | { type: 'subfix'; set: number; ei: number; inN: string }
  | { type: 'illegal'; team: Side; pos: number; inN: string }
  | null;

function MatchView({ id }: { id: string }) {
  const [v, setV] = useState<VbLive | null>(() => loadMatch(id));
  const [viewSet, setViewSet] = useState<number | null>(null);
  const [modal, setModal] = useState<Modal>(null);
  const [err, setErr] = useState('');
  const [note, setNote] = useState('');
  // Action tracker link (Ben, 2026-12-08): the tracker gets lineups, subs, server and score; its rallies come back here.
  const [linkOpen, setLinkOpen] = useState(() => !!(v?.practice && v.linkCode && !v.match.sets.some(x => x.events.length)));
  const linkSt = useMemo(() => (v ? linkState(v) : null), [v]);
  const link = useHostLink(v?.linkCode ?? null, linkSt, d => setV(prev => {
    if (!prev) return prev;
    const n = structuredClone(prev); n.match.track = d; saveMatch(n); return n;
  }));
  if (!v) return <main className="mx-auto max-w-xl p-6"><p>That match isn't on this laptop. <Link to="/vb/live" className="underline">All matches</Link></p></main>;

  const update = (f: (x: VbLive) => void) => setV(prev => {
    const n = structuredClone(prev!);
    f(n);
    rememberOurs(n);
    saveMatch(n);
    return n;
  });
  const m = v.match, cur = m.sets.length - 1, s = m.sets[cur], [L, R] = sides(m);
  const meta = { date: v.date, site: v.site, start: v.start, end: v.end, scorer: v.scorer };

  const push = (e: MatchEvent) => update(x => { x.match.sets[x.match.sets.length - 1].events.push(e); if (!x.start) x.start = clock(); });
  const undo = () => {
    if (s.events.length) {
      update(x => {
        const ss = x.match.sets[x.match.sets.length - 1];
        ss.events.pop();
        // The scorebook's own illegal-sub comment goes with the event it explained.
        ss.notes = ss.notes.filter(n => !(n.at > ss.events.length && n.txt.startsWith('Illegal sub ')));
      });
      return;
    }
    if (cur > 0 && window.confirm(`Reopen set ${cur}? Set ${cur + 1} hasn't started; this removes it and puts set ${cur} back in play.`))
      update(x => { x.match.sets.pop(); x.match.sets[x.match.sets.length - 1].done = false; x.match.done = false; x.end = ''; });
  };
  const endSet = () => update(x => {
    const mm = x.match, i = mm.sets.length - 1;
    mm.sets[i].done = true;
    if (matchOverAfter(mm, i)) { mm.done = true; x.end = clock(); return; }
    const card = x.plan?.[i + 1];
    mm.sets.push(blankSet(card ? structuredClone(card) : undefined, nextFirstServe(mm, i)));
  });

  const top = (
    <div className="mx-auto flex max-w-[1500px] flex-wrap items-center gap-2 px-3 pt-3">
      <Link to="/vb/live" className="sec" style={{ padding: '6px 12px', minHeight: 0 }}>All matches</Link>
      <div className="seg">
        {m.sets.map((x, k) => {
          const d = x.started && x.first ? playSet(m, k) : null;
          return <button type="button" key={k} className={(viewSet ?? cur) === k ? 'on' : ''} onClick={() => setViewSet(k === cur ? null : k)}>
            Set {k + 1}{x.done && d ? ` · ${d.score[L]}–${d.score[R]}` : x.started ? ' · live' : ''}</button>;
        })}
      </div>
      <span className="flex-1" />
      <button type="button" className="sec" style={{ padding: '6px 12px', minHeight: 0 }} onClick={() => setLinkOpen(o => !o)}>
        📡 Tracker{v.linkCode ? (link.status === 'connected' ? ' · linked' : link.status === 'error' ? ' · problem' : ' · waiting') : ''}
      </button>
      <button type="button" className="sec" style={{ padding: '6px 12px', minHeight: 0 }} onClick={() => update(x => { x.match.swap = !x.match.swap; })}>⇄ Swap sides</button>
      {linkOpen && (
        <div className="card" style={{ flexBasis: '100%', margin: '6px 0 0' }}>
          <h3 style={{ margin: 0 }}>Action tracker link</h3>
          {v.linkCode ? (
            <>
              <p className="lede" style={{ margin: '6px 0' }}>On the tracker (iPad or touch screen), open <b>bball-scorebook.github.io/vb/track</b>, tap <b>Link to the scorebook</b> and type this code:</p>
              <p style={{ font: '900 44px/1 Archivo, sans-serif', letterSpacing: '.12em', margin: '6px 0' }}>{v.linkCode}</p>
              <p className="note" style={{ margin: '6px 0' }}>
                {link.status === 'connected' ? `Linked. ${link.pts != null ? `${link.pts} tracked rallies received; ` : ''}${v.practice ? 'practice matches stay on this laptop.' : 'they are saved with this match when you save it to the website.'}`
                  : link.status === 'error' ? link.error
                  : link.status === 'waiting' ? 'Waiting for the tracker to join…' : 'Opening the link (needs internet)…'}
                {m.track ? ` This match has ${m.track.sets.reduce((a, x) => a + x.events.filter(e => e.t === 'pt').length, 0)} tracked rallies.` : ''}
              </p>
              <button type="button" className="sec" onClick={() => update(x => { x.linkCode = undefined; })}>Stop linking</button>
            </>
          ) : (
            <>
              <p className="lede" style={{ margin: '6px 0' }}>The action tracker records kills, digs, passing and where the ball went. Linked, it takes its lineups, subs, server and score from this scorebook, and its rallies are saved with this match. Both devices need internet (Wi-Fi or a phone hotspot) to pair.</p>
              <button type="button" className="pri" onClick={() => update(x => { x.linkCode = linkCode(); })}>Make a link code</button>
            </>
          )}
        </div>
      )}
    </div>
  );

  // Lineups for a set that hasn't started
  if (!s.started && viewSet == null) {
    return <div style={colorVars(m.colors)}>{top}<Lineup v={v} update={update} err={err} setErr={setErr} /></div>;
  }

  const vi = viewSet ?? cur;
  const shown = m.sets[vi].started ? vi : cur - 1;
  const d = playSet(m, cur);
  const srv = d.serving, num = onCourt(d, srv)[d.ridx[srv]];
  const w = setsWon(m);
  const checkKey = `${cur}:${d.terms}:${num}`;
  const chk = v.serveCheck?.key === checkKey ? v.serveCheck : undefined;
  const record = (e: MatchEvent, keepOk = true) => update(x => {
    x.match.sets[x.match.sets.length - 1].events.push(e);
    if (!x.start) x.start = clock();
    x.serveCheck = keepOk ? { key: checkKey, status: 'ok' } : undefined;
  });
  const rally = (winner: Side, kind: 'n' | 'ace' | 'serr') => {
    if (chk?.status === 'other') { setModal({ type: 'ooo', step: 1, pending: { winner, kind } }); return; }
    record({ t: 'rally', winner, kind });
  };
  const openPlayerFix = (si: number) => (t: Side, p: number, k: number) => {
    const ss = m.sets[si];
    if (k === 0) { setModal({ type: 'lineup', set: si, team: t, nums: [...ss.lineup[t]] }); return; }
    let n = 0;
    const ei = ss.events.findIndex(e => e.t === 'sub' && e.team === t && e.pos === p && ++n === k);
    const e = ss.events[ei];
    if (e && e.t === 'sub') setModal({ type: 'subfix', set: si, ei, inN: e.inN });
  };

  let below: React.ReactNode;
  if (m.done) below = <Done v={v} update={update} />;
  else if (vi !== cur) below = <div className="viewing"><b>Viewing set {vi + 1} (finished).</b><button type="button" className="pri" onClick={() => setViewSet(null)}>Back to set {cur + 1}</button></div>;
  else {
    const dis = d.over;
    const side = (t: Side) => (
      <div className={`side ${t}`}>
        <button type="button" className="big" disabled={dis} onClick={() => rally(t, 'n')}>{m.names[t]}<span>point</span></button>
        <div className="two">
          <button type="button" className="btn" disabled={dis} onClick={() => {
            if (d.timeouts[t].length >= m.rules.tos && !window.confirm(`${m.names[t]} has used ${d.timeouts[t].length} of ${m.rules.tos} time-outs this set. Record another anyway?`)) return;
            push({ t: 'to', team: t });
          }}>Time-out<small>{Math.max(0, m.rules.tos - d.timeouts[t].length)} of {m.rules.tos} left</small></button>
          <button type="button" className="btn" disabled={dis} onClick={() => setModal({ type: 'sub', team: t, pos: null, inN: '' })}>Sub<small>{d.subs[t]} of {m.rules.subs} used</small></button>
        </div>
      </div>
    );
    const started = s.events.some(e => e.t === 'rally' || (e.t === 'pen' && PENALTIES[e.code].point));
    const pending = !chk && !modal && !d.over;
    below = (
      <>
        {pending ? (
          <ServeCheck m={m} srv={srv} num={num} d={d} L={L} R={R} first={d.rallies.length === 0}
            reverseTo={(() => { const e = s.events[s.events.length - 1], r = d.rallies[d.rallies.length - 1]; return e?.t === 'rally' && r && r.w !== r.srv ? r.srv : undefined; })()}
            onReverse={() => update(x => {
              const ev = x.match.sets[x.match.sets.length - 1].events, r = d.rallies[d.rallies.length - 1];
              ev[ev.length - 1] = { t: 'rally', winner: r.srv, kind: 'n' };
            })}
            onOk={() => update(x => { x.serveCheck = { key: checkKey, status: 'ok' }; })}
            onOther={() => update(x => { x.serveCheck = { key: checkKey, status: 'other' }; })} />
        ) : <div className="ctl">
          {side(L)}
          <div className="center">
            <div className="score">
              <div className={`n l ${L}${!d.over && srv === L ? ' srv' : ''}`}>{d.score[L]}</div>
              <div className="mid">Set {cur + 1}<br />to {target(m, cur)}{cap(m, cur) ? ` · cap ${cap(m, cur)}` : ''}<br />Sets {w[L]}–{w[R]}</div>
              <div className={`n r ${R}${!d.over && srv === R ? ' srv' : ''}`}>{d.score[R]}</div>
            </div>
            {!d.over && chk?.status === 'other' && (
              <div className="chk bad" role="alert">
                <b className="big2">Wrong server: #{num} should serve for {m.names[srv]}.</b>
                <span>Be ready to tell the referee as soon as this rally ends.</span>
                <span className="note" style={{ color: 'inherit' }}>Who is serving? (optional)</span>
                <div className="row2">{onCourt(d, srv).filter(n => n !== num).map(n => (
                  <button type="button" key={n} className={`chip${chk.actual === n ? ' on' : ''}`} onClick={() => update(x => { x.serveCheck = { key: checkKey, status: 'other', actual: chk.actual === n ? undefined : n }; })}>{n}</button>
                ))}</div>
                <button type="button" className="lnk" onClick={() => update(x => { x.serveCheck = { key: checkKey, status: 'ok' }; })}>Never mind: #{num} is serving</button>
              </div>
            )}
            {!d.over && chk?.status === 'ok' && <div className="srvl">{started ? 'Serving' : 'First serve'}: <b>{m.names[srv]} #{num}</b> ({ROMAN[d.ridx[srv]]})</div>}
            {d.over ? (
              <div className="banner">Set {cur + 1} goes to {m.names[d.winner!]}, {Math.max(d.score.home, d.score.away)}–{Math.min(d.score.home, d.score.away)}.<br /><small>Undo if the officials disagree.</small><br />
                <button type="button" onClick={endSet}>End set {cur + 1}</button></div>
            ) : (
              <div className="grid4">
                <button type="button" className="btn ace" onClick={() => rally(srv, 'ace')}>Ace<small>{m.names[srv]} #{num}</small></button>
                <button type="button" className="btn" onClick={() => rally(other(srv), 'serr')}>Unsuccessful serve<small>{m.names[srv]} #{num}</small></button>
                <button type="button" className="btn" onClick={() => setModal({ type: 'pen', team: null, code: null, player: '' })}>Penalty<small>card, delay…</small></button>
                <button type="button" className="btn undo" disabled={!s.events.length && cur === 0} onClick={undo}>Undo<small>{s.events.length ? 'last press' : cur > 0 ? `reopen set ${cur}` : 'nothing yet'}</small></button>
              </div>
            )}
            {d.over && s.events.length > 0 && <button type="button" className="btn undo" onClick={undo}>Undo<small>last press</small></button>}
          </div>
          {side(R)}
        </div>}
        <div className="cmt">
          <span>COMMENTS · set {cur + 1}</span>
          <input type="text" value={note} onChange={e => setNote(e.target.value)} maxLength={200} autoComplete="off"
            placeholder={`Use player numbers, not names; the score right now (${d.score[L]}-${d.score[R]}) is added`}
            onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); addNote(); } }} />
          <button type="button" className="pri" onClick={addNote}>Enter comment</button>
        </div>
        <p className="note" style={{ marginTop: 8 }}>Recorded something wrong? Tap a number in a PLAYER'S # box on the sheet to fix a lineup or a substitution. Nothing else is lost.</p>
        {s.notes.length > 0 && (
          <div className="cmtl">{s.notes.map((n, j) => <span key={j}>{n.txt} ({n.sc[L]}-{n.sc[R]})<button type="button" aria-label="Remove comment" onClick={() => update(x => { x.match.sets[x.match.sets.length - 1].notes.splice(j, 1); })}>×</button></span>)}</div>
        )}
      </>
    );
  }
  function addNote() {
    const t = note.trim();
    if (!t) return;
    update(x => { const ss = x.match.sets[x.match.sets.length - 1]; ss.notes.push({ txt: t.slice(0, 200), at: ss.events.length, sc: { ...playSet(x.match, x.match.sets.length - 1).score } }); });
    setNote('');
  }

  return (
    <div style={colorVars(m.colors)}>
      {top}
      <main className="mx-auto max-w-[1500px] px-3 pb-10 pt-3">
        {shown >= 0 && <VbSheet key={`${shown}-${!!m.swap}`} m={m} i={shown} meta={meta} live={!m.done && shown === cur} onPlayer={openPlayerFix(shown)} />}
        {below}
      </main>
      {modal?.type === 'sub' && <SubDialog m={m} cur={cur} v={v} modal={modal} setModal={setModal} onDone={e => { setModal(null); push(e); }} />}
      {modal?.type === 'illegal' && <IllegalSub m={m} cur={cur} modal={modal} setModal={setModal}
        onRefused={another => {
          const mo = modal, card = nextDelay(m, cur, mo.team), what = subText(m, cur, mo.team, mo.pos, mo.inN);
          const why = checkSub(m, cur, mo.team, mo.pos, mo.inN).why.join(', ');
          update(x => {
            const ss = x.match.sets[x.match.sets.length - 1];
            ss.events.push({ t: 'pen', team: mo.team, code: card, player: '' });
            ss.notes.push({ txt: `Illegal sub refused: ${what} (${why})`.slice(0, 200), at: ss.events.length, sc: { ...playSet(x.match, x.match.sets.length - 1).score } });
          });
          setModal(another ? { type: 'sub', team: mo.team, pos: mo.pos, inN: '' } : null);
        }}
        onAllowed={() => {
          const mo = modal, what = subText(m, cur, mo.team, mo.pos, mo.inN);
          const why = checkSub(m, cur, mo.team, mo.pos, mo.inN).why.join(', ');
          setModal(null);
          update(x => {
            const ss = x.match.sets[x.match.sets.length - 1];
            ss.events.push({ t: 'sub', team: mo.team, pos: mo.pos, inN: mo.inN });
            ss.notes.push({ txt: `Illegal sub allowed by referee: ${what} (${why})`.slice(0, 200), at: ss.events.length, sc: { ...playSet(x.match, x.match.sets.length - 1).score } });
          });
        }} />}
      {modal?.type === 'pen' && <PenDialog m={m} cur={cur} modal={modal} setModal={setModal} onDone={e => { setModal(null); push(e); }} />}
      {modal?.type === 'ooo' && (
        <div className="ov"><div className="dlg" role="alertdialog" aria-modal="true">
          {modal.step === 1 ? <>
            <h3>Confirm out-of-order server?</h3>
            <p style={{ fontWeight: 400 }}>{chk?.actual ? `#${chk.actual}` : 'A teammate'} served for {m.names[srv]} instead of #{num}.</p>
            <div className="actions" style={{ flexDirection: 'column', alignItems: 'stretch' }}>
              <button type="button" className="pri" style={{ background: '#c4162a' }} onClick={() => setModal({ ...modal, step: 2 })}>Confirm out-of-order server</button>
              <button type="button" className="sec" style={{ border: 0, textDecoration: 'underline', fontWeight: 500, fontSize: 14 }} onClick={() => { const pnd = modal.pending; setModal(null); record({ t: 'rally', winner: pnd.winner, kind: pnd.kind }); }}>Actually, #{num} served this point</button>
            </div>
          </> : <>
            <h3 style={{ color: '#c4162a' }}>Inform the referee</h3>
            <p style={{ fontWeight: 400 }}>{chk?.actual ? `#${chk.actual}` : 'A teammate'} served out of order for {m.names[srv]} (#{num} should have served). The rule: the point and the serve go to {m.names[other(srv)]}.</p>
            <div className="actions" style={{ flexDirection: 'column', alignItems: 'stretch' }}>
              <button type="button" className="pri" style={{ background: '#c4162a' }} onClick={() => {
                setModal(null);
                record({ t: 'rally', winner: other(srv), kind: 'rot', ...(chk?.actual ? { served: chk.actual } : {}) }, false);
              }}>Referee was notified: point to {m.names[other(srv)]}</button>
              {firstTurnForPosition(d, srv) ? (
                <button type="button" className="sec" onClick={() => {
                  const pnd = modal.pending, nums = [...m.sets[cur].lineup[srv]];
                  if (chk?.actual) {
                    const pos = d.ridx[srv], at = onCourt(d, srv).indexOf(chk.actual);
                    const startAt = nums.indexOf(chk.actual);
                    if (startAt >= 0) { nums[startAt] = nums[pos]; nums[pos] = chk.actual; } else if (at < 0) nums[pos] = chk.actual;
                  }
                  record({ t: 'rally', winner: pnd.winner, kind: pnd.kind });
                  setModal({ type: 'lineup', set: cur, team: srv, nums, hint: 'Scorekeeper error: the point stands as recorded. Enter the correct uniform numbers in serving order (I to VI) so the sheet shows who really served.' });
                }} style={{ fontSize: 14 }}>Scorekeeper error (the lineup was entered wrong)</button>
              ) : <p className="note">It can't be a lineup entry error: #{num}'s spot has already served this set.</p>}
              <button type="button" className="sec" onClick={() => setModal(null)}>Back</button>
            </div>
          </>}
        </div></div>
      )}
      {modal?.type === 'lineup' && <LineupFix m={m} modal={modal} setModal={setModal} onSave={(si, t, nums) => { setModal(null); update(x => { x.match.sets[si].lineup[t] = nums; }); }} />}
      {modal?.type === 'subfix' && (
        <div className="ov" onClick={e => { if (e.target === e.currentTarget) setModal(null); }}><div className="dlg" role="dialog" aria-modal="true">
          <h3>Fix this substitution</h3>
          <p>Uniform number of the player who went in</p>
          <input type="text" inputMode="numeric" maxLength={2} value={modal.inN} style={{ maxWidth: 140 }} onChange={e => setModal({ ...modal, inN: e.target.value.replace(/\D/g, '') })} />
          <div className="actions" style={{ justifyContent: 'space-between' }}>
            <button type="button" className="sec" onClick={() => { if (window.confirm('Remove this substitution from the sheet?')) { const mo = modal; setModal(null); update(x => { x.match.sets[mo.set].events.splice(mo.ei, 1); }); } }}>Remove this sub</button>
            <span style={{ display: 'flex', gap: 8 }}>
              <button type="button" className="sec" onClick={() => setModal(null)}>Cancel</button>
              <button type="button" className="pri" disabled={!isJersey(modal.inN)} onClick={() => { const mo = modal; setModal(null); update(x => { const e = x.match.sets[mo.set].events[mo.ei]; if (e && e.t === 'sub') e.inN = mo.inN; }); }}>Save</button>
            </span>
          </div>
        </div></div>
      )}
    </div>
  );
}

function Lineup({ v, update, err, setErr }: { v: VbLive; update: (f: (x: VbLive) => void) => void; err: string; setErr: (s: string) => void }) {
  const m = v.match, i = m.sets.length - 1, s = m.sets[i], [L, R] = sides(m);
  const nSets = m.rules.bestOf;
  const card = (k: number): Record<Side, string[]> => (k < i ? m.sets[k].lineup : k === i ? s.lineup : v.plan?.[k] ?? blankCard());
  const setCard = (k: number, t: Side, nums: string[]) => update(x => {
    x.plan = Array.from({ length: nSets }, (_, j) => x.plan?.[j] ?? blankCard());
    x.plan[k] = { ...x.plan[k], [t]: nums };
    if (k === i) x.match.sets[i].lineup[t] = [...nums];
  });
  const w = setsWon(m);
  let serve: React.ReactNode;
  const btns = <div className="seg">{[L, R].map(t => <button type="button" key={t} className={s.first === t ? `on ${t}` : ''} onClick={() => update(x => { x.match.sets[i].first = t; })}>{m.names[t]}</button>)}</div>;
  if (i > 0 && deciding(m, i)) {
    if (w.home !== w.away) {
      const lo: Side = w.home < w.away ? 'home' : 'away';
      serve = <><h3>{m.names[lo]} lost {i === 2 ? 'sets 1 and 2' : `sets 1 through ${i}`}, so they serve first in set {i + 1}.</h3>{btns}</>;
    } else if (!lineupsIn(s)) {
      serve = <><h3>Set {i + 1} is tied {w.home}–{w.away}: coin toss.</h3><p className="note">Fill in both set {i + 1} lineup cards, then record who won the toss.</p></>;
    } else {
      const tw = s.toss?.winner, ch = s.toss?.choice;
      serve = (
        <>
          <h3>Set {i + 1} is tied {w.home}–{w.away}. Who won the coin toss?</h3>
          <div className="seg">{[L, R].map(t => <button type="button" key={t} className={tw === t ? `on ${t}` : ''} onClick={() => update(x => { x.match.sets[i].toss = { winner: t, choice: null }; x.match.sets[i].first = null; })}>{m.names[t]}</button>)}</div>
          {tw && <>
            <h3 style={{ marginTop: 12 }}>{m.names[tw]} chose to</h3>
            <div className="seg">{(['serve', 'receive'] as const).map(c => <button type="button" key={c} className={ch === c ? `on ${tw}` : ''} onClick={() => update(x => { x.match.sets[i].toss = { winner: tw, choice: c }; x.match.sets[i].first = c === 'serve' ? tw : other(tw); })}>{c === 'serve' ? 'Serve' : 'Receive'}</button>)}</div>
            {s.first && <p className="note">{m.names[s.first]} serves first.</p>}
          </>}
        </>
      );
    }
  } else {
    serve = <><h3>{i === 0 ? 'Who serves first in set 1? (from the coin toss)' : `Who serves first in set ${i + 1}? Teams alternate, so it's ${m.names[other(m.sets[i - 1].first!)]}, who received first in set ${i}.`}</h3>{btns}</>;
  }
  const ready = lineupsIn(s) && !!s.first;
  const start = () => {
    for (const t of SIDES) if (!cardOk(s.lineup[t])) return setErr(`${m.names[t]}: set ${i + 1} needs six different uniform numbers.`);
    if (!s.first) return setErr(deciding(m, i) && i > 0 && w.home === w.away ? 'Record who won the coin toss and what they chose.' : 'Choose who serves first.');
    setErr('');
    update(x => { x.match.sets[i].started = true; });
  };
  return (
    <main className="mx-auto max-w-6xl p-3">
      <section className="card" style={{ maxWidth: 1200 }}>
        <h2>Lineup cards</h2>
        <p className="lede">Each team's starting six for every set, in serving order (I to VI). Set {i + 1} must be filled for both teams before it can start; later sets can be filled now or between sets.</p>
        <div className="cards">
          {Array.from({ length: nSets }, (_, k) => {
            const past = k < i, now = k === i, c = card(k);
            return (
              <div key={k} className={`lc${now ? ' now' : ''}${past ? ' past' : ''}`}>
                <div className="lch"><b>Set {k + 1}</b>{past ? <span>played (fix a number by tapping it on that set's sheet)</span> : now ? <span>next up</span> : null}</div>
                <div className="lcg">
                  {[L, R].map(t => {
                    const nums = c[t], bad = nums.some(n => n) && !cardOk(nums);
                    return (
                      <div key={t} className={`lct ${t}`}>
                        <div className="lcn">{m.names[t]}<small>{t === 'home' ? 'Home' : 'Visitor'}{t === m.our ? ' · our team' : ''}</small></div>
                        <div className="slots">{ROMAN.map((r, p) => (
                          <label key={r}>{r}<input type="text" inputMode="numeric" maxLength={2} value={nums[p]} disabled={past} aria-label={`Set ${k + 1} ${m.names[t]} server ${r}`}
                            onChange={e => { const n2 = [...nums]; n2[p] = e.target.value.replace(/\D/g, '').slice(0, 2); setCard(k, t, n2); }} /></label>
                        ))}</div>
                        {!past && k > 0 && <button type="button" className="lnk2" onClick={() => setCard(k, t, [...card(k - 1)[t]])}>Same as set {k}</button>}
                        {bad && <div className="warn bad" style={{ marginTop: 6 }}>Six different uniform numbers.</div>}
                      </div>
                    );
                  })}
                </div>
                {now && <div className="lcs">{serve}</div>}
              </div>
            );
          })}
        </div>
        {err && <p className="err">{err}</p>}
        <div className="actions">
          {i > 0 && !s.events.length && <button type="button" className="sec" onClick={() => update(x => { x.match.sets.pop(); x.match.sets[x.match.sets.length - 1].done = false; })}>Back to set {i}</button>}
          <button type="button" className="pri" disabled={!ready} onClick={start}>Start set {i + 1}</button>
        </div>
        <h3 style={{ marginTop: 22 }}>Known uniform numbers</h3>
        <p className="note">Everyone the scorebook knows, from the lineup cards, subs and anything added here. These are the choices when a sub comes in. Add a whole roster before the match if you have it.</p>
        <div className="lu">
          {[L, R].map(t => (
            <section key={t} className={`lp ${t}`}>
              <h3>{m.names[t]}<small>{t === m.our ? 'our team · saved for next time' : 'this match'}</small></h3>
              <div className="chips">{knownOf(v, t).map(n => <span key={n} className="chip on" style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>{n}</span>)}</div>
              <AddNumbers onAdd={nums => update(x => { if (t === x.match.our) x.roster = [...new Set([...x.roster, ...nums])].sort(byJersey); else x.oppRoster = [...new Set([...(x.oppRoster ?? []), ...nums])].sort(byJersey); })} />
              <div className="note" style={{ marginTop: 8 }}>Button color</div>
              <ColorPick label={`${m.names[t]} color`} value={m.colors?.[t] ?? (t === 'home' ? '#1f4fbf' : '#b4233a')} onPick={c => update(x => {
                x.match.colors = { home: x.match.colors?.home ?? '#1f4fbf', away: x.match.colors?.away ?? '#b4233a', [t]: c };
                if (t === x.match.our && x.ourTeamId) { const ot = listOurTeams().find(o => o.id === x.ourTeamId); if (ot) saveOurTeam({ ...ot, color: c }); }
              })} />
            </section>
          ))}
        </div>
      </section>
    </main>
  );
}

function AddNumbers({ onAdd }: { onAdd: (nums: string[]) => void }) {
  const [txt, setTxt] = useState('');
  const add = () => { const nums = parseSquad(txt); if (nums.length) onAdd(nums); setTxt(''); };
  return (
    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
      <input type="text" inputMode="numeric" value={txt} onChange={e => setTxt(e.target.value)} placeholder="Add numbers, e.g. 4 17 22" style={{ flex: 1, minWidth: 160 }}
        onKeyDown={e => { if (e.key === 'Enter') add(); }} />
      <button type="button" className="sec" style={{ minHeight: 44 }} onClick={add}>Add</button>
    </div>
  );
}

/** The serve-order question, in place of the scoring buttons so the sheet and score stay in view. */
function ServeCheck({ m, srv, num, d, L, R, first, onOk, onOther, reverseTo, onReverse }: {
  m: Match; srv: Side; num: string; d: ReturnType<typeof playSet>; L: Side; R: Side; first: boolean; onOk: () => void; onOther: () => void;
  reverseTo?: Side; onReverse: () => void;
}) {
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (e.key === 'Escape' || (e.key === 'Enter' && tag !== 'BUTTON')) { e.preventDefault(); onOk(); }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [onOk]);
  const team = (t: Side) => (
    <div className={`scs ${t}${t === srv ? ' on' : ''}`}><span>{m.names[t]}</span><b>{d.score[t]}</b>{t === srv && <em>serving</em>}</div>
  );
  return (
    <div className="srvchk" role="alertdialog" aria-labelledby="srvchk-t">
      {team(L)}
      <div className={`mid ${srv}`}>
        <p className="sc">{first ? 'First serve of the set' : 'Change of serve'} · {d.score[srv]} serving {d.score[other(srv)]}</p>
        <h3 id="srvchk-t">#{num} set to serve</h3>
        <button type="button" className="ok" autoFocus onClick={onOk}>#{num} is set to serve</button>
        <div className="row2">
          <button type="button" className="lnk" onClick={onOther}>Other teammate is set to serve</button>
          <button type="button" className="lnk" onClick={onOk} title={`Same as confirming #${num}`}>Cancel</button>
        </div>
        <p className="note">Enter confirms · Cancel or Esc also counts as #{num} serving</p>
        {reverseTo && (
          <button type="button" className="rev" onClick={onReverse}>
            Oops: call reversed, {m.names[reverseTo]} gets that point
          </button>
        )}
      </div>
      {team(R)}
    </div>
  );
}

function LineupFix({ m, modal, setModal, onSave }: { m: Match; modal: Extract<Modal, { type: 'lineup' }>; setModal: (x: Modal) => void; onSave: (si: number, t: Side, nums: string[]) => void }) {
  const ok = modal.nums.every(isJersey) && new Set(modal.nums).size === 6;
  const changed = modal.nums.join() !== m.sets[modal.set].lineup[modal.team].join();
  return (
    <div className="ov" onClick={e => { if (e.target === e.currentTarget) setModal(null); }}>
      <div className="dlg" role="dialog" aria-modal="true">
        <h3>Fix {m.names[modal.team]}'s set {modal.set + 1} lineup</h3>
        {modal.hint && <div className="warn">{modal.hint}</div>}
        <p>Starting six, in serving order</p>
        <div className="slots">{ROMAN.map((r, p) => (
          <label key={r}>{r}<input type="text" inputMode="numeric" maxLength={2} value={modal.nums[p]} aria-label={`Server ${r}`}
            onChange={e => { const nums = [...modal.nums]; nums[p] = e.target.value.replace(/\D/g, ''); setModal({ ...modal, nums }); }} /></label>
        ))}</div>
        <p className="note" style={{ fontWeight: 400 }}>Every point, sub and time-out already recorded stays; the sheet re-draws with the corrected numbers.</p>
        {!ok && <div className="warn bad">Six different uniform numbers (1 or 2 digits).</div>}
        <div className="actions"><button type="button" className="sec" onClick={() => setModal(null)}>Cancel</button>
          <button type="button" className="pri" disabled={!ok || !changed} onClick={() => onSave(modal.set, modal.team, modal.nums)}>Save lineup</button></div>
      </div>
    </div>
  );
}

function SubDialog({ m, cur, v, modal, setModal, onDone }: { m: Match; cur: number; v: VbLive; modal: Extract<Modal, { type: 'sub' }>; setModal: (x: Modal) => void; onDone: (e: MatchEvent) => void }) {
  const d = playSet(m, cur), t = modal.team, court = onCourt(d, t);
  const bench = knownOf(v, t).filter(n => !court.includes(n));
  const check = modal.pos != null && modal.inN ? checkSub(m, cur, t, modal.pos, modal.inN) : null;
  const ok = modal.pos != null && !!check && !check.block;
  const bad = ok && check!.illegal.length > 0;
  // An illegal sub goes through the red alert instead of straight onto the sheet.
  const go = () => {
    if (!ok) return;
    if (bad) setModal({ type: 'illegal', team: t, pos: modal.pos!, inN: modal.inN });
    else onDone({ t: 'sub', team: t, pos: modal.pos!, inN: modal.inN });
  };
  return (
    <div className="ov" onClick={e => { if (e.target === e.currentTarget) setModal(null); }}>
      <div className="dlg" role="dialog" aria-modal="true">
        <h3>{m.names[t]} substitution</h3>
        <p>Who is coming out?</p>
        <div className="pos">{court.map((n, p) => <button type="button" key={p} className={modal.pos === p ? 'on' : ''} onClick={() => setModal({ ...modal, pos: p })}><small>{ROMAN[p]}</small>#{n}</button>)}</div>
        <p>Who is going in? <span className="note">(a number the scorebook hasn't seen yet: type it below)</span></p>
        {bench.length > 0 && <div className="chips">{bench.map(n => <button type="button" key={n} className={`chip${modal.inN === n ? ' on' : ''}`} onClick={() => setModal({ ...modal, inN: n })}>{n}</button>)}</div>}
        <input type="text" inputMode="numeric" maxLength={2} placeholder="Uniform #" value={modal.inN} style={{ maxWidth: 140 }}
          onChange={e => setModal({ ...modal, inN: e.target.value.replace(/\D/g, '') })}
          onKeyDown={e => { if (e.key === 'Enter') go(); }} />
        {check?.block && <div className="warn bad">{check.block}</div>}
        {bad && check!.illegal.map(x => <div key={x} className="warn bad">Illegal: {x}</div>)}
        <div className="actions"><button type="button" className="sec" onClick={() => setModal(null)}>Cancel</button>
          <button type="button" className="pri" disabled={!ok} style={bad ? { background: '#c4162a' } : undefined} onClick={go}>Record sub</button></div>
      </div>
    </div>
  );
}

/** The red alert for an illegal substitution: it stays until the scorer picks what the referee did. */
function IllegalSub({ m, cur, modal, setModal, onRefused, onAllowed }: {
  m: Match; cur: number; modal: Extract<Modal, { type: 'illegal' }>; setModal: (x: Modal) => void;
  onRefused: (another: boolean) => void; onAllowed: () => void;
}) {
  const { team: t, pos, inN } = modal, chk = checkSub(m, cur, t, pos, inN), card = nextDelay(m, cur, t);
  const cardTxt = card === 'DY' ? 'delay warning (yellow)' : 'delay penalty (red)';
  const big = { flexDirection: 'column', alignItems: 'stretch' } as const;
  return (
    <div className="ov"><div className="dlg" role="alertdialog" aria-modal="true">
      <h3 style={{ color: '#c4162a' }}>Illegal substitution: inform the referee</h3>
      <p style={{ fontWeight: 400 }}>{m.names[t]}: {subText(m, cur, t, pos, inN)}.</p>
      {chk.illegal.map(x => <div key={x} className="warn bad">{x}</div>)}
      <p style={{ fontWeight: 400, marginTop: 10 }}>What did the referee do?</p>
      {card === 'DR' && <div className="warn">{m.names[t]} already has a delay warning this set, so a refused sub is a delay penalty: point{playSet(m, cur).serving === t ? ' and serve' : ''} to {m.names[other(t)]}.</div>}
      <div className="actions" style={big}>
        <button type="button" className="pri" style={{ background: '#c4162a' }} onClick={() => onRefused(true)}>Refused, {cardTxt}: choose another player</button>
        <button type="button" className="pri" style={{ background: '#c4162a' }} onClick={() => onRefused(false)}>Refused, {cardTxt}: no sub</button>
        <button type="button" className="sec" onClick={onAllowed}>Referee allowed it: record the sub (noted in comments)</button>
        <button type="button" className="sec" style={{ border: 0, textDecoration: 'underline', fontWeight: 500, fontSize: 14 }} onClick={() => setModal({ type: 'sub', team: t, pos, inN })}>Cancel: I entered it wrong</button>
      </div>
    </div></div>
  );
}

function PenDialog({ m, cur, modal, setModal, onDone }: { m: Match; cur: number; modal: Extract<Modal, { type: 'pen' }>; setModal: (x: Modal) => void; onDone: (e: MatchEvent) => void }) {
  const d = playSet(m, cur), [L, R] = sides(m);
  const prior: { k: number; e: Extract<MatchEvent, { t: 'pen' }> }[] = [];
  m.sets.forEach((s, k) => s.events.forEach(e => { if (e.t === 'pen' && e.team === modal.team) prior.push({ k, e }); }));
  const delays = prior.filter(x => x.k === cur && (x.e.code === 'DY' || x.e.code === 'DR')).length; // delays count per set (NFHS)
  const court = modal.team ? onCourt(d, modal.team) : [];
  return (
    <div className="ov" onClick={e => { if (e.target === e.currentTarget) setModal(null); }}>
      <div className="dlg" role="dialog" aria-modal="true">
        <h3>Penalty</h3>
        <p>Against which team?</p>
        <div className="seg">{[L, R].map(t => <button type="button" key={t} className={modal.team === t ? `on ${t}` : ''} onClick={() => setModal({ ...modal, team: t, player: '' })}>{m.names[t]}</button>)}</div>
        {modal.team && <>
          <p>What was called?</p>
          <div className="pens">{(Object.keys(PENALTIES) as PenaltyCode[]).map(c => (
            <button type="button" key={c} className={modal.code === c ? 'on' : ''} onClick={() => setModal({ ...modal, code: c })}>
              {PENALTIES[c].label}{((c === 'DY' && !delays) || (c === 'DR' && delays > 0)) && <span className="sug">{delays ? 'later delay' : '1st delay'}</span>}
              <small>{PENALTIES[c].point ? 'Point to the opponent' : 'No point'}</small>
            </button>))}</div>
          {prior.length > 0 && <div className="hist">Already this match: {prior.map(x => `${PENALTIES[x.e.code].label}${x.e.player ? ` ${x.e.player === 'coach' ? 'coach' : '#' + x.e.player}` : ''} (set ${x.k + 1})`).join(' · ')}</div>}
          <p>Player <span className="note">(optional)</span></p>
          <div className="chips">
            {court.map(n => <button type="button" key={n} className={`chip${modal.player === n ? ' on' : ''}`} onClick={() => setModal({ ...modal, player: modal.player === n ? '' : n })}>{n}</button>)}
            <button type="button" className={`chip${modal.player === 'coach' ? ' on' : ''}`} onClick={() => setModal({ ...modal, player: modal.player === 'coach' ? '' : 'coach' })}>Coach</button>
          </div>
          <input type="text" inputMode="numeric" maxLength={2} placeholder="Bench #" style={{ maxWidth: 140 }}
            value={modal.player && modal.player !== 'coach' && !court.includes(modal.player) ? modal.player : ''}
            onChange={e => setModal({ ...modal, player: e.target.value.replace(/\D/g, '') })} />
        </>}
        {modal.team && modal.code && PENALTIES[modal.code].point && <div className="warn">{m.names[other(modal.team)]} gets the point{d.serving === modal.team ? ' and the serve' : ''}.</div>}
        <div className="actions"><button type="button" className="sec" onClick={() => setModal(null)}>Cancel</button>
          <button type="button" className="pri" disabled={!modal.team || !modal.code} onClick={() => onDone({ t: 'pen', team: modal.team!, code: modal.code!, player: modal.player })}>Record</button></div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ end of match: PDF + save */

function Done({ v, update }: { v: VbLive; update: (f: (x: VbLive) => void) => void }) {
  const m = v.match, [L, R] = sides(m), w = setsWon(m), win: Side = w.home > w.away ? 'home' : 'away';
  const [busy, setBusy] = useState(false);
  return (
    <>
      <div className="viewing">
        <div>
          <h3 style={{ margin: 0 }}>{m.names[win]} win {Math.max(w.home, w.away)}–{Math.min(w.home, w.away)}</h3>
          <div className="note">{m.sets.map((_, k) => { const d = playSet(m, k); return `${d.score[L]}–${d.score[R]}`; }).join(', ')} · use the set tabs to check each sheet</div>
        </div>
        <span style={{ flex: 1 }} />
        <button type="button" className="sec" onClick={() => update(x => { x.match.done = false; x.end = ''; x.match.sets[x.match.sets.length - 1].done = false; })}>Reopen last set</button>
        <button type="button" className="pri" disabled={busy} onClick={async () => {
          setBusy(true);
          try { (await vbScoresheetPdf(m, { date: v.date, site: v.site, start: v.start, end: v.end, scorer: v.scorer })).save(vbSheetFileName(m, v.date)); } finally { setBusy(false); }
        }}>{busy ? 'Making the PDF…' : '⬇ Scoresheets (PDF)'}</button>
      </div>
      <SavePanel v={v} update={update} />
    </>
  );
}

function SavePanel({ v, update }: { v: VbLive; update: (f: (x: VbLive) => void) => void }) {
  const [signedIn, setSignedIn] = useState<boolean | undefined>(undefined);
  const [teams, setTeams] = useState<TeamRecord[] | null>(null);
  const [teamId, setTeamId] = useState('');
  const [seasonId, setSeasonId] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const link = listOurTeams().find(t => t.id === v.ourTeamId)?.link;

  useEffect(() => {
    if (!supabase || v.practice) { setSignedIn(false); return; }
    supabase.auth.getSession().then(async ({ data }) => {
      setSignedIn(!!data.session);
      if (!data.session) return;
      try {
        const list = (await listTeams()).filter(t => t.sport === 'volleyball');
        setTeams(list);
        const t = list.find(x => x.id === link?.teamId) ?? list[0];
        setTeamId(t?.id ?? '');
        setSeasonId((t?.seasons.find(s => s.id === link?.seasonId) ?? t?.seasons[t.seasons.length - 1])?.id ?? '');
      } catch (e) { setMsg(e instanceof Error ? e.message : 'Could not load teams.'); }
    });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  if (v.practice) return <p className="note" style={{ marginTop: 12 }}>Practice matches stay on this laptop.</p>;
  const m = v.match, w = setsWon(m), team = teams?.find(t => t.id === teamId);
  return (
    <section className="card" style={{ marginTop: 14, maxWidth: 'none' }}>
      <h3>Save to the website</h3>
      {signedIn === false && <p className="note">Sign in on the <Link to="/scorekeeper" className="underline">Scorekeeper page</Link> first, then come back to this match.</p>}
      {signedIn && teams && teams.length === 0 && <p className="note">No volleyball team on the website yet. Add one on the <Link to="/scorekeeper" className="underline">Scorekeeper page</Link> (choose Volleyball), then come back.</p>}
      {signedIn && teams && teams.length > 0 && (
        <div className="fg" style={{ alignItems: 'end' }}>
          <label className="f">Team<select value={teamId} onChange={e => { const t = teams.find(x => x.id === e.target.value); setTeamId(e.target.value); setSeasonId(t?.seasons[t.seasons.length - 1]?.id ?? ''); }}>
            {teams.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}</select></label>
          <label className="f">Season<select value={seasonId} onChange={e => setSeasonId(e.target.value)}>{team?.seasons.map(s => <option key={s.id} value={s.id}>{s.label}</option>)}</select></label>
          <button type="button" className="pri" disabled={!seasonId || busy} onClick={async () => {
            setBusy(true); setMsg('');
            try {
              const id = await saveVbMatch(seasonId, {
                date: v.date, opponent: m.names[other(m.our)], site: m.our, setsWon: w[m.our], setsLost: w[other(m.our)], finished: m.done,
                record: matchRecord(m, { start: v.start, end: v.end, scorer: v.scorer, site: v.site }),
              }, v.submittedId);
              update(x => { x.submittedId = id; });
              const ot = listOurTeams().find(t => t.id === v.ourTeamId);
              if (ot) saveOurTeam({ ...ot, link: { teamId, seasonId } });
              setMsg(v.submittedId ? 'Updated on the website.' : 'Saved to the website.');
            } catch (e) { setMsg(e instanceof Error ? e.message : 'Saving failed.'); } finally { setBusy(false); }
          }}>{v.submittedId ? 'Update the saved match' : 'Save match'}</button>
        </div>
      )}
      {msg && <p className="note" role="status">{msg}</p>}
      {v.submittedId && <div style={{ marginTop: 12 }}><SharePanel url={vbPageUrl(v.submittedId)} title="Match page for the visiting coach" note="Scan with a phone: score, team stats, both box scores (numbers only) and the scoresheet PDF." /></div>}
      <p className="note">Saved: jersey numbers, the button record and your comments (numbers only, never names).</p>
    </section>
  );
}
