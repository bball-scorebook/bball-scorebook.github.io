# Volleyball on the scorebook site (plan, branch `volleyball`)

Started 2026-12-04. The working prototype is a claude.ai artifact, "Volleyball Live Scorebook"
(one HTML page; matches saved in that browser). This branch moves it onto the site step by step.
Nothing here is on `main` or in the live database yet.

## Done on this branch

- `src/volleyball/match.ts`: the match model, ported from the prototype. Replays the scorer's
  button record (rally won, ace, unsuccessful serve, time-out, sub, penalty) into the sheet marks,
  score, serving order, sub colours, comments and set/match results. League rules (Ben):
  all 3 sets played; 25 / 25 / 15, win by 2, capped at 28 / 28 / 18; set 3 serve: the team that
  lost sets 1 and 2 serves, a 1-1 tie goes to a coin toss.
- `src/volleyball/stats.ts`: stats mined from the rally log. Per player (jersey numbers):
  serves, good, missed, serve %, aces, point-scoring %, best serving run, +/- while on court,
  sets played/started, subs in/out and for whom, cards. Per team: record, sets, points,
  sideout %, point-scoring %, results by rotation, longest run, biggest comeback.
- `supabase/volleyball_setup.sql` (DRAFT, not applied): `teams.sport` ('basketball' default,
  'volleyball'), the `vb` slug reserved, and `scorebook.vb_matches` (one row per match, the
  full button record in `record`, checked so it can only hold jersey numbers, fixed words,
  numbers and the typed comments). Same access as games: anyone reads, editors write.
- Coach page and match page (React): `/<slug>` shows `VbSeasonPage` for a volleyball team
  (`TeamRoute` asks `getVbTeam` first, then falls back to the basketball page; before the SQL
  is applied that query simply fails and basketball pages are unaffected). `/vb/game/<id>`
  shows `VbGamePage` (score, set scores, team stats, both box scores, share QR). Sample at
  `/sample-vb` and `/vb/game/sample-vb-m1` (invented, labeled), linked from the home page.
- Tests: `tests/volleyball.test.ts` (a hand-worked rally sequence, caps, set-3 serve, sub
  colours, comments, season totals) and `tests/volleyball_db.test.ts` (the SQL in a local
  Postgres: runs twice, editors only, names refused).

## Still to do

1. Apply the SQL (needs Ben's go-ahead; through the Supabase connector with `execute_sql`,
   never `apply_migration`, because the project is shared with Modern League). Re-run
   `volleyball_setup.sql` after any re-run of `scorebook_setup.sql` (that one revokes function grants).
2. Port the scorer UI to React: `/vb/live` (setup, lineups with roster chips, coin toss,
   the live sheet with buttons below, comments, undo), saving every press on the laptop.
3. Submit: the review screen, then save to `vb_matches`; show the game link and QR code.
4. Scoresheet PDF on the match page (two sets per landscape page, comments under each set,
   key at the bottom). `public/404.html` already passes `/vb/game/<id>` through.
5. Coach page polish once real matches exist (player match log, as in the prototype).
6. Scorekeeper page: create volleyball teams (sport picker), seasons, edit/delete matches.
7. PDF: draw the sheet with jsPDF like `src/export/sheetPdf.ts` (the prototype rasterised
   the page with html2canvas; vector drawing is sharper and smaller).

## Open questions for Ben

- Comments are free text: allow them in the database (scorer's responsibility not to type
  player names), or keep them on the laptop only?
- Addresses: `/vb/live` and `/vb/game/<id>` on this site, and coach pages at `/<slug>` like
  basketball (e.g. `/norup-8th-girls-vb`)? The site is still called "bball-scorebook".
- Kills, digs, blocks and passing will come from a sister app later (Ben, 2026-12-04);
  `vb_matches` can take its data in another column then.
