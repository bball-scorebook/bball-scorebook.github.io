// Invented volleyball team and matches for the sample pages (labeled as samples on the page).
// Pure and deterministic: the same matches every time.

import { trackRecord } from './track.ts';
import { sampleTrack } from './trackSample.ts';
import { LEAGUE_RULES, nextFirstServe, other, playSet, type Match, type MatchEvent, type Side, type VbSet } from './match.ts';

export interface VbMatchRecord { id: string; date: string; opponent: string; site: Side; match: Match }
export interface VbTeam { slug: string; name: string; sample?: boolean; seasons: { id: string; label: string; matches: VbMatchRecord[] }[] }

const OWLS = ['3', '7', '10', '12', '1', '5'];
const BENCH = ['8', '14', '2', '11'];

function simulate(seed: number, opp: string[], our: Side, plan: Side[], scripts: ((ev: MatchEvent[], tot: number) => void)[] = []): Match {
  let x = seed;
  const rnd = () => (x = (x * 16807) % 2147483647) / 2147483647;
  const m: Match = { our, names: our === 'home' ? { home: 'Sample Owls', away: 'Opponent' } : { home: 'Opponent', away: 'Sample Owls' },
    rules: { ...LEAGUE_RULES }, sets: [], done: false };
  let first: Side | null = 'home';
  plan.forEach((fav, i) => {
    const lineup = { [our]: [...OWLS], [other(our)]: [...opp] } as Record<Side, string[]>;
    const s: VbSet = { lineup, first: first ?? (rnd() < 0.5 ? 'home' : 'away'), events: [], notes: [], started: true, done: false };
    m.sets.push(s);
    for (let g = 0; g < 400; g++) {
      const d = playSet(m, i);
      if (d.over) break;
      scripts[i]?.(s.events, d.score.home + d.score.away);
      const w: Side = rnd() < 0.58 ? fav : other(fav);
      const kind = w === d.serving && rnd() < 0.12 ? 'ace' : w !== d.serving && rnd() < 0.18 ? 'serr' : 'n';
      s.events.push({ t: 'rally', winner: w, kind });
    }
    s.done = true;
    first = nextFirstServe(m, i);
  });
  m.done = true;
  return m;
}

const once = (at: number, ev: MatchEvent) => { let done = false; return (evs: MatchEvent[], tot: number) => { if (!done && tot >= at) { done = true; evs.push(ev); } }; };
const all = (...fs: ((e: MatchEvent[], t: number) => void)[]) => (e: MatchEvent[], t: number) => fs.forEach(f => f(e, t));

function named(m: Match, opponent: string): Match {
  m.names[other(m.our)] = opponent;
  return m;
}
/** A made-up action-tracker record for a sample match (the sample pages say everything is invented). */
function tracked(m: Match, seed: number): Match {
  m.track = trackRecord(sampleTrack({ seed, lineup: OWLS, roster: [...OWLS, ...BENCH] }));
  return m;
}

export const SAMPLE_VB_TEAM: VbTeam = {
  slug: 'sample-vb', name: 'Sample Owls Volleyball', sample: true,
  seasons: [{ id: 'sample-vb-2026', label: '2026–27', matches: [
    { id: 'm1', date: '2026-09-10', opponent: 'Riverside', site: 'home', match: tracked(named(simulate(11, ['2', '6', '9', '11', '13', '21'], 'home', ['home', 'home', 'away'], [
      all(once(8, { t: 'sub', team: 'home', pos: 1, inN: BENCH[0] }), once(20, { t: 'to', team: 'away' })),
      all(once(12, { t: 'sub', team: 'home', pos: 4, inN: BENCH[2] }), once(30, { t: 'sub', team: 'home', pos: 4, inN: '1' })),
    ]), 'Riverside'), 7) },
    { id: 'm2', date: '2026-09-17', opponent: 'Lakeview', site: 'away', match: tracked(named(simulate(29, ['4', '8', '15', '17', '20', '22'], 'away', ['home', 'away', 'away'], [
      all(once(10, { t: 'to', team: 'away' }), once(16, { t: 'pen', team: 'home', code: 'Y', player: '8' })),
      once(14, { t: 'sub', team: 'away', pos: 2, inN: BENCH[1] }),
    ]), 'Lakeview'), 31) },
    { id: 'm3', date: '2026-09-24', opponent: 'Hillcrest', site: 'home', match: named(simulate(47, ['1', '3', '5', '7', '9', '11'], 'home', ['away', 'home', 'home'], [
      once(18, { t: 'sub', team: 'home', pos: 3, inN: BENCH[3] }),
    ]), 'Hillcrest') },
  ] }],
};
