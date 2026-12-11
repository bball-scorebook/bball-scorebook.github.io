import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { startPastGame } from './PastGamePage.tsx';
import type { Session } from '@supabase/supabase-js';
import { supabase } from '../data/client.ts';
import {
  addSeason, deleteGame, deleteTeam, deleteVbMatch, isEditor, listTeams, saveGame, saveLinks, saveTeam, signIn, signOut, type TeamRecord,
} from '../data/editor.ts';
import { draftFromGame, draftToGame, type Draft } from '../scan/draft.ts';
import { GameEditor } from '../components/keeper/GameEditor.tsx';
import { TeamSettings, type TeamForm } from '../components/keeper/TeamSettings.tsx';
import { shortDate } from '../components/format.ts';
import { linkOurTeam, loadGame, loadOurTeam, saveGame as saveLive } from '../live/storage.ts';
import { SharePanel } from '../components/SharePanel.tsx';
import { gamePageUrl } from '../data/games.ts';
import { deleteBackup } from '../data/backup.ts';
import { vbPageUrl } from '../data/vb.ts';
import { toDraft } from '../live/game.ts';

function Shell({ children, onSignOut }: { children: React.ReactNode; onSignOut?: () => void }) {
  return (
    <main className="mx-auto max-w-3xl px-3 pb-24 pt-6 sm:px-6">
      <div className="mb-5 flex items-center justify-between">
        <div>
          <Link to="/" className="text-sm font-medium text-zinc-500 hover:text-zinc-800">Scorebook</Link>
          <h1 className="text-2xl font-bold tracking-tight">Scorekeeper</h1>
        </div>
        <div className="flex items-center gap-4">
          <Link to="/live" className="text-sm font-semibold text-accent underline">Basketball scoring</Link>
          <Link to="/vb/live" className="text-sm font-semibold text-accent underline">Volleyball scoring</Link>
          {onSignOut && <button type="button" onClick={onSignOut} className="text-sm font-semibold text-zinc-600 hover:text-zinc-900">Sign out</button>}
        </div>
      </div>
      {children}
    </main>
  );
}

function SignIn() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="max-w-sm space-y-3 rounded-xl border border-zinc-200 bg-white p-4"
      onSubmit={async e => {
        e.preventDefault(); setBusy(true); setError('');
        try { await signIn(email, password); } catch (err) { setError(err instanceof Error ? err.message : 'Sign-in failed.'); } finally { setBusy(false); }
      }}
    >
      <p className="text-sm text-zinc-600">Sign in with your scorekeeper account.</p>
      <label className="block text-sm"><span className="mb-1 block text-zinc-600">Email</span>
        <input type="email" autoComplete="username" required value={email} onChange={e => setEmail(e.target.value)} className="w-full rounded-md border border-zinc-300 px-2 py-1.5" /></label>
      <label className="block text-sm"><span className="mb-1 block text-zinc-600">Password</span>
        <input type="password" autoComplete="current-password" required value={password} onChange={e => setPassword(e.target.value)} className="w-full rounded-md border border-zinc-300 px-2 py-1.5" /></label>
      {error && <p role="alert" className="text-sm text-red-800">{error}</p>}
      <button type="submit" disabled={busy} className="w-full rounded-lg bg-zinc-900 py-2 font-semibold text-white disabled:opacity-50">{busy ? 'Signing in…' : 'Sign in'}</button>
    </form>
  );
}

type View =
  | { kind: 'home' }
  | { kind: 'team'; form: TeamForm }
  | { kind: 'game'; seasonId: string; gameId?: string; draft: Draft };

