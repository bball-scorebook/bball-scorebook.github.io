# Scorebook

**Volleyball** (added 2026-12-04, see `docs/VOLLEYBALL.md`): score live at `/vb/live` on a
laptop (one button per rally; the rally-scoring sheet fills in above the buttons), save the
match to a volleyball team from the end-of-match screen, share `/vb/game/<id>` (QR code,
scoresheet PDF), and coaches see season stats at their team link. Teams get a sport
(Basketball/Volleyball) when created on the Scorekeeper page. The **action tracker** at `/vb/track` (touch screen or iPad)
records how each rally was played and builds the box score and post-game charts (see `docs/VOLLEYBALL.md`).

**Basketball action tracker** (2026-12-09, see `docs/TRACKER.md`): `/track` on a tablet beside the live scorebook,
linked to it with 📡 Tracker. Records passes, shots, rebounds, turnovers and defense by jersey number, checks its score
against the scorebook at the end of each period, and shows the scorebook's time-outs.

Season totals for school basketball teams, built from the paper scorebook.
Each coach gets one page, such as `bball-scorebook.github.io/smith`, with four tabs:

- **Players**: season totals by jersey number, sortable by any column: points, points per game, points per period played, games and periods played, fouls, fouls per period played, games with 4+ fouls, technicals, 2-point and 3-point field goals, free throws and FT %. Tap a player for their game-by-game log.
- **Team**: record, team totals and per-game averages, and the game log.
- **vs. Opponents**: your team beside all opponents combined, per game.
- **By Period**: points scored and allowed in each period, team fouls in each period, and how often each team reached the 5th team foul (sending the other team to the line for two shots).

Players appear only by jersey number. Opponents appear only as one combined team total.

## Jersey numbers

Each team chooses one of two modes:

- `single`: a player wears the same number home and away.
- `home-away`: a player may wear different numbers. The team's `playerLinks`
  list pairs each home number with its away number, so both count as one player
  (shown as `#12 / #21`). An away number with no link is shown as `#21 (away)`.

## Rule profiles

Everything that depends on a league's rules lives in one rule profile per rule set, in
`src/rules/profiles.ts` (tested in `tests/profiles.test.ts`): number and length of periods,
overtime length and how many overtime columns, where halftime falls, period labels,
time-outs (regulation + per overtime, 60/30 split if any), whether team fouls carry into
overtime, the running-clock and no-press rules, and the playing-time tiers (or none).
Live scoring, the filled-in PDFs, past games, coach pages and the tracker read these from
the game's profile instead of hard-coding them. Periods are counted from 0: regulation first,
then the overtime columns.

Each game can carry a rules key (`LiveGame.rules`, `SheetRecord.rules`, `Game.rules`); a game
without one is COMSAC (`comsac-26-27`), which is every game so far. COMSAC games save
exactly as before (the key isn't written for them).

The second profile is Michigan high school varsity (`mhsaa-26-27`, tested in `tests/hs.test.ts`):
four 8-minute quarters, 4-minute overtimes (one OT column shown, a "+" adds OT2 and up to OT4),
five time-outs (three 60-second, two 30-second) plus one 60 per overtime, team fouls carrying
into overtime, and the 40-point running clock from the second half on. There are no no-press
or playing-time rules. In live scoring the team's level picks the rules (7th/8th → COMSAC,
Varsity → MHSAA), and setup has a Rules choice that locks once the game has marks. The
time-out boxes are split into 60-SEC / 30-SEC / OT groups, and dots under each team name in
the score line show the time-outs left (orange = 60, black half = 30).

The filled-in PDF has a high-school layout (`book: 'high-school'` in `src/export/sheetPdf.ts`): our
sheet adjusted, with four quarter columns and one OT column that every overtime shares, quarters
played 1 2 over 3 4, running score 1-120, quarter score boxes beside SCORER/TIMER, time-out boxes
printed 60 60 60 30 30 then a shaded OT 60, and team fouls by quarter with overtime continuing the
4th. Past games from paper take the same Rules choice (set before anything is entered), show
1st-4th + OT with a "+" for more overtimes, and a running score to 120.

## Period numbers

Each game can carry `ourPeriods` and `oppPeriods`: points per period (from the
period score boxes, each minus the one before) and team fouls per period (the
slashed team-foul boxes, 0 to 10: two rows of five per period). The 5th team
foul sends the other team to the line for two shots.

## Scorekeeper

`/scorekeeper` is the scorekeeper's page (sign-in required, editors only):

