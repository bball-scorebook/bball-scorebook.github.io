import type { LiveGame, Period, Side } from '../../live/game.ts';
import * as G from '../../live/game.ts';
import { PRACTICE_ROSTERS } from '../../live/samples.ts';
import { eligibility, foulCount, rosterCount, tierNow } from '../../live/rules.ts';

/**
 * The warnings demo: a practice game (15 players vs. 12, so both the 15+ and
 * the 11-14 rules show) with buttons that set off each warning, so the
 * scorekeeper can see them without scoring a whole game.
 */
export function demoGame(id: string, now: Date): LiveGame {
  const extra = (n: number, start: number) => Array.from({ length: n }, (_, i) => ({ jersey: String(start + i), name: `Extra ${i + 1}` }));
  let g: LiveGame = {
    ...G.newGame(id, now), demo: true, usName: 'Demo Hawks', themName: 'Demo Owls',
    teamWords: { mascot: { us: 'Hawks', them: 'Owls' }, color: { us: 'White', them: 'Black' } },
  };
  g = G.setRoster(g, 'us', [...PRACTICE_ROSTERS.us, ...extra(5, 40)]);
  g = G.setRoster(g, 'them', [...PRACTICE_ROSTERS.them, ...extra(2, 50)]);
  g = G.lockTeamLetters(g, 'mascot');
  return G.recordTip(g, 'us');
}

type Apply = (f: (g: LiveGame) => LiveGame) => void;

const jerseys = (g: LiveGame, side: Side) => G.present(g, side).map(r => r.jersey);
/** Players allowed in the current period, so a demo button sets off only its own warning. */
const allowed = (g: LiveGame, side: Side) => {
  const ok = jerseys(g, side).filter(j => eligibility(g, side, j).ok && foulCount(g, side, j) < 3);
  return ok.length ? ok : jerseys(g, side);
};
/** A player with no fouls yet, so each button acts on someone fresh. */
const fresh = (g: LiveGame, side: Side) =>
  jerseys(g, side).find(j => foulCount(g, side, j) === 0 && !g.marks.some(m => m.kind === 'injury' && m.side === side && m.jersey === j)) ?? jerseys(g, side)[0];

const TRIGGERS: { label: string; hint: string; run: (g: LiveGame) => LiveGame }[] = [
  {
    label: '5th personal foul', hint: 'An Owls player picks up 5 fouls.',
    run: g => { const j = fresh(g, 'them'); for (let i = 0; i < 5; i++) g = G.addFoul(g, 'them', j); return g; },
  },
  {
    label: 'Foul out on a technical', hint: '4 fouls + 1 technical = 5 (technicals count).',
    run: g => { const j = fresh(g, 'us'); for (let i = 0; i < 4; i++) g = G.addFoul(g, 'us', j); return G.addTech(g, 'us', j); },
  },
  {
    label: '2nd technical', hint: 'Ejection.',
    run: g => { const j = fresh(g, 'them'); return G.addTech(G.addTech(g, 'them', j), 'them', j); },
  },
  {
    label: '4th team foul', hint: 'Owls are one short: light the bonus for the Hawks.',
    run: g => {
      const ids = allowed(g, 'them').slice(0, 5);
      for (let i = 0; G.teamFouls(g, 'them', g.period) < 4 && i < 50; i++) {
        const j = ids[i % ids.length];
        if (foulCount(g, 'them', j) < 3) g = G.addFoul(g, 'them', j);
      }
      return g;
    },
  },
  {
    label: '5th team foul', hint: 'Hawks reach the bonus this period.',
    run: g => {
      const ids = allowed(g, 'us').slice(0, 5);
      for (let i = 0; G.teamFouls(g, 'us', g.period) < 5 && i < 50; i++) {
        const j = ids[i % ids.length];
        if (foulCount(g, 'us', j) < 3) g = G.addFoul(g, 'us', j);
      }
      return g;
    },
  },
  {
    label: 'Illegal player', hint: 'A Hawks player (15 players: 1 first-half period) plays the 1st and 2nd.',
    run: g => {
      const j = jerseys(g, 'us').find(x => eligibility(g, 'us', x, 0).ok && eligibility(g, 'us', x, 1).ok) ?? jerseys(g, 'us')[0];
      const back = g.period;
      g = G.setPeriod(g, 0);
      if (!g.marks.some(m => m.kind === 'played' && m.jersey === j && m.side === 'us' && m.period === 0)) g = G.togglePlayed(g, 'us', j);
      g = G.togglePlayed(G.setPeriod(g, 1), 'us', j);
      return G.setPeriod(g, Math.max(back, 1) as Period);
    },
  },
  {
    label: 'Injure a player', hint: 'An Owls player leaves the roster: 12 → 11 from the next period.',
    run: g => G.toggleInjured(g, 'them', fresh(g, 'them')),
  },
  {
    label: '20-point lead', hint: 'Running clock.',
    run: g => { for (let i = 0; G.score(g, 'us') - G.score(g, 'them') < 20 && i < 40; i++) g = G.addFieldGoal(g, 'us', allowed(g, 'us')[0]); return g; },
  },
  {
    label: 'Lead drops below 20', hint: 'Regular clock again.',
    run: g => { for (let i = 0; G.score(g, 'us') - G.score(g, 'them') >= 20 && i < 40; i++) g = G.addFieldGoal(g, 'them', allowed(g, 'them')[0]); return g; },
  },
  {
    label: '15-point lead, 2nd half', hint: 'Moves to the 4th period: no backcourt press.',
    run: g => {
      g = G.setPeriod(g, Math.max(g.period, 3) as Period);
      for (let i = 0; Math.abs(G.score(g, 'us') - G.score(g, 'them')) < 15 && i < 40; i++) g = G.addFieldGoal(g, 'us', allowed(g, 'us')[0]);
      return g;
    },
  },
  {
    label: 'Coach: 2 technicals', hint: 'Tell the officials.',
    run: g => G.addCoachTech(G.addCoachTech(g, 'them'), 'them'),
  },
];

export function DemoPanel({ g, apply }: { g: LiveGame; apply: Apply }) {
  return (
    <section aria-label="Warnings demo" className="mt-3 rounded-xl border-2 border-dashed border-red-400 bg-red-50/60 p-3">
      <h2 className="text-sm font-bold uppercase tracking-wide text-red-800">Warnings demo</h2>
      <p className="mb-2 text-sm text-zinc-700">
        Each button sets off a warning the way a real game would. Undo works, and you can click around the sheet too.
        {' '}Now ({G.periodName(g, g.period)}): Hawks {rosterCount(g, 'us')} players ({tierNow(g, 'us').key} rules), Owls {rosterCount(g, 'them')} players ({tierNow(g, 'them').key} rules).
      </p>
      <div className="flex flex-wrap gap-2">
        {TRIGGERS.map(t => (
          <button key={t.label} type="button" title={t.hint} onClick={() => apply(t.run)}
            className="rounded-lg border border-red-300 bg-white px-3 py-1.5 text-left text-sm hover:border-red-500 hover:bg-red-50">
            <span className="block font-semibold text-red-800">{t.label}</span>
            <span className="block text-xs text-zinc-600">{t.hint}</span>
          </button>
        ))}
      </div>
    </section>
  );
}
