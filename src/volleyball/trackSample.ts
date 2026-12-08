// A made-up tracked match for trying the charts (labeled as sample on the page, see AGENTS.md). Pure.
import { otherTeam, replaySet, type Contact, type Team, type TrackMatch, type TrackPoint, type TrackSet } from './track.ts';

export function sampleTrack(o: { seed?: number; lineup?: string[]; roster?: string[] } = {}): TrackMatch {
  let seed = o.seed ?? 20261208;
  const LINEUP = o.lineup ?? ['4', '10', '7', '12', '2', '15'], SETTER = LINEUP[1];
  const r = () => (seed = (seed * 16807) % 2147483647) / 2147483647, pick = <T,>(a: readonly T[]) => a[Math.floor(r() * a.length)];
  const m: TrackMatch = { id: 'sample', created: 0, date: '2026-12-08', ours: 'Sample Owls', opp: 'Sample Foxes', practice: true,
    roster: o.roster ?? ['2', '3', '4', '7', '8', '10', '12', '15'], gradePerfect: true, sets: [] };
  for (let si = 0; si < 2; si++) {
    const set: TrackSet = { lineup: [...LINEUP], first: si ? 'them' : 'us', events: [], done: true };
    m.sets.push(set);
    for (let guard = 0; guard < 80; guard++) {
      const st = replaySet(set);
      if (Math.max(st.score.us, st.score.them) >= 25 && Math.abs(st.score.us - st.score.them) >= 2) break;
      const S = st.serving, R = otherTeam(S), on = st.on;
      const who = (t: Team, row: 'front' | 'back' | 'any'): Contact => (t === 'us'
        ? { team: 'us', num: row === 'front' ? pick([on[1], on[2], on[3]]) : row === 'back' ? pick([on[0], on[4], on[5]]) : pick(on), hit: 'touch' }
        : { team: 'them', hit: 'touch' });
      const end = (p: Partial<TrackPoint> & Pick<TrackPoint, 'end' | 'win'>, rally: Contact[]) => {
        const sc = { ...st.score }; sc[p.win]++;
        set.events.push({ t: 'pt', srv: S, on: [...on], rot: st.rot, rally, sc, ...p });
      };
      const x = r();
      if (x < 0.08) { end({ end: 'serr', win: R, at: pick(S === 'us' ? ['oob:0', 'oob:1', 'oob:6', 'net:1', 'net:0'] : ['oob:3', 'oob:4', 'oob:11', 'net:1']) }, []); continue; }
      if (x < 0.14) {
        if (S === 'us') end({ end: 'ace', win: 'us' }, [{ team: 'us', num: on[0], hit: 'serve' }]);
        else end({ end: 'ace', win: 'them', re: pick([on[0], on[4], on[5], 'team']), land: { side: 'us', fromNet: +(5 + r() * 3.8).toFixed(1), fromTop: +(0.5 + r() * 8).toFixed(1) } }, [{ team: 'them', hit: 'serve' }]);
        continue;
      }
      const rally: Contact[] = [S === 'us' ? { team: 'us', num: on[0], hit: 'serve' } : { team: 'them', hit: 'serve' }];
      let T: Team = R, done = false;
      for (let poss = 0; poss < 6 && !done; poss++) {
        const first = poss === 0;
        if (first && r() < 0.06) { rally.push(who(T, 'back')); end({ end: 'dead', win: otherTeam(T), at: pick(['oob:5', 'oob:9', 'oob:2']) }, rally); done = true; break; }
        if (rally[rally.length - 1].team !== T) rally.push({ ...who(T, 'back'), hit: 'bump', ...(first && T === 'us' && r() < 0.35 ? { perfect: true } : {}) });
        if (r() < 0.18) { rally.push({ ...who(T, 'any'), hit: 'bump' }); T = otherTeam(T); continue; } // free ball
        rally.push({ ...(T === 'us' ? { team: 'us' as const, num: on.includes(SETTER) ? SETTER : on[2] } : { team: 'them' as const }), hit: 'set' });
        const how = r() < 0.25 ? 'tip' : 'spike';
        rally.push({ ...who(T, 'front'), hit: 'attack', how });
        const y = r(), D = otherTeam(T);
        if (y < 0.3) { end({ end: 'land', win: T, land: { side: D, fromNet: +(how === 'tip' ? 0.4 + r() * 2 : 2.5 + r() * 6.2).toFixed(1), fromTop: +(0.4 + r() * 8.2).toFixed(1) } }, rally); done = true; }
        else if (y < 0.42) { end({ end: 'dead', win: D, at: pick(T === 'us' ? ['oob:0', 'oob:1', 'oob:6', 'oob:9', 'net:1'] : ['oob:4', 'oob:5', 'oob:8', 'oob:11', 'net:2']) }, rally); done = true; }
        else if (y < 0.5) {
          rally.push({ ...who(D, 'front'), hit: 'block', ...(D === 'us' && r() < 0.4 ? { with: [on[2]] } : {}) });
          if (rally[rally.length - 1].with?.[0] === rally[rally.length - 1].num) delete rally[rally.length - 1].with;
          end({ end: 'land', win: D, land: { side: T, fromNet: +(0.4 + r() * 2.5).toFixed(1), fromTop: +(1 + r() * 7).toFixed(1) } }, rally); done = true;
        } else if (y < 0.58) { rally.push(who(D, 'back')); end({ end: 'dead', win: T, at: pick(['oob:2', 'oob:3', 'oob:7', 'oob:10']) }, rally); done = true; }
        else { rally.push({ ...who(D, 'back'), hit: 'bump' }); T = D; }
      }
      if (!done) { const last = rally[rally.length - 1]; end({ end: 'land', win: last.team, land: { side: otherTeam(last.team), fromNet: 4, fromTop: 4 } }, rally); }
    }
  }
  return m;
}
