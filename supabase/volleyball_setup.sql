-- Volleyball, added to the scorebook schema. Run AFTER scorebook_setup.sql.
-- Safe to run more than once. Touches nothing outside the scorebook schema.
--
-- Applied to the live database 2026-12-04 after Ben's go-ahead, through the Supabase connector (execute_sql).
--
-- Same rules as basketball (AGENTS.md): players are jersey numbers only, never names;
-- anyone may read (coach pages and game pages are public by link); only editors write.
--
--   teams.sport        'basketball' (default, every existing team) or 'volleyball'
--   vb_matches         one row per volleyball match; `record` is the scorer's full
--                      button record, replayed by src/volleyball/match.ts:
--     { version: 1,
--       our: 'home'|'away', names: {home, away},          -- team names (schools), not players
--       rules: {bestOf, all, pts, capPts, dec, capDec, tos, subs},
--       start, end, scorer,                                -- clock times; scorer is an adult
--       sets: [{ lineup: {home: [6 jerseys], away: [6 jerseys]},
--                first: 'home'|'away', toss?: {winner, choice},
--                events: [{t:'rally', winner, kind, served?} |   -- kind 'rot' = served out of order (2026-12-05) {t:'to', team} |
--                         {t:'sub', team, pos, inN} | {t:'pen', team, code, player}],
--                notes: [{txt, at, sc: {home, away}}],     -- typed comments (see note below)
--                done }] }
--
-- Comments: `notes` is free text typed by the scorer. Ben (2026-12-04): comments are saved;
-- the scorer refers to players by number in them, never by name. The database checks
-- every other field (numbers, jerseys, fixed words) but cannot read the comment text.

alter table scorebook.teams add column if not exists sport text not null default 'basketball';

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'teams_sport_known') then
    alter table scorebook.teams add constraint teams_sport_known check (sport in ('basketball', 'volleyball'));
  end if;
  -- 'vb' is the volleyball app pages' prefix (/vb/live, /vb/game/<id>), so no team may use it.
  if not exists (select 1 from pg_constraint where conname = 'teams_slug_not_vb') then
    alter table scorebook.teams add constraint teams_slug_not_vb check (slug <> 'vb');
  end if;
end $$;

