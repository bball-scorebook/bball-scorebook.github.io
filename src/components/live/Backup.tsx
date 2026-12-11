import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import type { LiveGame } from '../../live/game.ts';
import * as G from '../../live/game.ts';
import { backupDue, backupOf, restoreFrom } from '../../live/backup.ts';
import { backupSignedIn, deleteBackup, listBackups, saveBackup, type BackupRow } from '../../data/backup.ts';
import { supabase } from '../../data/client.ts';
import { loadGame, loadOurTeam, saveGame } from '../../live/storage.ts';
import { shortDate } from '../format.ts';

/**
 * Live-game backups (Ben, 2026-12-11): while a game is going, the laptop sends a copy to the website every 2 minutes
 * and at each period change and time-out (numbers only; see src/live/backup.ts). Needs internet and the scorekeeper
 * sign-in; offline it catches up when the connection comes back.
 */
type Status = { kind: 'none' } | { kind: 'unavailable' } | { kind: 'signin' } | { kind: 'offline' } | { kind: 'saving' } | { kind: 'saved'; at: number } | { kind: 'error' };

const CHECK_MS = 15_000;

export function useBackup(g: LiveGame, online: boolean): Status {
  const [status, setStatus] = useState<Status>({ kind: 'none' });
  const [tick, setTick] = useState(0);
  const last = useRef<{ payload: string; at: number; period: number; timeouts: number } | null>(null);
  const busy = useRef(false);
  const signed = useRef<boolean | null>(null);

  useEffect(() => { const t = setInterval(() => setTick(n => n + 1), CHECK_MS); return () => clearInterval(t); }, []);
  // Ask again about the sign-in now and then (it may have been done in another tab).
  useEffect(() => { signed.current = null; }, [online, Math.floor(tick / 8)]);

  useEffect(() => {
    const b = backupOf(g);
    if (!b) { setStatus({ kind: 'none' }); return; }
    if (!supabase) { setStatus({ kind: 'unavailable' }); return; }
    const payload = JSON.stringify(b);
    // Offline: still "backed up" while nothing has changed since the last copy; otherwise say it's waiting.
    if (!online) { setStatus(s => (s.kind === 'saved' && last.current?.payload === payload ? s : { kind: 'offline' })); return; }
    if (busy.current) return;
    const now = Date.now();
    if (!backupDue(payload, last.current, g, now)) return;
    busy.current = true;
    (async () => {
      try {
        if (signed.current === null) signed.current = await backupSignedIn();
        if (!signed.current) { setStatus({ kind: 'signin' }); return; }
        setStatus(s => (s.kind === 'saved' ? s : { kind: 'saving' }));
        await saveBackup(b);
        last.current = { payload, at: now, period: g.period, timeouts: g.marks.filter(m => m.kind === 'timeout').length };
        setStatus({ kind: 'saved', at: now });
      } catch {
        signed.current = null;
        setStatus({ kind: 'error' });
      } finally { busy.current = false; }
    })();
  }, [g, online, tick]);

  return status;
}

export function BackupBadge({ status }: { status: Status }) {
  const base = 'rounded-full px-2.5 py-1 text-xs font-semibold';
  switch (status.kind) {
    case 'none': case 'unavailable': return null;
    case 'signin': return <Link to="/scorekeeper" className={`${base} bg-amber-100 text-amber-900 underline`} title="Sign in once on this laptop to back up live games to the website">☁ Backup off: sign in</Link>;
    case 'offline': return <span className={`${base} bg-zinc-200 text-zinc-700`} title="The game is safe on this laptop; the backup catches up when the internet comes back">☁ Backup waits for internet</span>;
    case 'saving': return <span className={`${base} bg-zinc-100 text-zinc-600`}>☁ Backing up…</span>;
    case 'error': return <span className={`${base} bg-amber-100 text-amber-900`} title="Trying again shortly">☁ Backup failed, retrying</span>;
    case 'saved': return <span className={`${base} bg-sky-100 text-sky-900`} title="A copy of this game is on the website (numbers only)">☁ Backed up {new Date(status.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</span>;
  }
}

/** On the /live list: the backups on the website, to open on this laptop (e.g. after a laptop breaks) or delete. */
export function BackupList({ onOpened }: { onOpened: () => void }) {
  const navigate = useNavigate();
  const [rows, setRows] = useState<BackupRow[] | null>(null);
  const [signed, setSigned] = useState<boolean | null>(null);
  const [error, setError] = useState('');
  const load = async () => {
    setError('');
    try {
      const ok = await backupSignedIn(); setSigned(ok);
      setRows(ok ? await listBackups() : []);
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not load the backups.'); }
  };
  useEffect(() => { if (supabase && navigator.onLine) load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  if (!supabase || signed === null) return null;
  if (!signed) return <p className="mt-6 text-xs text-zinc-500">Live games are backed up to the website while you're signed in (<Link to="/scorekeeper" className="underline">Scorekeeper</Link>) and online.</p>;
  return (
    <section className="mt-6">
      <h2 className="font-semibold">Backed up on the website</h2>
      <p className="text-xs text-zinc-500">Copies of live games in progress, saved every 2 minutes. Open one to keep scoring on this laptop; player names come back from this laptop's saved team, by number.</p>
      {error && <p role="alert" className="mt-1 text-sm text-red-700">{error}</p>}
      <ul className="mt-2 divide-y divide-zinc-200 rounded-xl border border-zinc-200 bg-white">
        {rows?.length === 0 && <li className="p-3 text-sm text-zinc-500">No backups.</li>}
        {rows?.map(r => {
          const s = r.state as { ourTeam?: { id?: string } } | null;
          const game = restoreFrom(r, s?.ourTeam?.id ? loadOurTeam(s.ourTeam.id) : null);
          if (!game) return null;
          const local = loadGame(r.id);
          return (
            <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm">
              <span className="num">
                {shortDate(game.date)} · {game.usName || 'Our team'} {G.score(game, 'us')}–{G.score(game, 'them')} {game.themName || 'Opponent'}
                <span className="ml-2 text-xs text-zinc-500">{G.periodName(game, game.period)} · saved {new Date(r.updated_at).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}{local ? ' · also on this laptop' : ''}</span>
              </span>
              <span className="flex items-center gap-4">
                <button type="button" className="font-semibold text-accent underline" onClick={() => {
                  if (local && local.marks.length >= game.marks.length
                    && !window.confirm('This laptop already has this game with as many clicks or more. Replace it with the website copy?')) return;
                  saveGame(game); onOpened(); navigate(`/live/${game.id}`);
                }}>Open on this laptop</button>
                <button type="button" className="text-red-700 underline" onClick={async () => {
                  if (!window.confirm('Delete this backup from the website? Games on laptops are not affected.')) return;
                  try { await deleteBackup(r.id); await load(); } catch (e) { setError(e instanceof Error ? e.message : 'Could not delete.'); }
                }}>Delete backup</button>
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
