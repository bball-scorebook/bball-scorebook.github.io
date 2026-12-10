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
