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
- `supabase/volleyball_setup.sql` (APPLIED to the live database 2026-12-04 after Ben's go-ahead; verified: both basketball teams `sport = basketball`, RLS on, a name in a record refused): `teams.sport` ('basketball' default,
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

## Built 2026-12-04 (second pass)

- `/vb/live` (`src/pages/VbLivePage.tsx`, sheet `src/components/vb/VbSheet.tsx`, styles
  `src/components/vb/vbapp.css` scoped under `.vbapp`): match list, new match (saved team
  rosters on the laptop), lineups with roster chips, set-3 coin toss / losing-team serve,
  the live sheet with buttons below, sub and penalty dialogs, comments with the score,
  undo, swap sides, end of match: scoresheet PDF and "Save to the website" (sign in on the
  Scorekeeper page first; picks a volleyball team and season; remembers it per laptop team),
  then the match page link and QR code. Laptop storage: `src/volleyball/storage.ts`.
- PDF: `src/export/vbSheetPdf.ts`, drawn with jsPDF (vector), two sets per landscape page,
  comments under each set, key at the bottom. Also on the match page.
- Scorekeeper page: new teams choose Basketball or Volleyball; a volleyball team shows its
  matches (match page, delete) and a link to `/vb/live`.

## Setup, lineup cards and known numbers (Ben, 2026-12-05)

- New match = teams only: our team (saved teams offered; school, mascot, optional label such as
  "8th Grade Girls", button color), opponent (school, mascot, color), home/visitor, date, site,
  scorer, format. Team name shown everywhere = "School Mascot".
- Lineup cards page (before every set): a card per set (all sets of the format) with I-VI for
  each team (`VbLive.plan`), "Same as set N" copy links, the first-serve / coin-toss question
  on the current set's card. "Start set N" is enabled only when both set-N cards hold six
  different numbers and first serve is set. After a set ends the cards reopen; the next set's
  card (if filled earlier) becomes its lineup. Played sets show read-only (fix via the sheet).
- Known uniform numbers (bottom of the cards page): every number from the cards, lineups, subs
  and the "Add numbers" field, per team; these are the sub choices (chips), with a field in
  the sub window for a number not seen yet (it then becomes known). Our team's known numbers
  are saved with the laptop team and grow across matches (`rememberOurs`); the opponent's stay
  with the match (`oppRoster`).

## Corrections and serve order (Ben, 2026-12-05)

- Reversed call: when the serve prompt follows a sideout, a small "Oops: call reversed, {serving team}
  gets that point" button replaces that last rally with a point for the team that was serving
  (they keep serving; no prompt, since their turn was already confirmed).

- Fixing mistakes without losing anything: tap a number in a PLAYER'S # box on the sheet.
  A starter opens "Fix lineup" (six numbers in serving order for that set); a sub opens
  "Fix this substitution" (change the number or remove the sub). Every recorded rally stays;
  the sheet re-draws (marks follow serving positions, so the right players get the points).
- Serve-order check at every new service turn (and the first serve): "{server's score}
  serving {receiver's score} · #N set to serve", shown in place of the scoring buttons (both
  scores beside it; the sheet and lineups stay visible and fixable) and must be answered
  before scoring continues (Ben, 2026-12-05): big "#N is set to serve", small "Other teammate is set to serve"
  and "Cancel" (= #N). Enter and Esc also confirm #N. A sub into the serving spot asks again.
  Other teammate → red warning (be ready to tell the referee; optional "who is serving?").
  The next rally button press asks "Confirm out-of-order server" or "Actually, #N served
  this point" (records the rally normally). Confirm → "Inform the referee": "Referee was
  notified: point to {opponent}" records `{t:'rally', kind:'rot', winner: opponent,
  served?}` (loss mark, point and serve to the other team, auto comment, no serve stat), or
  "Scorekeeper error" (only while that serving spot hasn't served yet this set,
  `firstTurnForPosition`): the rally stands as pressed and the lineup fix opens, pre-filled
  with the actual server swapped into the spot.
- Database: `vb_set_ok` allows rally kind 'rot' and a `served` jersey (applied live 2026-12-05).

## Sub colours on marks (Ben, 2026-12-05)

- A sub's colour (red, blue, green) goes on the marks only while that sub is serving (points,
  loss marks, T/TX). The circled sideout point that lands in a sub's row is black: the sub hasn't
  served yet.

## Mark shapes (Ben, 2026-12-05)

- Ace: the superscript A sits a little lower so it doesn't touch the top of the cell.
- Loss of rally, end of service: a line running into a black bar that fills the right edge of the
  cell, top to bottom.
- Unsuccessful serve: a line running into the crossing of a tall X that spans nearly the full
  cell height (a crossed-out symbol, not a typed X). Same shapes in the PDF and the key.

## PDF fonts (Ben, 2026-12-05)

- The PDF embeds the app's fonts (`src/export/pdfFonts.ts`, files in `src/export/fonts/`, SIL Open
  Font License): Archivo Narrow Medium and Bold for the sheet, Archivo Black for the SET number and
  position numerals. Falls back to Helvetica if they can't load. Marks are sized like the app (16px in
  a 24px cell) and the ace A sits against its number. The fonts are cached for offline use after
  the first PDF made online, like the PDF tool.

## Illegal substitutions (Ben, 2026-12-05)

- Illegal under NFHS (MHSAA, no league change): the 19th team sub in a set; a player entering a
  different serving position than the one they played earlier in the set; a player disqualified
  earlier in the match. A player already on the court is blocked outright.
- The sub window shows the reason in red. "Record sub" then opens a red alert that only closes
  through its buttons (the alert says "the referee": the league has only a first referee, no R2): Refused + delay card, choose another player; Refused + delay card, no sub;
  Referee allowed it (sub recorded, comment added); Cancel: I entered it wrong (back to the sub
  window, nothing recorded).
- A refusal records the team's next delay card for that set: Delay Y the first time, Delay R
  (point to the opponent) after that, plus a comment with the reason. Undo removes the card or sub
  and its comment together. Delay suggestions in the penalty window now count per set.

## Still to do (older list, mostly done above)

1. (Done 2026-12-04.) Re-run `volleyball_setup.sql` after any re-run of `scorebook_setup.sql`
   (that one revokes function grants). Use `execute_sql`, never `apply_migration` (shared project).
2. Port the scorer UI to React: `/vb/live` (setup, lineups with roster chips, coin toss,
   the live sheet with buttons below, comments, undo), saving every press on the laptop.
3. Submit: the review screen, then save to `vb_matches`; show the game link and QR code.
4. Scoresheet PDF on the match page (two sets per landscape page, comments under each set,
   key at the bottom). `public/404.html` already passes `/vb/game/<id>` through.
5. Coach page polish once real matches exist (player match log, as in the prototype).
6. Scorekeeper page: create volleyball teams (sport picker), seasons, edit/delete matches.
7. PDF: draw the sheet with jsPDF like `src/export/sheetPdf.ts` (the prototype rasterised
   the page with html2canvas; vector drawing is sharper and smaller).

## Action tracker `/vb/track` (Ben, 2026-12-07/08)

A companion to the scorebook for a touch screen or iPad (mouse works): records how each rally was played,
for OUR team by jersey number and the opponent by kind of hit only. All data is for post-game analysis by
the coaches. Saved on the device after every tap (`src/volleyball/trackStorage.ts`), works offline like `/vb/live`.
Prototype: claude.ai artifact "Volleyball Action Tracker".

- Code: `src/volleyball/track.ts` (model, replay, kill/block/ace/pass-grade rules, log text),
  `src/volleyball/trackStats.ts` (box score and team stats), `src/volleyball/trackSample.ts` (labeled sample),
  `src/components/vb/TrackCourt.tsx` (the court), `src/components/vb/TrackCharts.tsx` (charts),
  `src/pages/VbTrackPage.tsx`, styles `src/components/vb/vbtrack.css`. Tests: `tests/track.test.ts`.
- Court (Ben's sketch): full court, OUR team on the right; players in positions I-VI (Roman numerals); 3 NET
  buttons, 2 POSTs (always out), 12 OUT buttons; opponent BUMP / SET / ATTACK / TOUCH / BHE; a COURT button
  (ball landed in, untouched) on each side; bench and SUB under our half (grayed out once linked to the scorebook).
- Lineup per set = serving order I-VI as on the lineup card (the scorebook's order); a team receiving first
  starts with card I in position II. Each point stores the serving team, our six on the court and the rotation.
- Flows: tap the server (or OPP SERVE) to start the rally (Ben, 2026-12-08; no menu); the receiving side then
  pulses. Where the serve went: OUT/NET/POST = serve error, SERVE FAULT button (foot fault etc.), COURT on the
  receiving side = ace (place the X), a receiver's contact = in play (first contact after a serve offers no
  ATTACK/BLOCK); opponent ACE: place the X where it landed, then tap who should have taken it (the nearest is
  ringed) or TEAM; players: BUMP, SET, ATTACK (SPIKE / TIP), BLOCK (front row only: then the neighbouring front-row
  player(s) pulse, ALONE / DONE; triple blocks only around III), TOUCH, BHE (HELD lift/carry/throw, DOUBLE contact);
  setup option "Grade perfect passes" adds a green PERFECT toggle on serve receive.
- Opponent side (Ben, 2026-12-08): two buttons. RECEIVED = they controlled it (stored as their bump), which opens a
  tray: SPIKE / TIP / FREE ball / BHE (HELD or DOUBLE; the whistle was on that contact, so on serve receive it's our
  ace). OUT / NET / COURT still work after RECEIVED: the rally ended on their side, their error (no ace, no kill).
  Tapping our player after RECEIVED means it came over as a free ball. TOUCH = uncontrolled (block, deflection,
  shank): TOUCH then OUT / COURT after our serve is our ace, after our attack our kill.
- Fewer taps (Ben, 2026-12-08): one tap on the court places the landing X and records it (no confirm; Undo fixes it;
  the X fades out); the player menu shows the suggested action (1st contact of our possession BUMP, 2nd SET, 3rd
  ATTACK; a block isn't a hit) bigger and always in the middle of the fan.
- Practice (Ben, 2026-12-08): `/vb/live` "Practice match (sample teams, tracker code ready)" makes two full teams, all three
  lineup cards, set 1 under way, and a link code, with the 📡 panel open. The tracker's Link card lists scorebook
  matches with a code on the same device (one-tap link, e.g. two windows on one laptop).
- REF button (Ben, 2026-12-08; top-left corner, always available): who committed the fault (OUR TEAM / OPPONENT),
  then OVERLAP / FOUR HITS / BACK ROW / OTHER; the point goes to the other team (rally kept if one was in play).
  Overlap by the receiving team = ace for the server + team reception error; by the serving team = team serve
  error; the others count as "referee calls against" (Sideout tab). Linked, the scorebook also sends this set's
  no-rally points (penalty points, out-of-turn serves) and the tracker adds them itself (`applyBookPoints`), matching
  a SERVE FAULT already tapped for the same score instead of doubling it (`bk` = the scorebook's rally number).
- Rules (agreed with Ben): last team to touch loses a dead ball. Kill = attack that wins the point untouched or
  after the other team only TOUCHED it. Block point: same with a block (solo or assisted). Attack error = attack
  that ends the rally against the attacker, or is blocked for a point. Ace: ACE pressed, or the receiver's first
  contact was an uncontrolled TOUCH and the rally was lost before the ball came back, or a BHE on that first
  contact; the reception error goes to that receiver (one per ace; TEAM when it fell between two). Dig = first
  contact after the other team's attack (not a block) that keeps the ball in play. Assist = the contact just
  before a teammate's kill. Free ball = a bump or set the other team plays next (derived, no button).
  Pass grades: 0 reception error, 1 no attack came from it, good (2+) led to a set and an attack, 3 = good and
  PERFECT; the 0-3 rating counts only matches with PERFECT grading on; good-pass % counts every match.
- Charts: box score (Att K E Pct | A | SA SE | R RE Good Rtg | D | BS BA | BHE), sideout & rotations
  (sideout %, point-scoring %, first-ball kill %, transition kills, free balls, good-pass %, W-L by rotation),
  serve misses, untouched landings, attacks. Sample at `/vb/track/sample`.
- Flip sides (Ben, 2026-12-08): turns the court view 180° (our team on the left); the data never changes. Our team
  is on the right by default (Ben); a new set keeps the last set's choice. The opponent's name (from the scorebook
  once linked, or setup) is written on their half.
- Link (Ben, 2026-12-08): `/vb/live` → 📡 Tracker → Make a link code (six letters, `VbLive.linkCode`); the tracker
  types it (Link to the scorebook). PeerJS (`peerjs`, free cloud pairing server; WebRTC data channel), code in
  `src/components/vb/useLink.ts`; messages and `linkState` / `applyHostState` in `src/volleyball/link.ts`.
  The scorebook sends names, roster, our lineups, our six in court positions I-VI, server, rotation and the
  official score; the tracker takes its sets from it, uses the scorebook's six/server (kept fixed during a rally
  being recorded), grays out SUB and End set, and shows "Here" vs "Scorebook" scores. Catching up (Ben,
  2026-12-08): the scorebook also sends our six/server/rotation before every rally of the set (`cur.hist`), and the
  tracker shows the one for its OWN point count (`linkSpot`), so a tracker behind the scorebook (e.g. the scorekeeper
  tapped Unsuccessful serve first) still shows the server of the rally it has yet to record ("Scorebook (1 ahead)").
  The scorebook never adds rallies to the tracker; its no-rally points wait until the tracker reaches them. The tracker sends its data
  (`trackRecord`) after every change; the scorebook keeps it in `match.track` and saves it with the match.
  For local tests, `localStorage['vb-link-server']` can point PeerJS at another server (e.g. a local `peer` server).
- Saved with the match: `record.track` (`TrackRecord`), checked by `scorebook.vb_track_ok` / `vb_track_event_ok` in
  `supabase/volleyball_setup.sql` (applied live 2026-12-08). The match page and the coach page show the tracker's
  box score and charts (`src/components/vb/TrackSection.tsx`); the sample team's first two matches carry sample data.

## Decided (Ben, 2026-12-04)

- Comments are saved to the website; the scorer uses player numbers, never names, in them.
- Addresses: `/vb/live`, `/vb/game/<id>`, coach links like `/norup-8th-girls-vb` on this site.
- Volleyball pages show a volleyball tab icon (`public/favicon-vb.svg`, swapped in by `usePageIcon`).

## Open questions for Ben

- Kills, digs, blocks and passing will come from a sister app later (Ben, 2026-12-04);
  `vb_matches` can take its data in another column then.
