# Basketball action tracker `/track` (Ben, 2026-12-09)

A companion to the live scorebook (`/live`) for a tablet or touch screen beside the scorebook laptop (a mouse works
too). Records how each possession was played, for OUR team by jersey number: passes, where shots came from, rebounds,
turnovers, defense, fouls drawn, free throws, held balls, and how long each player holds the ball. The opponent is
recorded as a team. Saved on the device after every tap (`src/tracker/storage.ts`). Prototype: claude.ai artifact
"Basketball Tracker Prototype" (superseded by this page).

- Code: `src/tracker/track.ts` (events, replay, stats, time with the ball, end-of-period check), `src/tracker/link.ts`
  (what the scorebook sends, pure), `src/tracker/court.ts` (the court SVG), `src/tracker/storage.ts`,
  `src/components/tracker/useBbLink.ts` (PeerJS), `src/components/tracker/bbtrack.css`, `src/pages/TrackPage.tsx`.
  Tests: `tests/bbtrack.test.ts`.
- **Layout rule (Ben):** every button sits on the side of the team that does the action. Theirs on the left (dark
  column: their score +2/+3/+1; their defense when we have the ball — rebound, steal, pass stolen, loose ball, charge
  taken, deflection, blocked shot, their foul; their turnovers when they have it — out of bounds, violation, other).
  Ours on the right (players, bench + Sub, Jump ball, Inbound, Our foul; our turnovers on offense, our defense —
  defensive rebound, steal, loose ball, charge taken, deflection, blocked shot — on defense). Court in the middle,
  basket at the top (Rotate turns it), shortened backcourt for inbound spots.
- Pulses: green = has the ball and the basket after a shot; yellow = can receive a pass; orange = choose.
- Flows (see the prototype notes in the project doc `claude/basketball-action-tracker-status.md` for the full list):
  tap a teammate = pass; tap the court = shot (2 or 3 from the NFHS 19'9" arc); basket = made (+2/+3 floats up);
  our player = miss + offensive rebound; blocks leave the ball loose (whoever comes up with it gets the rebound);
  Jump ball = opening tip, or a held ball any time (+ on defense, − on offense) then who gets possession; their 2/3
  sends us to the far-endline inbound; their foul = shooting 2/3 or not shooting (bonus from their 5th team foul).
- **Time with the ball:** every tap carries its time (`at`). The time between taps goes to the state before the
  second: our player holding it live (his holding time), loose ball / shot in the air (ours), their possession
  (theirs); known dead balls count for nobody, and so does the time after a scorebook time-out until the next tap.

## Link to the scorebook

- `/live` → **📡 Tracker** → Make a link code (six letters, `LiveGame.linkCode`); the tracker types it on `/track`
  (or taps the game in "Scorebook games with a code on this device"). The practice game comes with a code.
  PeerJS like volleyball, own room prefix (`bball-scorebook-bb-`). Local tests: `localStorage['link-server']`
  (or `vb-link-server`) can point at a local `peer` server.
- The scorebook sends (`hostState`): team names, date, its clock (`now`), the period, players here today (numbers
  only), our players who can't go in now and why (fouled out, ejected, injured, playing-time limits), its marks with
  their click times, the possession arrow, team fouls this period and the score. Resent on every change and every
  20 s. The tracker then: takes names and roster (roster order fixed once play starts; new numbers join the bench),
  shows the scorebook's score (green = same as the tracker, amber = not), the scorebook's arrow and team fouls,
  stripes players who can't go in, shows a **TIME-OUT** strip for a scorebook time-out until the next tap (never blocks
  recording), and "The scorebook has moved to period N · End Pn here" when the scorebook is ahead.
- The scorebook's mark times are on the laptop's clock; the tracker moves them onto its own with `offset` (laptop
  clock minus tablet clock, measured on every message).
- End of period (or tapping the score): pairs the tracker's baskets with the scorebook's and asks about each
  difference — value ("was it called a 2?"), shooter, tracker only, scorebook only, opponent total. Fix the tracker,
  or keep it (the scorebook needs fixing). **The tracker never changes the scorebook.**
- The tracker sends its whole record (`TrackRecord`: numbers only) after every change; the laptop keeps it in
  `LiveGame.track`. Undo on the laptop keeps the link and the tracker's data.
