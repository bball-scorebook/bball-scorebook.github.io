import type { Game, JerseyMode, PlayerLink } from '../stats/types.ts';
import { db, supabase } from './client.ts';
import { gameFromRow, gameToRow, TEAM_SELECT, teamFromRow, type GameRow, type TeamRow } from './rows.ts';

/** Scorekeeper-only reads and writes. The database refuses writes from anyone not on the editors list. */

const fail = (what: string, error: { message?: string; code?: string } | null) => {
  if (!error) return;
  if (error.code === '23505') throw new Error(`${what}: that already exists.`);
  if (error.code === '42501' || /row-level security/i.test(error.message ?? '')) throw new Error(`${what}: your account is not allowed to edit the scorebook.`);
  throw new Error(`${what} failed. Check your connection and try again.`);
};

export async function signIn(email: string, password: string) {
  if (!supabase) throw new Error('This site is not connected to its database yet.');
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) throw new Error('Sign-in failed. Check your email and password.');
}

export async function signOut() {
  await supabase?.auth.signOut();
}

export async function isEditor(): Promise<boolean> {
  const { data, error } = await db().rpc('is_editor');
  return !error && data === true;
}

export type Sport = 'basketball' | 'volleyball';
export interface VbMatchSummary { id: string; date: string; opponent: string; site: 'home' | 'away'; setsWon: number; setsLost: number }

export interface TeamRecord {
  id: string;
  slug: string;
  name: string;
  sport: Sport;
  jerseyMode: JerseyMode;
  links: PlayerLink[];
  seasons: { id: string; label: string; games: (Game & { seasonId: string })[]; vb: VbMatchSummary[] }[];
}

const KEEPER_SELECT = TEAM_SELECT.replace('jersey_mode,', 'jersey_mode, sport,').replace('games(*)', 'games(*), vb_matches(id, played_on, opponent, site, sets_won, sets_lost)');
type VbRow = { id: string; played_on: string; opponent: string; site: 'home' | 'away'; sets_won: number; sets_lost: number };

export async function listTeams(): Promise<TeamRecord[]> {
  const { data, error } = await db().from('teams').select(KEEPER_SELECT).order('name');
  fail('Loading teams', error);
  return ((data ?? []) as unknown as (TeamRow & { sport?: string })[]).map(r => {
    const t = teamFromRow(r);
    const rawSeasons = (r.seasons ?? []) as unknown as { id: string; vb_matches?: VbRow[] | null }[];
    const vb = (id: string) => (rawSeasons.find(s => s.id === id)?.vb_matches ?? [])
      .map(x => ({ id: x.id, date: x.played_on, opponent: x.opponent, site: x.site, setsWon: x.sets_won, setsLost: x.sets_lost }))
      .sort((a, b) => a.date.localeCompare(b.date));
    return {
      id: r.id, slug: t.slug, name: t.name, sport: r.sport === 'volleyball' ? 'volleyball' : 'basketball', jerseyMode: t.jerseyMode, links: [...t.playerLinks],
      seasons: t.seasons.map(s => ({ id: s.id, label: s.label, games: s.games.map(g => ({ ...g, seasonId: s.id })), vb: vb(s.id) })),
    };
  });
}

export async function saveTeam(t: { id?: string; slug: string; name: string; jerseyMode: JerseyMode; sport?: Sport }): Promise<string> {
  const values = { slug: t.slug, name: t.name.trim(), jersey_mode: t.jerseyMode, ...(t.id ? {} : { sport: t.sport ?? 'basketball' }) };
  const res = t.id
    ? await db().from('teams').update(values).eq('id', t.id).select('id').single()
    : await db().from('teams').insert(values).select('id').single();
  fail('Saving the team', res.error);
  return (res.data as { id: string }).id;
}

export async function deleteTeam(id: string) {
  fail('Deleting the team', (await db().from('teams').delete().eq('id', id)).error);
}

/** Replace a team's home/away pairs with the given list. */
export async function saveLinks(teamId: string, links: PlayerLink[]) {
  fail('Saving jersey pairs', (await db().from('player_links').delete().eq('team_id', teamId)).error);
  if (links.length) fail('Saving jersey pairs', (await db().from('player_links').insert(links.map(l => ({ team_id: teamId, home: l.home, away: l.away })))).error);
}

export async function addSeason(teamId: string, label: string): Promise<string> {
  const res = await db().from('seasons').insert({ team_id: teamId, label: label.trim() }).select('id').single();
  fail('Adding the season', res.error);
  return (res.data as { id: string }).id;
}

export async function saveGame(seasonId: string, game: Omit<Game, 'id'>, id?: string): Promise<Game> {
  const row = gameToRow(game, seasonId);
  const res = id
    ? await db().from('games').update(row).eq('id', id).select('*').single()
    : await db().from('games').insert(row).select('*').single();
  fail('Saving the game', res.error);
  return gameFromRow(res.data as GameRow);
}

export async function deleteGame(id: string) {
  fail('Deleting the game', (await db().from('games').delete().eq('id', id)).error);
}

/** Volleyball: save a scored match (the full button record, numbers only). */
export async function saveVbMatch(seasonId: string, v: { date: string; opponent: string; site: 'home' | 'away'; setsWon: number; setsLost: number; finished: boolean; record: unknown }, id?: string): Promise<string> {
  const row = { season_id: seasonId, played_on: v.date, opponent: v.opponent.trim().slice(0, 80), site: v.site, sets_won: v.setsWon, sets_lost: v.setsLost, finished: v.finished, record: v.record };
  const res = id
    ? await db().from('vb_matches').update(row).eq('id', id).select('id').single()
    : await db().from('vb_matches').insert(row).select('id').single();
  fail('Saving the match', res.error);
  return (res.data as { id: string }).id;
}

export async function deleteVbMatch(id: string) {
  fail('Deleting the match', (await db().from('vb_matches').delete().eq('id', id)).error);
}
