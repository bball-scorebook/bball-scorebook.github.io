import { useState } from 'react';
import type { JerseyMode, PlayerLink } from '../../stats/types.ts';

export const slugify = (s: string) => s.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;

export interface TeamForm {
  id?: string;
  name: string;
  slug: string;
  jerseyMode: JerseyMode;
  links: PlayerLink[];
  sport?: 'basketball' | 'volleyball';
}

export function TeamSettings({ initial, onSave, onCancel, onDelete }: {
  initial: TeamForm;
  onSave: (t: TeamForm) => Promise<void>;
  onCancel: () => void;
  onDelete?: () => Promise<void>;
}) {
  const [t, setT] = useState<TeamForm>(initial);
  const [slugTouched, setSlugTouched] = useState(!!initial.id);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const links = t.links;
  const dupHome = new Set(links.map(l => l.home)).size !== links.length;
  const dupAway = new Set(links.map(l => l.away)).size !== links.length;
  const incomplete = links.some(l => !l.home || !l.away);
  const slugOk = SLUG.test(t.slug) && t.slug.length >= 2 && !t.slug.startsWith('sample') && !['scorekeeper', 'live', 'game', 'past', 'vb', 'track'].includes(t.slug);
  const ok = t.name.trim() && slugOk && !(t.jerseyMode === 'home-away' && (dupHome || dupAway || incomplete));

  const setLink = (i: number, patch: Partial<PlayerLink>) => setT({ ...t, links: links.map((l, j) => (j === i ? { ...l, ...patch } : l)) });

  const save = async () => {
    setBusy(true); setError('');
    try { await onSave({ ...t, links: t.jerseyMode === 'home-away' ? links : [] }); } catch (e) { setError(e instanceof Error ? e.message : 'Saving failed.'); setBusy(false); }
  };

  return (
    <div className="space-y-4 rounded-xl border border-zinc-200 bg-white p-4">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-bold">{t.id ? 'Team settings' : 'New team'}</h2>
        <button type="button" onClick={onCancel} className="text-sm font-semibold text-zinc-600 hover:text-zinc-900">Cancel</button>
      </div>

      {!t.id ? (
        <fieldset className="text-sm">
          <legend className="mb-1 text-zinc-600">Sport</legend>
          <div className="flex gap-4">
            {(['basketball', 'volleyball'] as const).map(sp => (
              <label key={sp} className="flex items-center gap-2"><input type="radio" name="sport" checked={(t.sport ?? 'basketball') === sp} onChange={() => setT({ ...t, sport: sp, jerseyMode: sp === 'volleyball' ? 'single' : t.jerseyMode })} />{sp === 'basketball' ? 'Basketball' : 'Volleyball'}</label>
            ))}
          </div>
        </fieldset>
      ) : t.sport === 'volleyball' && <p className="text-sm text-zinc-600">Volleyball team</p>}

      <label className="block text-sm">
        <span className="mb-1 block text-zinc-600">Team name (shown at the top of the coach's page)</span>
        <input value={t.name} maxLength={80} placeholder="e.g. Norup 8th Grade Boys"
          onChange={e => setT({ ...t, name: e.target.value, slug: slugTouched ? t.slug : slugify(e.target.value) })}
          className="w-full rounded-md border border-zinc-300 px-2 py-1.5" />
      </label>

      <label className="block text-sm">
        <span className="mb-1 block text-zinc-600">Page link</span>
        <div className="flex items-center rounded-md border border-zinc-300 bg-zinc-50 pl-2">
          <span className="text-zinc-500">bball-scorebook.github.io/</span>
          <input value={t.slug} maxLength={40} onChange={e => { setSlugTouched(true); setT({ ...t, slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '') }); }}
            className="min-w-0 flex-1 rounded-r-md border-l border-zinc-300 bg-white px-2 py-1.5" />
        </div>
        {!slugOk && t.slug && <span className="mt-1 block text-xs text-red-700">Use lowercase letters, numbers and single dashes. "scorekeeper", "live", "game" and links starting with "sample" are taken.</span>}
        {t.id && t.slug !== initial.slug && <span className="mt-1 block text-xs text-amber-800">Changing the link breaks the old one; tell the coach the new link.</span>}
      </label>

      {t.sport !== 'volleyball' && <fieldset className="text-sm">
        <legend className="mb-1 text-zinc-600">Jersey numbers</legend>
        <div className="space-y-1.5">
          <label className="flex items-start gap-2">
            <input type="radio" name="mode" checked={t.jerseyMode === 'single'} onChange={() => setT({ ...t, jerseyMode: 'single' })} className="mt-1" />
            <span>Each player wears <strong>one number</strong>, home and away.</span>
          </label>
          <label className="flex items-start gap-2">
            <input type="radio" name="mode" checked={t.jerseyMode === 'home-away'} onChange={() => setT({ ...t, jerseyMode: 'home-away', links: links.length ? links : [{ home: '', away: '' }] })} className="mt-1" />
            <span>Players wear <strong>different home and away numbers</strong>.</span>
          </label>
        </div>
      </fieldset>}

      {t.jerseyMode === 'home-away' && (
        <div className="rounded-lg bg-zinc-50 p-3">
          <p className="mb-2 text-sm text-zinc-700">Pair each player's home number with their away number. Numbers only; no names.</p>
          <table className="num text-sm">
            <thead className="text-xs text-zinc-500"><tr><th className="pr-2 text-left font-medium">Home #</th><th className="pr-2 text-left font-medium">Away #</th><th /></tr></thead>
            <tbody>
              {links.map((l, i) => (
                <tr key={i}>
                  <td className="py-0.5 pr-2"><input value={l.home} inputMode="numeric" maxLength={2} aria-label="Home number" onChange={e => setLink(i, { home: e.target.value.replace(/\D/g, '') })} className="w-14 rounded-md border border-zinc-300 px-2 py-1 text-right" /></td>
                  <td className="py-0.5 pr-2"><input value={l.away} inputMode="numeric" maxLength={2} aria-label="Away number" onChange={e => setLink(i, { away: e.target.value.replace(/\D/g, '') })} className="w-14 rounded-md border border-zinc-300 px-2 py-1 text-right" /></td>
                  <td><button type="button" aria-label="Remove pair" onClick={() => setT({ ...t, links: links.filter((_, j) => j !== i) })} className="px-1.5 text-zinc-400 hover:text-red-700">✕</button></td>
                </tr>
              ))}
            </tbody>
          </table>
          <button type="button" onClick={() => setT({ ...t, links: [...links, { home: '', away: '' }] })} className="mt-2 text-sm font-semibold text-accent underline">Add pair</button>
          {(dupHome || dupAway) && <p className="mt-2 text-xs text-red-700">Each home number and each away number can appear only once.</p>}
          {incomplete && <p className="mt-2 text-xs text-zinc-600">Fill in both numbers for every pair, or remove empty rows.</p>}
        </div>
      )}

      {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p>}

      <div className="flex flex-wrap items-center justify-between gap-3">
        {onDelete ? (
          <button type="button" className="text-sm text-red-700 underline" onClick={async () => {
            if (!window.confirm('Delete this team and every season and game in it? This cannot be undone.')) return;
            setBusy(true);
            try { await onDelete(); } catch (e) { setError(e instanceof Error ? e.message : 'Delete failed.'); setBusy(false); }
          }}>Delete team</button>
        ) : <span />}
        <button type="button" disabled={!ok || busy} onClick={save} className="rounded-lg bg-accent px-5 py-2 font-semibold text-white disabled:opacity-40">
          {busy ? 'Saving…' : 'Save team'}
        </button>
      </div>
    </div>
  );
}