- set up teams: name, page link, jersey mode and home/away pairs, seasons;
- **+ Add a game** opens the copy-a-paper-sheet page (`/past`, see "Past games" below); that team's season is the
  one "This season's players" loads from. Submitting goes through the review screen (checks from `src/stats/validate.ts`).
- **Photo scanning is shelved** (Ben, 2026-12-09: the readings need more training on the scorebook first). The code
  stays: `SCANNING = false` in `src/components/keeper/GameEditor.tsx` hides the scan buttons and the "Photos come from"
  choice; the `scorebook-scan` Supabase function (OpenAI) is still deployed. The notes below describe it when it's on.
- (scanning, when on) photograph our page (and optionally the opponent's); the photo is read by OpenAI through the
  `scorebook-scan` Supabase function; review the numbers, correct, and save;
- **older 4-quarter book** (games kept before the Norup book): pick "Older book" above
  the scan buttons (remembered on that device). Points come from the marks in the period
  columns (2, 3; a filled dot = made free throw, a circled X = missed), because the scoring
  summary is usually blank there. The hand-drawn line in the 2ND QTR column splits periods
  2 and 3; 3RD QTR = period 4, 4TH QTR = period 5. Team fouls: rows 1st-4th Q = periods
  1-4, the tally at the bottom = period 5. Periods played = strokes through QUARTERS
  PLAYED (1Q = period 1; in 2Q a / = period 2, a \\ = period 3, an X = both; 3Q = period 4;
  4Q = period 5). Points and fouls per period count only games where periods played was recorded;
- edit or delete games.

## Live scoring

`/live` keeps a game on a laptop during play, alongside the paper book:

- before the game: date, both teams, jersey numbers and (optional) names;
- pick the period at the top; each click lands in that period. Above a player's
  dashed line adds a 2 (click again for 3, again to remove); below it adds a free
  throw (click for made, again to remove). Fouls, technicals, periods played,
  time-outs, coach technicals and POB are clicks too. Undo (or Ctrl/Cmd+Z) reverses
  the last click;
- totals, FT %, the running score, period scores and team fouls fill themselves in,
  with alerts for the 5th team foul, 4 and 5 personal fouls, and the last time-out;
- works offline after one online visit (`public/sw.js`); every click is saved on
  the laptop (`src/live/storage.ts`). **Submit** opens the usual review screen and
  sends players as jersey numbers only; player names never leave the laptop. The
  coach, scorer and timer names typed in setup (adults) go with the saved sheet, so
  the website's scoresheets show them too.

- **Possession:** before the game the panel reads TIP-OFF; clicking the team that
  won sets the possession arrow (beside the scoreboard) toward the other team.
  JUMP BALL → "{Team}'s ball" → pick the time on the clock wheels → "{Team} has
  in-bounded the ball" flips the arrow. Periods 2-5 start with "…in-bounded the
  ball at start of quarter" at full time (periods 1-3: 4:00, 4-5: 6:00).
  Overtime (3:00) starts with a new jump ball, which resets the arrow (NFHS).
  Every entry fills the POB strip and log automatically.
  **Our team:** setup starts with a pick list of the teams we keep the book for,
  saved on this laptop. A new team needs school, mascot, grade (7th/8th), Boys/Girls, season and
  home and away uniform colors; its name is built from those ("Norup Hawks 8th Grade Boys
  BBall 26-27"). Season offers two choices from the game date: Aug-Dec 2026 gives
  26 or 26-27; Jan-Jul 2027 gives 26-27 or 27. New games start with the team used
  most recently, but only within the same school year (Aug-Jul); otherwise setup
  asks whether this is a new team. The uniform color follows Home/Away. A saved
  team shows a one-line summary with "Edit team details". At submit, the website
  team and season used last time for that team are picked automatically.
  Setup collects each team's school, mascot and uniform color, then asks how the
  strip identifies the teams: tabs for School (default), Mascot and Uniform color
  show both teams' words and initials. A tab where both start alike shows a
  warning; if all three match, the strip uses H (Home) and V (Visitor). The
  scorekeeper locks the choice in before scoring starts; each game starts
  unlocked. The letters are saved with the submitted sheet, so the website's PDF
  matches the laptop's. On the PDF, POB entries 1-20 go on the home team's sheet; the visitors' strip holds 21-40.
- **COMSAC playing time** (`src/live/rules.ts`): limits follow the players here today
  (setup's "Here" checkboxes): 15+ players, 1 first-half period and 3 in the game;
  11-14, 2 and 3, never the 1st and 3rd; 8-10 (and fewer), 2 and 4, never the 1st and
  3rd unless extenuating circumstances were explained to the opposing coach (setup
  checkbox). Overtime counts as the 5th period. An injury ("injured?" on a player's
  row) takes the player off the roster from the next period, which can relax the
  limits; fouling out does not. Scoring or fouling marks a player as played.
  Technicals count toward 5 fouls; 2 technicals eject.
- **Warnings:** a red bar ("Tell the officials", until "Officials told") for illegal
  play, foul-outs, ejections and 2 coach technicals; then an orange card ("Done")
  for the 4th team foul (light the bonus for the other team once that foul's penalty is done:
  NFHS has the bonus display go on after the penalty for the 4th team foul has been administered),
  the 5th team foul, and running clock on/off at a 20-point lead. Badges for a running clock and a 15+ second-half lead (no backcourt press);
  rows turn amber at 4 fouls and red when out; ineligible players show a red ✕.
  "⚠ Try the warnings" on the live page opens a demo game with buttons for each.
- **Team fouls** count every player foul and technical plus coach/bench technicals (NFHS 4-8-2), and reset every period, overtime included (COMSAC 6e). Time-outs fill boxes 1-4 in regulation;
  the shaded 5th box is for overtime only. Clicking a time-out box opens the same
  clock wheels as a jump ball to record the time left; the scoresheet shows the
  period on the first line (1P) and the time on the second (2:41); overtime
  time-outs show only the time.
- **Scoresheets (PDF):** both teams' pages drawn in the printed layout and filled
  in (`src/export/sheetPdf.ts`), with or without player names. Works offline.
- **Saved record:** submitting also saves the full click record with players by jersey
  number only, plus any coach, scorer and timer names (`staff`) (`SheetRecord` in `src/live/game.ts`, the `sheet` column), so coach pages
  offer the same filled-in sheets ("Sheets" in the Team tab's game list).

- **Game page:** every saved game has a public page, `/game/<id>` (the long
  random database id, so it is reached only by link). It shows the score, period
  scores, both teams' box scores by jersey number and a **Download scoresheets**
  button. After a live game is submitted, the scorekeeper screen shows the link
  and a QR code for the visiting coach; the live game list and the Team tab link
  to it too. `public/404.html` turns the short `/game/<id>` link into the app route.

- **Backups (Ben, 2026-12-11):** while a game is going, the laptop sends a copy to the website every 2 minutes
  and at once after a period change or a time-out (`src/live/backup.ts`, `src/components/live/Backup.tsx`,
  `src/data/backup.ts`), so a broken laptop doesn't lose the game. Numbers only, like a submitted game (the sheet
  record plus the game's state: period, possession step, warnings dealt with, absent players by number, POB letter
  choice, our team's name and colors); player names stay on the laptop. Needs internet and the Scorekeeper sign-in
  on that laptop (the badge beside "Online" says so); offline it catches up when the connection returns. Practice
  games, the warnings demo and past games aren't backed up. The `/live` list shows "Backed up on the website" to open
  a copy on this laptop (our names come back from this laptop's saved team, by number) or delete it; submitting a
  game deletes its backup. Database: `scorebook.live_backups` (editors only, never public; checked by
  `sheet_has_no_names` and `backup_state_ok`).

The rules live in `src/live/game.ts` (tested in `tests/live.test.ts`).
**Practice game (sample rosters)** on the `/live` page starts a game with two invented
teams of ten (`src/live/samples.ts`) for trying it out.

## Past games (copy a paper sheet)

**This season's players** (Ben, 2026-12-09): the roster can load everyone who has played for a website team this
season (pick the team and season once; it's remembered and loads by itself into an empty roster). Names come from the
laptop's saved teams where a number matches. With home/away jerseys, only numbers worn at the same site. Take off
anyone who didn't play with × (no question asked unless the player already has marks).

`/past` (buttons: "+ Add a game" on the Scorekeeper page, "Past game" on `/live`)
recreates an old paper scoresheet on the laptop, for games that weren't scored live:

- **Player marks by period, in any order:** click a player's period box, then +2 / +3 /
  FT made / FT missed (keys 2, 3, 1, 0; Backspace removes the last mark in that box;
  arrows, Tab and Enter move). Periods played are their own boxes (1-5, OT); nothing is
  ticked for you, so the check can catch a sheet that scores a player in a period not marked.
- **Fouls** are counts (P1-P5, T1-T2, coach T1-T3) with no period, as on paper. **Team fouls** are
  entered by period, as kept on paper. **Running score:** click the numbers slashed on
  the sheet; it is its own record, not built from the baskets.
- **Opponent:** final score, plus team totals if wanted. The PDF is our page only.
- **Checks (flag, never fix):** running score end vs. player marks, running-score jumps
  of more than 3, team-foul total vs. players' fouls (personal + technical) plus coach technicals, marks with
  no periods played, points in a period not marked as played, marks for a number no
  longer on the roster. Points by period and the score boxes are shown to compare with
  the sheet.
- Saved on the laptop like live games (`LiveGame.past`); submitting uses the same review
  screen. The saved `sheet` record carries `past: { running, teamFouls }` (whole numbers
  only; the database enforces it), so the website's Scoresheets PDF matches.
- **Player totals** ("What does the paper sheet have?"): for a sheet with each player's
  totals but nothing reliable by period (e.g. an away scorekeeper's sheet). Checkboxes say
  what the sheet kept beyond points: "2s, 3s and free throws" and "Personal fouls and
  technicals". One row per roster player with a Played box (everyone is assumed to have
  played) and a column per ticked stat; with shooting unticked, points are typed. Submitted
  player lines carry `kept: { shooting, fouls }` (plus `points` only when shooting wasn't
  kept), periods 0, and no period numbers. Stats (`src/stats/season.ts`): each stat counts
  only where kept (`keptShooting`, `keptFouls`; `TeamSummary.ourShootingGames` /
  `ourFoulGames`); these games never count in periods, PTS/PER, PF/PER or By Period. Coach
  pages show "—" for what wasn't kept. The record carries
  `past.totals: { kept, players: [{ jersey, ...kept numbers }] }`; the PDF fills the
  summary columns (or just TP) and the foul boxes. Older points-only games (laptop
  `mode: 'points'`, record `past.points`) are read as totals that kept nothing else
  (`upgradePast`, `parsePast`).

## Filled-in PDFs

The TEAM box gets our full team name (the website team's name, or the laptop's saved team,
else school + mascot); the opponent's page gets their school + mascot. DATE reads like
"Fri, Nov 20, 2026 · Away at Eastview", and the footer adds the final score.

A live-scored game's PDF has a third page, **running score with scorers** (Ben, 2026-12-11):
each team's running-score grid with the scorer's jersey number under every total reached and a
bar after the last total of each period, as some official books keep it. Jersey numbers only, so
the website's copy has it too. Past games from paper don't get it (their running score has no
scorers).

Each player's two technical boxes hold just a T at the left (printed book and PDF), so the
period of a technical can be written beside it; the PDF writes it (e.g. "3P", "4Q").

## Printable scorebook

`print/` holds the Python scripts that draw the paper scorebook and the finished
24-page PDF. See [print/README.md](print/README.md).

Connecting a Supabase project is described in [docs/SETUP.md](docs/SETUP.md).
Without it, the site still shows the two sample teams.

## Backend

- `supabase/scorebook_setup.sql`: the `scorebook` schema (public read, editor-only
  write, no player-name fields allowed; only the `staff` part of the sheet may hold
  coach, scorer and timer names), tested against local Postgres in `tests/database.test.ts`.
- `supabase/functions/scorebook-scan/`: reads one page photo with OpenAI vision.
  Only editors may call it. The shared request/response shape and the mapping from
  a scan to a draft game are in `src/scan/`.
- `.github/workflows/keep-awake.yml`: a small read every few days so the free
  Supabase project does not pause.

## Development

Node.js 22.18 or newer.

```sh
npm ci
npm run dev        # local site
npm test           # calculation and scoresheet-check tests
npm run build      # typecheck and production build in dist/
```

## Deployment

Pushing to `main` runs `.github/workflows/deploy-pages.yml`, which tests,
builds and publishes to GitHub Pages. In the repository settings, **Pages →
Build and deployment → Source** must be **GitHub Actions**.

The site uses hash routes (`/#/smith`). `public/404.html` turns a clean link
like `/smith` into the hash route, so coaches can be given short links.

## Project layout

```text
src/stats/       Pure data model, season totals and scoresheet checks (no React)
src/data/        Team data: sample teams, Supabase client, row mapping, editor writes
src/scan/        Scan shape, scan-to-draft mapping, photo shrinking
supabase/        Database setup SQL and the scan function
print/           Printable scorebook: PDF scripts and the finished book
src/pages/       Home page and coach season page
src/components/  The three tabs and formatting helpers
tests/           node --test tests for the calculations and checks
```
