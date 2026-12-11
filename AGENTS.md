# Working on Scorebook

Read README.md first. Rules for any change:

- **No player names, ever, on the website or in the database.** Players are stored and shown only by jersey number. Player names typed for live scoring stay on the laptop and may appear only in a PDF made there. The adults typed in live setup (each team's coach, the scorer, the timer) are the one exception (Ben, 2026-12-03): they are saved in the sheet record's `staff` part and appear on the website's scoresheet PDFs. The database enforces both.
- **Opponents:** season stats use opponent team totals. Individual opponent players may appear only by jersey number (filled-in sheets, a game page's box score); never by name.
- **Keep `src/stats/` pure.** No React, browser, network or database code there; every calculation in it has a test in `tests/`.
- **Scoresheet checks flag, never fix.** `checkGame` reports problems for a person to correct; it must not change data.
- **Secrets stay server-side.** The OpenAI key lives only in Supabase function secrets. Never put provider keys in browser code or `VITE_*` variables; those are public.
- **Sample data stays labeled.** Invented teams carry `sample: true` and the page says so.
- **Rules come from the rule profile.** Period counts and lengths, overtime, halftime, time-outs, the bonus/foul reset, running clock, no-press and playing-time limits are read from the game's profile (`src/rules/profiles.ts`); don't hard-code COMSAC numbers. A game without a rules key is COMSAC.
- Before pushing: `npm test` and `npm run build` must pass.