function Dashboard({ liveId }: { liveId?: string }) {
  const navigate = useNavigate();
  const live = liveId ? loadGame(liveId) : null;
  const [teams, setTeams] = useState<TeamRecord[] | null>(null);
  const [teamId, setTeamId] = useState<string>('');
  const [seasonId, setSeasonId] = useState<string>('');
  const [view, setView] = useState<View>({ kind: 'home' });
  const [error, setError] = useState('');
  const [newSeason, setNewSeason] = useState('');
  const [flash, setFlash] = useState('');
  const [shared, setShared] = useState<{ url: string; label: string } | null>(null);

  const reload = useCallback(async (selectTeam?: string, selectSeason?: string) => {
    try {
      const list = await listTeams();
      setTeams(list);
      const t = list.find(x => x.id === (selectTeam ?? teamId)) ?? list[0];
      setTeamId(t?.id ?? '');
      const s = t?.seasons.find(x => x.id === (selectSeason ?? seasonId)) ?? t?.seasons[t.seasons.length - 1];
      setSeasonId(s?.id ?? '');
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not load teams.'); }
  }, [teamId, seasonId]);

  // A live game from a saved team goes to the website team and season it went to last time.
  const ourTeam = live?.ourTeam ? loadOurTeam(live.ourTeam.id) : null;
  useEffect(() => { reload(ourTeam?.link?.teamId, ourTeam?.link?.seasonId); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const team = teams?.find(t => t.id === teamId);
  const season = team?.seasons.find(s => s.id === seasonId);

  if (view.kind === 'team') {
    return (
      <TeamSettings
        initial={view.form}
        onCancel={() => setView({ kind: 'home' })}
        onSave={async f => {
          const id = await saveTeam({ id: f.id, slug: f.slug, name: f.name, jerseyMode: f.jerseyMode, sport: f.sport });
          await saveLinks(id, f.links);
          if (!f.id) await addSeason(id, defaultSeasonLabel());
          await reload(id);
          setView({ kind: 'home' });
        }}
        onDelete={view.form.id ? async () => { await deleteTeam(view.form.id!); await reload(''); setView({ kind: 'home' }); } : undefined}
      />
    );
  }

  if (view.kind === 'game') {
    return (
      <GameEditor
        initial={view.draft}
        title={view.gameId ? 'Edit game' : 'Add a game'}
        onCancel={() => setView({ kind: 'home' })}
        onSave={async d => {
          const saved = await saveGame(view.seasonId, draftToGame(d), view.gameId);
          if (live && !view.gameId) {
            saveLive({ ...live, submittedAt: new Date().toISOString(), submittedGameId: saved.id });
            // The game is on the website now; its in-progress backup isn't needed any more.
            deleteBackup(live.id).catch(() => undefined);
            if (live.ourTeam) linkOurTeam(live.ourTeam.id, { teamId, seasonId: view.seasonId });
            setShared({ url: gamePageUrl(saved.id), label: `${d.site === 'away' ? '@' : 'vs.'} ${d.opponent.trim()}, ${d.ourScore}–${d.oppScore}` });
            navigate('/scorekeeper', { replace: true });
          }
          await reload(teamId, view.seasonId);
          setView({ kind: 'home' });
          setFlash(`Saved: ${d.site === 'away' ? '@' : 'vs.'} ${d.opponent.trim()}, ${d.ourScore}–${d.oppScore}.`);
        }}
      />
    );
  }

  if (!teams) return <p className="text-zinc-500">{error || 'Loading teams…'}</p>;

  return (
    <div className="space-y-5">
      {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p>}
      {flash && <p role="status" className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-900">{flash}</p>}
      {shared && (
        <SharePanel url={shared.url} title={`Game page: ${shared.label}`}
          note="Let the visiting coach scan this with a phone. The page has the score, both box scores (numbers only) and the scoresheet download." />
      )}
      {liveId && !live && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">That live game is not on this laptop.</p>}
      {live && (
        <div className="rounded-xl border-2 border-accent bg-accent-soft/40 p-4">
          <h2 className="font-bold">Submit the live game</h2>
          <p className="num mt-1 text-sm text-zinc-700">
            {shortDate(live.date)} · {live.usName || 'Our team'} {toDraft(live).ourScore}–{toDraft(live).oppScore} {live.themName || 'Opponent'}.
            {ourTeam?.link && ourTeam.link.teamId === teamId ? <> {ourTeam.name}'s games go to the team and season chosen below (same as last time).</> : <> Choose the team and season below{live.ourTeam ? ` for ${live.ourTeam.name}` : ''}; next time it will be picked for you.</>}
            {' '}Review, then save. Players are sent as jersey numbers only; coach, scorer and timer names go with the scoresheets.
          </p>
          <button type="button" disabled={!season} onClick={() => season && setView({ kind: 'game', seasonId: season.id, draft: toDraft(live) })}
            className="mt-3 rounded-lg bg-accent px-4 py-2 font-semibold text-white disabled:opacity-40">Review and save to {team?.name ?? '…'}{season ? ` (${season.label})` : ''}</button>
        </div>
      )}

      <section aria-label="Score a game" className="grid gap-3 sm:grid-cols-2">
        {([['/live', '/favicon.svg', 'Score basketball', 'Live scoring on this laptop'], ['/vb/live', '/favicon-vb.svg', 'Score volleyball', 'Live scoring on this laptop']] as const).map(([to, icon, label, sub]) => (
          <Link key={to} to={to} className="flex items-center gap-4 rounded-xl border-2 border-zinc-200 bg-white px-4 py-3 hover:border-accent">
            <img src={icon} alt="" className="h-10 w-10" />
            <span><span className="block text-lg font-bold">{label}</span><span className="block text-sm text-zinc-600">{sub}</span></span>
          </Link>
        ))}
      </section>

      {teams.length === 0 ? (
        <div className="rounded-xl border border-zinc-200 bg-white p-4">
          <p className="text-zinc-700">No teams yet. Start by adding your team.</p>
          <button type="button" onClick={() => setView({ kind: 'team', form: { name: '', slug: '', jerseyMode: 'single', links: [] } })} className="mt-3 rounded-lg bg-accent px-4 py-2 font-semibold text-white">Add a team</button>
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-end gap-3">
            <label className="text-sm">
              <span className="mb-1 block text-zinc-600">Team</span>
              <select value={teamId} onChange={e => { setFlash(''); const t = teams.find(x => x.id === e.target.value); setTeamId(e.target.value); setSeasonId(t?.seasons[t.seasons.length - 1]?.id ?? ''); }}
                className="rounded-md border border-zinc-300 bg-white px-2 py-1.5">
                {teams.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
              </select>
            </label>
            {team && team.seasons.length > 0 && (
              <label className="text-sm">
                <span className="mb-1 block text-zinc-600">Season</span>
                <select value={seasonId} onChange={e => setSeasonId(e.target.value)} className="rounded-md border border-zinc-300 bg-white px-2 py-1.5">
                  {team.seasons.map(s => <option key={s.id} value={s.id}>{s.label}</option>)}
                </select>
              </label>
            )}
            <button type="button" onClick={() => setView({ kind: 'team', form: { name: '', slug: '', jerseyMode: 'single', links: [] } })} className="text-sm font-semibold text-accent underline">New team</button>
          </div>

          {team && (
            <div className="rounded-xl border border-zinc-200 bg-white p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-lg font-bold">{team.name}</h2>
                  <Link to={`/${team.slug}`} className="text-sm text-accent underline">bball-scorebook.github.io/{team.slug}</Link>
                  <span className="ml-2 text-xs text-zinc-500">{team.sport === 'volleyball' ? 'volleyball' : team.jerseyMode === 'single' ? 'one number per player' : `home/away numbers (${team.links.length} pairs)`}</span>
                </div>
                <button type="button" onClick={() => setView({ kind: 'team', form: { id: team.id, name: team.name, slug: team.slug, jerseyMode: team.jerseyMode, links: team.links, sport: team.sport } })} className="text-sm font-semibold text-zinc-600 underline">Team settings</button>
              </div>

              {season && team.sport === 'volleyball' ? (
                <>
                  <Link to="/vb/live" className="mt-4 inline-block w-full rounded-lg bg-accent py-3 text-center text-lg font-semibold text-white sm:w-auto sm:px-6">Score a match (volleyball live)</Link>
                  <p className="mt-2 text-sm text-zinc-600">Matches are scored on the laptop, then saved here from the end-of-match screen. Kills, digs, passing and the rest: the <Link to="/vb/track" className="text-accent underline">action tracker</Link> (touch screen or iPad).</p>
                  <h3 className="mt-5 text-sm font-semibold uppercase tracking-wide text-zinc-500">{season.label}: {season.vb.length} {season.vb.length === 1 ? 'match' : 'matches'}</h3>
                  <ul className="mt-2 divide-y divide-zinc-100">
                    {[...season.vb].reverse().map(g => (
                      <li key={g.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                        <span className="num"><span className="text-zinc-500">{shortDate(g.date)}</span> {g.site === 'away' ? '@' : 'vs.'} {g.opponent} <strong>{g.setsWon}–{g.setsLost}</strong></span>
                        <span className="flex gap-3">
                          <a href={vbPageUrl(g.id)} className="font-semibold text-accent underline">Match page</a>
                          <button type="button" className="text-red-700 underline" onClick={async () => {
                            if (!window.confirm(`Delete the ${shortDate(g.date)} match vs. ${g.opponent}?`)) return;
                            try { await deleteVbMatch(g.id); await reload(teamId, season.id); } catch (e) { setError(e instanceof Error ? e.message : 'Delete failed.'); }
                          }}>Delete</button>
                        </span>
                      </li>
                    ))}
                  </ul>
                </>
              ) : season ? (
                <>
                  {/* Ben, 2026-12-09: one way to add a game from paper, the copy-a-paper-sheet page (scanning is shelved). */}
                  <button type="button" onClick={() => startPastGame(navigate, { teamId, seasonId: season.id })}
                    className="mt-4 w-full rounded-lg bg-accent py-3 text-lg font-semibold text-white sm:w-auto sm:px-6">+ Add a game</button>
                  <p className="mt-1 text-xs text-zinc-500">Copy a paper scoresheet; it's saved on this laptop until you submit it.</p>
                  <h3 className="mt-5 text-sm font-semibold uppercase tracking-wide text-zinc-500">{season.label}: {season.games.length} {season.games.length === 1 ? 'game' : 'games'}</h3>
                  <ul className="mt-2 divide-y divide-zinc-100">
                    {[...season.games].reverse().map(g => (
                      <li key={g.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                        <span className="num">
                          <span className="text-zinc-500">{shortDate(g.date)}</span> {g.site === 'away' ? '@' : 'vs.'} {g.opponent}{' '}
                          <strong>{g.ourScore}–{g.oppScore}</strong>
                        </span>
                        <span className="flex gap-3">
                          <a href={gamePageUrl(g.id)} className="font-semibold text-accent underline">Game page</a>
                          <button type="button" className="font-semibold text-zinc-700 underline" onClick={() => { setFlash(''); setView({ kind: 'game', seasonId: season.id, gameId: g.id, draft: draftFromGame(g) }); }}>Edit</button>
                          <button type="button" className="text-red-700 underline" onClick={async () => {
                            if (!window.confirm(`Delete the ${shortDate(g.date)} game vs. ${g.opponent}?`)) return;
                            try { await deleteGame(g.id); await reload(teamId, season.id); } catch (e) { setError(e instanceof Error ? e.message : 'Delete failed.'); }
                          }}>Delete</button>
                        </span>
                      </li>
                    ))}
                  </ul>
                </>
              ) : <p className="mt-4 text-sm text-zinc-600">Add a season to start recording games.</p>}

              <form className="mt-5 flex flex-wrap items-center gap-2 border-t border-zinc-100 pt-4 text-sm" onSubmit={async e => {
                e.preventDefault();
                if (!newSeason.trim()) return;
                try { const id = await addSeason(team.id, newSeason); setNewSeason(''); await reload(team.id, id); } catch (err) { setError(err instanceof Error ? err.message : 'Could not add the season.'); }
              }}>
                <label htmlFor="new-season" className="text-zinc-600">New season</label>
                <input id="new-season" value={newSeason} maxLength={40} placeholder={defaultSeasonLabel()} onChange={e => setNewSeason(e.target.value)} className="w-32 rounded-md border border-zinc-300 px-2 py-1" />
                <button type="submit" className="font-semibold text-accent underline">Add</button>
              </form>
            </div>
          )}
        </>
      )}
    </div>
  );
}

/** "2026–27" for a season starting in the fall of 2026. */
function defaultSeasonLabel(now = new Date()) {
  const y = now.getMonth() >= 6 ? now.getFullYear() : now.getFullYear() - 1;
  return `${y}–${String(y + 1).slice(2)}`;
}

export function ScorekeeperPage() {
  const { liveId } = useParams();
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  const [editor, setEditor] = useState<boolean | undefined>(undefined);

  useEffect(() => {
    if (!supabase) return;
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    setEditor(undefined);
    if (session) isEditor().then(setEditor);
  }, [session]);

  if (!supabase) {
    return <Shell><p className="text-zinc-700">This site is not connected to its database yet. See the setup steps in the README.</p></Shell>;
  }
  if (session === undefined) return <Shell><p className="text-zinc-500">Loading…</p></Shell>;
  if (!session) return <Shell><SignIn /></Shell>;
  if (editor === undefined) return <Shell onSignOut={signOut}><p className="text-zinc-500">Checking your access…</p></Shell>;
  if (!editor) {
    return (
      <Shell onSignOut={signOut}>
        <p className="text-zinc-700">You're signed in, but this account isn't on the scorebook's editor list yet.</p>
      </Shell>
    );
  }
  return <Shell onSignOut={signOut}><Dashboard liveId={liveId} /></Shell>;
}
