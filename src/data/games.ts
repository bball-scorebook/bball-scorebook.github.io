import type { Game, Team } from '../stats/types.ts';
import { SAMPLE_TEAMS } from './sample.ts';
import { supabase } from './client.ts';
import { gameFromRow, type GameRow } from './rows.ts';

/**
 * One game for its own shareable page (the link or QR code a visiting coach
 * gets). Database games are found by their long random id, so the page can
 * only be reached by someone who was given the link.
 */
export interface GameView {
  game: Game;
  team: { slug: string; name: string } | null;
  seasonLabel: string;
  sample?: boolean;
}

/**
 * Page id for a game: the database id, or `<sample team>-<game>` for invented
 * sample games. Only letters, digits and dashes, so chat apps and email keep
 * the whole link clickable.
 */
export const gamePageId = (team: Pick<Team, 'slug' | 'sample'>, game: Pick<Game, 'id'>) =>
  team.sample ? `${team.slug}-${game.id}` : game.id;

/** Short link for sharing; GitHub Pages' 404 page turns it into the app's hash route. */
export const gamePageUrl = (pageId: string, origin = typeof window !== 'undefined' ? window.location.origin : 'https://bball-scorebook.github.io') =>
  `${origin}/game/${encodeURIComponent(pageId)}`;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function findSampleGame(pageId: string): GameView | undefined {
  const want = pageId.toLowerCase();
  for (const team of SAMPLE_TEAMS) for (const season of team.seasons) for (const game of season.games) {
    if (gamePageId(team, game) === want) return { game, team: { slug: team.slug, name: team.name }, seasonLabel: season.label, sample: true };
  }
  return undefined;
}

export async function getGame(pageId: string): Promise<GameView | undefined> {
  if (pageId.toLowerCase().startsWith('sample')) return findSampleGame(pageId);
  if (!UUID.test(pageId) || !supabase) return undefined;
  const { data, error } = await supabase.schema('scorebook').from('games')
    .select('*, seasons(label, teams(slug, name))').eq('id', pageId).maybeSingle();
  if (error) throw new Error('Could not load this game right now. Try again in a moment.');
  if (!data) return undefined;
  const row = data as GameRow & { seasons?: { label: string; teams?: { slug: string; name: string } | null } | null };
  return {
    game: gameFromRow(row),
    team: row.seasons?.teams ? { slug: row.seasons.teams.slug, name: row.seasons.teams.name } : null,
    seasonLabel: row.seasons?.label ?? '',
  };
}