- Saved with the game (Ben's go-ahead, 2026-12-09; applied live via `execute_sql` and verified): `Mark.at` (click
  time) and the tracker's record as the sheet's `track` part. Checked by `scorebook.sheet_has_no_names`, which now
  allows a numeric `at` on marks and calls `scorebook.bb_track_ok` / `bb_track_event_ok` (every event key and value
  listed; player fields must be 1–2 digit jersey numbers). Past games never carry a tracker record. Nothing shows the
  tracker's stats on the game or coach pages yet.
- Reserved team link: `track` (`TeamSettings` and the `teams_slug_not_track` constraint, applied live).

## Coach pages: the Tracker tab (Ben, 2026-12-10)

`/<team>?tab=tracker` — post-game only, never on the scoresheet PDFs, and **not on the game page** (that link goes to
visiting coaches; this is our scouting information). "Show" picks the whole season or one tracked game.
Code: `src/tracker/analysis.ts` (pure, tests in `tests/bbanalysis.test.ts`), `src/components/TrackerTab.tsx`.
Games carry the record as `Game.track` (from the saved sheet's `track`, `src/data/rows.ts`).

- **Possessions:** a possession lasts until the other team has the ball (an offensive rebound keeps it; a loose ball
  after a block belongs to nobody until someone has it). Each records how it started (tip, their/our turnover,
  defensive rebound, loose ball, after a score, held ball, period start, out of bounds), our five, points,
  second-chance and fast-break points.
- **Team:** points per possession (us/them), possessions, turnover %, offensive rebound % (ours ÷ ours + their
  defensive rebounds), points off turnovers (us/them), second-chance points (after our offensive rebound), fast-break
  points (made within 6 s of a rebound, steal or loose ball), points in the paint (made 2s tapped inside the lane).
- **Players:** minutes (estimated: share of each period's tapped time on the floor × the period's COMSAC length),
  +/- (final basket values after the end-of-period fixes; added/removed baskets left out), PTS, eFG%, TS%, AST, TO,
  A/TO, STL, DEFL, BLK, CHG, held +/−, OREB, DREB, touches, seconds per touch.
- **Lineups:** every five that played together: minutes (share of tapped time), points for–against, +/-, points per
  possession for and against.
- **Shot chart:** team or one player, all periods / halves (P1–P3, P4–OT) / one period, all games or one; zones
  (paint, mid-range, corner 3 = within 14 ft of the baseline, above-the-break 3) with made–attempted and %.
- **Their scoring (one game):** their points by jersey, matched in order with the scorebook's scoring marks of the
  same value in the same period (item 7), and by how their possession started.
- Sample team: games 1–9 carry invented tracker records (`src/data/sampleTrack.ts`) that match each game's player
  lines and period scores exactly.

## Corrections after the game (Ben, 2026-12-10)

The scoresheet is the book of record. Before the Tracker tab shows a game, `correctRecord` (`src/tracker/corrections.ts`,
pure, tests in `tests/bbcorrections.test.ts`) makes the tracker's scoring agree with the submitted sheet and lists
each change as a note ("Matched to the scoresheet: N corrections"; the season view shows the count per game).
Nothing is asked or saved: the tracker's taps stay as they were, and the corrections are worked out again every time,
so a better rule fixes old games too. Games without scoresheet marks aren't checked.

- Fixes and keeps made at the end-of-period check during the game are set aside and worked out again against the
  final sheet (a "keep" never keeps points or the shooter).
- Different value → the sheet's value. A basket only the tracker has → removed. Only the sheet → added (no location,
  no +/-). Their points per period → the sheet's.
- **Different shooter** (field goals): find how the tracker's shooter got the ball (the latest pass, rebound, steal,
  loose ball, tip). Held it `QUICK_MS` (3 s) or less → the wrong number was tapped then: that event is renamed to the
  sheet's scorer, who gets the touch; the passer keeps the assist (a quick "pass" from the scorer himself is dropped).
  Held it longer, or no times → a pass to the scorer wasn't tapped: one is added halfway (time split) and **the
  assist counts** (Ben). If the scorer wasn't on the floor in the tracker, the note says a sub was probably missed.
- A basket with both the shooter and the value wrong (each side has it alone in the period) is treated as the same
  basket, moved and revalued.
- Many corrections in a game means the tracking was hard to keep up with: trust the passing numbers less.
- Sample data: the sample game with a filled-in sheet follows it period by period and has three deliberate slips
  (`sampleTrack(…, slips)`), so the sample coach page shows corrections.
