import { supabase } from './client.ts';
import { SAMPLE_VB_TEAM, type VbMatchRecord, type VbTeam } from '../volleyball/sample.ts';
import type { Match, Side } from '../volleyball/match.ts';

// Volleyball data. The database part needs supabase/volleyball_setup.sql applied
// (teams.sport and scorebook.vb_matches); until then only the sample team exists.

interface VbMatchRow { id: string; played_on: string; opponent: string; site: Side; record: Match }
interface VbTeamRow { slug: string; name: string; seasons: { id: string; label: string; created_at: string; vb_matches: VbMatchRow[] }[] }

const fromRow = (r: VbMatchRow): VbMatchRecord => ({ id: r.id, date: r.played_on, opponent: r.opponent, site: r.site, match: r.record });

/** A volleyball team by its link, or undefined when the link isn't a volleyball team. */
export async function getVbTeam(slug: string): Promise<VbTeam | undefined> {
  const s = slug.toLowerCase();
  if (s === SAMPLE_VB_TEAM.slug) return SAMPLE_VB_TEAM;
  if (!supabase) return undefined;
  const { data, error } = await supabase.schema('scorebook').from('teams')
    .select('slug, name, seasons(id, label, created_at, vb_matches(id, played_on, opponent, site, record))')
    .eq('slug', s).eq('sport', 'volleyball').maybeSingle();
  if (error || !data) return undefined; // not volleyball (or the volleyball tables aren't set up yet)
  const t = data as unknown as VbTeamRow;
  return {
    slug: t.slug, name: t.name,
    seasons: [...t.seasons].sort((a, b) => a.created_at.localeCompare(b.created_at))
      .map(se => ({ id: se.id, label: se.label, matches: se.vb_matches.map(fromRow).sort((a, b) => a.date.localeCompare(b.date)) })),
  };
}

export interface VbMatchView { rec: VbMatchRecord; team: { slug: string; name: string } | null; seasonLabel: string; sample?: boolean }

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Page id: the database id, or `sample-vb-<match>` for the invented sample matches. */
export const vbPageId = (team: Pick<VbTeam, 'slug' | 'sample'>, rec: Pick<VbMatchRecord, 'id'>) => (team.sample ? `${team.slug}-${rec.id}` : rec.id);
export const vbPageUrl = (pageId: string, origin = typeof window !== 'undefined' ? window.location.origin : 'https://bball-scorebook.github.io') =>
  `${origin}/vb/game/${encodeURIComponent(pageId)}`;

export async function getVbMatch(pageId: string): Promise<VbMatchView | undefined> {
  const t = SAMPLE_VB_TEAM;
  if (pageId.startsWith(`${t.slug}-`)) {
    for (const se of t.seasons) {
      const rec = se.matches.find(r => vbPageId(t, r) === pageId);
      if (rec) return { rec, team: { slug: t.slug, name: t.name }, seasonLabel: se.label, sample: true };
    }
    return undefined;
  }
  if (!UUID.test(pageId) || !supabase) return undefined;
  const { data, error } = await supabase.schema('scorebook').from('vb_matches')
    .select('id, played_on, opponent, site, record, seasons(label, teams(slug, name))').eq('id', pageId).maybeSingle();
  if (error) throw new Error('Could not load this match right now. Try again in a moment.');
  if (!data) return undefined;
  const row = data as unknown as VbMatchRow & { seasons: { label: string; teams: { slug: string; name: string } | null } | null };
  return { rec: fromRow(row), team: row.seasons?.teams ?? null, seasonLabel: row.seasons?.label ?? '' };
}
