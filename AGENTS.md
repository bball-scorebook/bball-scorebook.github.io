# Working on Scorebook

Read README.md first. Rules for any change:

- **No names, ever, on the website or in the database.** Players are stored and shown only by jersey number. Names typed for live scoring (players, coaches, scorer, timer) stay on the laptop and may appear only in a PDF made there. The saved `sheet` record holds jersey numbers only; the database enforces it.
- **Opponents are team totals only.** Never store or show individual opponent players.
- **Keep `src/stats/` pure.** No React, browser, network or database code there; every calculation in it has a test in `tests/`.
- **Scoresheet checks flag, never fix.** `checkGame` reports problems for a person to correct; it must not change data.
- **Secrets stay server-side.** The OpenAI key lives only in Supabase function secrets. Never put provider keys in browser code or `VITE_*` variables; those are public.
- **Sample data stays labeled.** Invented teams carry `sample: true` and the page says so.
- Before pushing: `npm test` and `npm run build` must pass.