create or replace function scorebook.vb_jersey(v jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select jsonb_typeof(v) = 'string' and (v #>> '{}') ~ '^[0-9]{1,2}$';
$$;

create or replace function scorebook.vb_side(v jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select jsonb_typeof(v) = 'string' and (v #>> '{}') in ('home', 'away');
$$;

create or replace function scorebook.vb_short_text(v jsonb, n int)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select jsonb_typeof(v) = 'string' and char_length(v #>> '{}') <= n;
$$;

-- One volleyball set: lineups of six jerseys, events, notes. Only known keys and values.
create or replace function scorebook.vb_set_ok(s jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select jsonb_typeof(s) = 'object'
    and not exists (select 1 from jsonb_object_keys(s) k where k not in ('lineup', 'first', 'toss', 'events', 'notes', 'done', 'started'))
    and jsonb_typeof(s->'lineup') = 'object'
    and not exists (select 1 from jsonb_object_keys(s->'lineup') k where k not in ('home', 'away'))
    and not exists (
      select 1 from jsonb_each(s->'lineup') as l(side, list)
      where jsonb_typeof(l.list) <> 'array' or jsonb_array_length(l.list) <> 6
         or exists (select 1 from jsonb_array_elements(l.list) j where not scorebook.vb_jersey(j)))
    and (s->'first' is null or jsonb_typeof(s->'first') = 'null' or scorebook.vb_side(s->'first'))
    and (s->'done' is null or jsonb_typeof(s->'done') = 'boolean')
    and (s->'started' is null or jsonb_typeof(s->'started') = 'boolean')
    and (s->'toss' is null or (
      jsonb_typeof(s->'toss') = 'object'
      and not exists (select 1 from jsonb_object_keys(s->'toss') k where k not in ('winner', 'choice'))
      and scorebook.vb_side(s->'toss'->'winner')
      and (jsonb_typeof(s->'toss'->'choice') = 'null' or (s->'toss'->>'choice') in ('serve', 'receive'))))
    and jsonb_typeof(s->'events') = 'array'
    and not exists (
      select 1 from jsonb_array_elements(s->'events') as e(ev)
      where jsonb_typeof(e.ev) <> 'object'
         or exists (select 1 from jsonb_object_keys(e.ev) k where k not in ('t', 'winner', 'kind', 'served', 'team', 'pos', 'inN', 'code', 'player'))
         or not (
              ((e.ev->>'t') = 'rally' and scorebook.vb_side(e.ev->'winner') and (e.ev->>'kind') in ('n', 'ace', 'serr', 'rot')
               and (e.ev->'served' is null or scorebook.vb_jersey(e.ev->'served')))
           or ((e.ev->>'t') = 'to' and scorebook.vb_side(e.ev->'team'))
           or ((e.ev->>'t') = 'sub' and scorebook.vb_side(e.ev->'team') and scorebook.vb_jersey(e.ev->'inN')
               and jsonb_typeof(e.ev->'pos') = 'number' and (e.ev->>'pos') in ('0', '1', '2', '3', '4', '5'))
           or ((e.ev->>'t') = 'pen' and scorebook.vb_side(e.ev->'team') and (e.ev->>'code') in ('Y', 'R', 'DQ', 'DY', 'DR', 'IR')
               and (scorebook.vb_jersey(e.ev->'player') or (e.ev->>'player') in ('', 'coach')))))
    and (s->'notes' is null or (
      jsonb_typeof(s->'notes') = 'array'
      and not exists (
        select 1 from jsonb_array_elements(s->'notes') as n(note)
        where jsonb_typeof(n.note) <> 'object'
           or exists (select 1 from jsonb_object_keys(n.note) k where k not in ('txt', 'at', 'sc'))
           or not scorebook.vb_short_text(n.note->'txt', 200)
           or jsonb_typeof(n.note->'at') <> 'number'
           or jsonb_typeof(n.note->'sc') <> 'object'
           or exists (select 1 from jsonb_each(n.note->'sc') as sc(side, val)
                      where sc.side not in ('home', 'away') or jsonb_typeof(sc.val) <> 'number'))));
$$;

-- Action tracker data (`track`, Ben 2026-12-08; built by trackRecord() in src/volleyball/track.ts): jersey numbers
-- and fixed words only. Applied live 2026-12-08.
create or replace function scorebook.vb_track_event_ok(e jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(jsonb_typeof(e) = 'object' and (
    (e->>'t' = 'sub'
      and not exists (select 1 from jsonb_object_keys(e) k where k not in ('t', 'pos', 'inN'))
      and scorebook.vb_jersey(e->'inN')
      and jsonb_typeof(e->'pos') = 'number' and (e->>'pos') in ('0', '1', '2', '3', '4', '5'))
    or
    (e->>'t' = 'pt'
      and not exists (select 1 from jsonb_object_keys(e) k
                      where k not in ('t', 'srv', 'on', 'rot', 'rally', 'end', 'win', 'at', 'land', 'by', 'num', 'under', 'bhe', 're', 'sc', 'ref', 'bk'))
      and (e->>'srv') in ('us', 'them') and (e->>'win') in ('us', 'them')
      and (e->>'end') in ('ace', 'serr', 'dead', 'land', 'net', 'bhe', 'hand', 'ref')
      and jsonb_typeof(e->'on') = 'array' and jsonb_array_length(e->'on') = 6
      and not exists (select 1 from jsonb_array_elements(e->'on') j where not scorebook.vb_jersey(j))
      and jsonb_typeof(e->'rot') = 'number'
      and jsonb_typeof(e->'sc') = 'object'
      and not exists (select 1 from jsonb_each(e->'sc') as sc(k, v) where sc.k not in ('us', 'them') or jsonb_typeof(sc.v) <> 'number')
      and (e->'at' is null or coalesce(e->>'at' ~ '^(oob:([0-9]|1[01])|net:[012]|post:[01]|other)$', false))
      and (e->'by' is null or (e->>'by') in ('us', 'them'))
      and (e->'num' is null or scorebook.vb_jersey(e->'num'))
      and (e->'under' is null or jsonb_typeof(e->'under') = 'boolean')
      and (e->'bhe' is null or (e->>'bhe') in ('held', 'double'))
      and (e->'re' is null or scorebook.vb_jersey(e->'re') or (e->>'re') = 'team')
      and (e->'ref' is null or (e->>'ref') in ('overlap', 'four', 'backrow', 'other', 'penalty', 'order'))
      and (e->'bk' is null or jsonb_typeof(e->'bk') = 'number')
      and (e->'land' is null or (
        jsonb_typeof(e->'land') = 'object'
        and not exists (select 1 from jsonb_object_keys(e->'land') k where k not in ('side', 'fromNet', 'fromTop'))
        and (e->'land'->>'side') in ('us', 'them')
        and jsonb_typeof(e->'land'->'fromNet') = 'number' and jsonb_typeof(e->'land'->'fromTop') = 'number'))
      and jsonb_typeof(e->'rally') = 'array' and jsonb_array_length(e->'rally') <= 60
      and not exists (
        select 1 from jsonb_array_elements(e->'rally') as c(x)
        where jsonb_typeof(c.x) <> 'object'
           or exists (select 1 from jsonb_object_keys(c.x) k where k not in ('team', 'num', 'hit', 'how', 'with', 'perfect'))
           or coalesce(c.x->>'team', '') not in ('us', 'them')
           or coalesce(c.x->>'hit', '') not in ('serve', 'bump', 'set', 'attack', 'block', 'touch')
           or (c.x->'num' is not null and not scorebook.vb_jersey(c.x->'num'))
           or (c.x->'how' is not null and coalesce(c.x->>'how', '') not in ('spike', 'tip'))
           or (c.x->'perfect' is not null and jsonb_typeof(c.x->'perfect') <> 'boolean')
           or (c.x->'with' is not null and (jsonb_typeof(c.x->'with') <> 'array'
                or exists (select 1 from jsonb_array_elements(c.x->'with') w where not scorebook.vb_jersey(w)))))
    )), false);
$$;

create or replace function scorebook.vb_track_ok(t jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(jsonb_typeof(t) = 'object'
    and not exists (select 1 from jsonb_object_keys(t) k where k not in ('version', 'graded', 'sets'))
    and jsonb_typeof(t->'graded') = 'boolean'
    and jsonb_typeof(t->'sets') = 'array' and jsonb_array_length(t->'sets') <= 5
    and not exists (
      select 1 from jsonb_array_elements(t->'sets') as st(s)
      where jsonb_typeof(st.s) <> 'object'
         or exists (select 1 from jsonb_object_keys(st.s) k where k not in ('lineup', 'first', 'done', 'flip', 'events'))
         or jsonb_typeof(st.s->'lineup') <> 'array' or jsonb_array_length(st.s->'lineup') <> 6
         or exists (select 1 from jsonb_array_elements(st.s->'lineup') j where not scorebook.vb_jersey(j))
         or coalesce(st.s->>'first', '') not in ('us', 'them')
         or jsonb_typeof(st.s->'events') <> 'array' or jsonb_array_length(st.s->'events') > 400
         or exists (select 1 from jsonb_array_elements(st.s->'events') as ev(e) where not scorebook.vb_track_event_ok(ev.e))), false);
$$;

create or replace function scorebook.vb_record_ok(r jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select jsonb_typeof(r) = 'object'
    and not exists (select 1 from jsonb_object_keys(r) k
                    where k not in ('version', 'our', 'names', 'rules', 'start', 'end', 'scorer', 'site', 'sets', 'swap', 'track'))
    and scorebook.vb_side(r->'our')
    and (r->'swap' is null or jsonb_typeof(r->'swap') = 'boolean')
    and jsonb_typeof(r->'names') = 'object'
    and not exists (select 1 from jsonb_each(r->'names') as nm(side, val)
                    where nm.side not in ('home', 'away') or not scorebook.vb_short_text(nm.val, 80))
    and jsonb_typeof(r->'rules') = 'object'
    and not exists (select 1 from jsonb_each(r->'rules') as ru(key, val)
                    where ru.key not in ('bestOf', 'all', 'pts', 'capPts', 'dec', 'capDec', 'tos', 'subs')
                       or (ru.key = 'all' and jsonb_typeof(ru.val) <> 'boolean')
                       or (ru.key <> 'all' and jsonb_typeof(ru.val) <> 'number'))
    and not exists (select 1 from jsonb_each(r) as f(key, val)
                    where f.key in ('start', 'end', 'scorer', 'site') and not scorebook.vb_short_text(f.val, 60))
    and jsonb_typeof(r->'sets') = 'array' and jsonb_array_length(r->'sets') between 1 and 5
    and not exists (select 1 from jsonb_array_elements(r->'sets') as st(s) where not scorebook.vb_set_ok(st.s))
    and (r->'track' is null or scorebook.vb_track_ok(r->'track'));
$$;

create table if not exists scorebook.vb_matches (
  id uuid primary key default gen_random_uuid(),
  season_id uuid not null references scorebook.seasons (id) on delete cascade,
  played_on date not null,
  opponent text not null check (char_length(btrim(opponent)) between 1 and 80),
  site text not null check (site in ('home', 'away')),
  sets_won integer not null check (sets_won between 0 and 5),
  sets_lost integer not null check (sets_lost between 0 and 5),
  finished boolean not null default true,
  record jsonb not null check (scorebook.vb_record_ok(record)),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists vb_matches_season_idx on scorebook.vb_matches (season_id, played_on);

drop trigger if exists vb_matches_touch_updated_at on scorebook.vb_matches;
create trigger vb_matches_touch_updated_at before update on scorebook.vb_matches
  for each row execute function scorebook.touch_updated_at();

-- ------------------------------------------------------------------ access (same as games)

alter table scorebook.vb_matches enable row level security;
revoke all on scorebook.vb_matches from anon, authenticated;
grant select on scorebook.vb_matches to anon, authenticated;
grant insert, update, delete on scorebook.vb_matches to authenticated;
grant execute on function scorebook.vb_jersey(jsonb), scorebook.vb_side(jsonb), scorebook.vb_short_text(jsonb, int),
  scorebook.vb_set_ok(jsonb), scorebook.vb_track_event_ok(jsonb), scorebook.vb_track_ok(jsonb), scorebook.vb_record_ok(jsonb) to anon, authenticated;

drop policy if exists "public read" on scorebook.vb_matches;
create policy "public read" on scorebook.vb_matches for select to anon, authenticated using (true);
drop policy if exists "editors write" on scorebook.vb_matches;
create policy "editors write" on scorebook.vb_matches for all to authenticated
  using (scorebook.is_editor()) with check (scorebook.is_editor());
