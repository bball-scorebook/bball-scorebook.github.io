-- Scorebook database setup.
--
-- Runs in a Supabase project that may be shared with another app. Everything
-- lives in its own `scorebook` schema; nothing outside it is created, changed
-- or dropped, apart from reading auth.uid() for sign-in.
--
-- Data rules (see AGENTS.md): players are jersey numbers only, never names;
-- opponents are team totals only.
--
-- Access:
--   * anyone (anon) may READ teams, jersey links, seasons and games, which is what
--     the public coach pages show;
--   * only signed-in users listed in scorebook.editors may WRITE;
--   * the editors list itself is not reachable through the API.
--
-- Safe to run more than once.

create schema if not exists scorebook;

-- ------------------------------------------------------------------ editors

create table if not exists scorebook.editors (
  user_id uuid primary key references auth.users (id) on delete cascade,
  note text not null default '',
  added_at timestamptz not null default now()
);

create or replace function scorebook.is_editor()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from scorebook.editors e where e.user_id = auth.uid());
$$;

-- ------------------------------------------------------------------ teams

create table if not exists scorebook.teams (
  id uuid primary key default gen_random_uuid(),
  -- Reserved: app pages ('scorekeeper', 'live', 'game') and 'sample…' (the invented example teams).
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(slug) between 2 and 40
                                   and slug not in ('scorekeeper', 'live', 'game') and slug not like 'sample%'),
  name text not null check (char_length(btrim(name)) between 1 and 80),
  jersey_mode text not null default 'single' check (jersey_mode in ('single', 'home-away')),
  created_at timestamptz not null default now()
);

-- 'past' became an app page later (past games from paper sheets), so it is reserved too.
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'teams_slug_not_past') then
    alter table scorebook.teams add constraint teams_slug_not_past check (slug <> 'past');
  end if;
end $$;

-- Home-away mode: which home number and away number are the same player.
create table if not exists scorebook.player_links (
  team_id uuid not null references scorebook.teams (id) on delete cascade,
  home text not null check (home ~ '^[0-9]{1,2}$'),
  away text not null check (away ~ '^[0-9]{1,2}$'),
  primary key (team_id, home),
  unique (team_id, away)
);

create table if not exists scorebook.seasons (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references scorebook.teams (id) on delete cascade,
  label text not null check (char_length(btrim(label)) between 1 and 40),
  created_at timestamptz not null default now(),
  unique (team_id, label)
);

-- One row per game. Player lines and period numbers are small JSON values that
-- the app checks against the scoresheet's own math before saving.
--   players:          [{jersey, periods, fouls, techs, fg2, fg3, fta, ftm, points?}, ...]
--                     (points is set only when the sheet kept total points alone)
--   opponent_totals:  {fg2, fg3, fta, ftm, fouls, techs} or null
--   our_periods / opp_periods: {points: [..5 or 6], teamFouls: [..5 or 6]} or null
create table if not exists scorebook.games (
  id uuid primary key default gen_random_uuid(),
  season_id uuid not null references scorebook.seasons (id) on delete cascade,
  played_on date not null,
  opponent text not null check (char_length(btrim(opponent)) between 1 and 80),
  site text not null check (site in ('home', 'away')),
  our_score integer not null check (our_score between 0 and 300),
  opp_score integer not null check (opp_score between 0 and 300),
  players jsonb not null check (jsonb_typeof(players) = 'array' and jsonb_array_length(players) <= 30),
  opponent_totals jsonb check (opponent_totals is null or jsonb_typeof(opponent_totals) = 'object'),
  our_periods jsonb check (our_periods is null or jsonb_typeof(our_periods) = 'object'),
  opp_periods jsonb check (opp_periods is null or jsonb_typeof(opp_periods) = 'object'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists games_season_idx on scorebook.games (season_id, played_on);
create index if not exists seasons_team_idx on scorebook.seasons (team_id);

-- No name field may ever be stored in a player line.
create or replace function scorebook.players_have_no_names(p jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select not exists (
    select 1 from jsonb_array_elements(p) as line
    where jsonb_typeof(line) <> 'object'
       or exists (select 1 from jsonb_object_keys(line) k
                  where k not in ('jersey', 'periods', 'fouls', 'techs', 'fg2', 'fg3', 'fta', 'ftm', 'points', 'kept'))
       -- Totals-only sheets: which stats were kept, two true/false values and nothing else.
       or (line ? 'kept' and (
            jsonb_typeof(line->'kept') <> 'object'
            or exists (select 1 from jsonb_each(line->'kept') as kv(key, val)
                       where kv.key not in ('shooting', 'fouls') or jsonb_typeof(kv.val) <> 'boolean')))
  );
$$;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'games_players_jersey_numbers_only') then
    alter table scorebook.games
      add constraint games_players_jersey_numbers_only check (scorebook.players_have_no_names(players));
  end if;
end $$;

-- Full click record from live scoring, for the filled-in scoresheets.
-- Jersey numbers only: rosters hold {jersey} and nothing else, and only known
-- keys are allowed anywhere in the record. "letters" holds the POB strip's
-- team letters: one or two capital letters or digits per team, nothing else.
-- "past" (games re-entered from a paper sheet) holds only two lists of whole
-- numbers, the running score slashed and team fouls by period, and for a
-- player-totals sheet {kept: {shooting, fouls}, players: [{jersey, numbers...}]}
-- (older records: a points-only list of {jersey, points}).
alter table scorebook.games add column if not exists sheet jsonb
  check (sheet is null or jsonb_typeof(sheet) = 'object');

create or replace function scorebook.sheet_has_no_names(s jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select s is null or (
    jsonb_typeof(s) = 'object'
    and not exists (select 1 from jsonb_object_keys(s) k where k not in ('version', 'usName', 'themName', 'rosters', 'marks', 'letters', 'past', 'staff'))
    -- Adults typed in live setup (coaches, scorer, timer) may be saved; players never are.
    and (s->'staff' is null or (
      jsonb_typeof(s->'staff') = 'object'
      and not exists (select 1 from jsonb_object_keys(s->'staff') k where k not in ('coaches', 'scorer', 'timer'))
      and not exists (
        select 1 from jsonb_each(s->'staff') as st(key, val)
        where st.key <> 'coaches' and (jsonb_typeof(st.val) <> 'string' or length(st.val #>> '{}') > 60))
      and (s->'staff'->'coaches' is null or (
        jsonb_typeof(s->'staff'->'coaches') = 'object'
        and not exists (select 1 from jsonb_object_keys(s->'staff'->'coaches') k where k not in ('us', 'them'))
        and not exists (
          select 1 from jsonb_each(s->'staff'->'coaches') as c(key, val)
          where jsonb_typeof(c.val) <> 'string' or length(c.val #>> '{}') > 60)))))
    and (s->'past' is null or (
      jsonb_typeof(s->'past') = 'object'
      and not exists (select 1 from jsonb_object_keys(s->'past') k where k not in ('running', 'teamFouls', 'points', 'totals'))
      and not exists (
        select 1 from jsonb_each(s->'past') as l(key, val)
        cross join lateral jsonb_array_elements(case when jsonb_typeof(l.val) = 'array' then l.val else '["bad"]'::jsonb end) as n(entry)
        where l.key not in ('points', 'totals') and jsonb_typeof(n.entry) <> 'number')
      and (s->'past'->'totals' is null or (
        jsonb_typeof(s->'past'->'totals') = 'object'
        and not exists (select 1 from jsonb_object_keys(s->'past'->'totals') k where k not in ('kept', 'players'))
        and jsonb_typeof(s->'past'->'totals'->'kept') = 'object'
        and not exists (
          select 1 from jsonb_each(s->'past'->'totals'->'kept') as kv(key, val)
          where kv.key not in ('shooting', 'fouls') or jsonb_typeof(kv.val) <> 'boolean')
        and jsonb_typeof(s->'past'->'totals'->'players') = 'array'
        and not exists (
          select 1 from jsonb_array_elements(s->'past'->'totals'->'players') as pl(entry)
          where jsonb_typeof(pl.entry) <> 'object'
             or jsonb_typeof(pl.entry->'jersey') <> 'string' or (pl.entry->>'jersey') !~ '^[0-9]{1,2}$'
             or exists (
               select 1 from jsonb_each(pl.entry) as f(key, val)
               where f.key <> 'jersey' and (f.key not in ('fg2', 'fg3', 'fta', 'ftm', 'fouls', 'techs', 'points') or jsonb_typeof(f.val) <> 'number')))))
      and (s->'past'->'points' is null or (
        jsonb_typeof(s->'past'->'points') = 'array'
        and not exists (
          select 1 from jsonb_array_elements(s->'past'->'points') as pt(entry)
          where jsonb_typeof(pt.entry) <> 'object'
             or exists (select 1 from jsonb_object_keys(pt.entry) k where k not in ('jersey', 'points'))
             or jsonb_typeof(pt.entry->'jersey') <> 'string' or (pt.entry->>'jersey') !~ '^[0-9]{1,2}$'
             or jsonb_typeof(pt.entry->'points') <> 'number')))))
    and (s->'letters' is null or (
      jsonb_typeof(s->'letters') = 'object'
      and not exists (select 1 from jsonb_object_keys(s->'letters') k where k not in ('us', 'them'))
      and not exists (
        select 1 from jsonb_each(s->'letters') as l(key, val)
        where jsonb_typeof(l.val) <> 'string' or (l.val #>> '{}') !~ '^[A-Z0-9]{1,2}$')))
    and (s->'rosters' is null or (
      jsonb_typeof(s->'rosters') = 'object'
      and not exists (select 1 from jsonb_object_keys(s->'rosters') k where k not in ('us', 'them'))
      and not exists (
        select 1 from jsonb_each(s->'rosters') as side(key, val)
        cross join lateral jsonb_array_elements(case when jsonb_typeof(side.val) = 'array' then side.val else '[]'::jsonb end) as r(entry)
        where jsonb_typeof(r.entry) <> 'object'
           or exists (select 1 from jsonb_object_keys(r.entry) k where k <> 'jersey'))))
    and (s->'marks' is null or (
      jsonb_typeof(s->'marks') = 'array'
      and not exists (
        select 1 from jsonb_array_elements(s->'marks') as m(entry)
        where jsonb_typeof(m.entry) <> 'object'
           or exists (select 1 from jsonb_object_keys(m.entry) k
                      where k not in ('id', 'side', 'period', 'kind', 'jersey', 'value', 'made', 'clock', 'ap')))))
  );
$$;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'games_sheet_jersey_numbers_only') then
    alter table scorebook.games
      add constraint games_sheet_jersey_numbers_only check (scorebook.sheet_has_no_names(sheet));
  end if;
end $$;

create or replace function scorebook.touch_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists games_touch_updated_at on scorebook.games;
create trigger games_touch_updated_at before update on scorebook.games
  for each row execute function scorebook.touch_updated_at();

-- ------------------------------------------------------------------ access

alter table scorebook.editors enable row level security;
alter table scorebook.teams enable row level security;
alter table scorebook.player_links enable row level security;
alter table scorebook.seasons enable row level security;
alter table scorebook.games enable row level security;

revoke all on all tables in schema scorebook from anon, authenticated;
revoke all on all functions in schema scorebook from public, anon, authenticated;

grant usage on schema scorebook to anon, authenticated;
grant select on scorebook.teams, scorebook.player_links, scorebook.seasons, scorebook.games to anon, authenticated;
grant insert, update, delete on scorebook.teams, scorebook.player_links, scorebook.seasons, scorebook.games to authenticated;
grant execute on function scorebook.is_editor() to authenticated;
grant execute on function scorebook.players_have_no_names(jsonb) to anon, authenticated;
grant execute on function scorebook.sheet_has_no_names(jsonb) to anon, authenticated;
-- scorebook.editors: no grants. Add editors in the SQL editor only.

do $$
declare
  t text;
begin
  foreach t in array array['teams', 'player_links', 'seasons', 'games'] loop
    execute format('drop policy if exists "public read" on scorebook.%I', t);
    execute format('create policy "public read" on scorebook.%I for select to anon, authenticated using (true)', t);
    execute format('drop policy if exists "editors write" on scorebook.%I', t);
    execute format(
      'create policy "editors write" on scorebook.%I for all to authenticated using (scorebook.is_editor()) with check (scorebook.is_editor())', t);
  end loop;
end $$;
