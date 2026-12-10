// The half court drawn as an SVG string (numbers only go into it). Basket at the top unrotated; the far end is
// shortened behind a zig-zag break and used for inbound spots. Court units: 10 = 1 ft.
import { SPOTS, type Shot, type TrackState } from './track.ts';

/** Ben's gym (2026-12-09): pale blond outside the arc and in the paint, darker wood inside the arc, dark grey top of
 * the key, grey-blue outside the lines. "Clean lines" matches the printed book. */
export const COURTS = {
  gym: { ap: '#6b849b', fl: '#f4e4c4', arc: '#e2c08f', pt: '#f4e4c4', key: '#4b5058', ln: '#1c1917', bb: '#1c1917', lw: 2.5 },
  lines: { ap: '#f4f4f5', fl: '#fff', arc: '#fff', pt: '#ffedd5', key: '#fff', ln: '#3f3f46', bb: '#18181b', lw: 2.5 },
} as const;

const mark = (s: Pick<Shot, 'x' | 'y' | 'made' | 'fouled'>) => s.made
  ? `<circle cx="${s.x}" cy="${s.y}" r="7.5" fill="#16a34a" stroke="#fff" stroke-width="2"/>`
  : `<path d="M${s.x! - 6.5} ${s.y! - 6.5}l13 13m0-13l-13 13" stroke="${s.fouled ? '#c2410c' : '#71717a'}" stroke-width="3"/>`;

export interface CourtOpts {
  rot: number; style: keyof typeof COURTS;
  /** The live court: shot marks, the pending shot, spots, the basket target. */
  st?: TrackState; shots?: 'period' | 'game' | 'off'; spots?: { pulse: boolean; on?: string } | null;
  mini?: boolean; dot?: Pick<Shot, 'x' | 'y' | 'made' | 'fouled'>;
  /** A shot chart: these shots drawn on the front half only (coach pages). */
  chart?: Pick<Shot, 'x' | 'y' | 'made' | 'fouled'>[];
}

export function courtSVG(o: CourtOpts): string {
  const r = o.rot, st = o.st, live = !!st && !o.mini, cx = 250, cy = 286, C = COURTS[o.style] ?? COURTS.gym, cid = o.mini ? 'bbcfm' : 'bbcfl';
  const vb = o.chart ? '-14 -14 528 446' : r % 180 === 0 ? `${cx - 290} ${cy - 326} 580 652` : `${cx - 326} ${cy - 290} 652 580`;
  const ln = `stroke="${C.ln}" stroke-width="${C.lw}" fill="none"`, sk = `stroke="${C.ln}" stroke-width="${C.lw}"`;
  let zt = '', zb = '';
  for (let x = -40, i = 0; x <= 540; x += 20, i++) { zt += `${i ? 'L' : 'M'}${x} ${i % 2 ? 486 : 494}`; zb = `L${x} ${i % 2 ? 501 : 509}` + zb; }
  let s = `<svg viewBox="${vb}" preserveAspectRatio="xMidYMid meet"${o.mini ? ' class="mini"' : ''} role="img" aria-label="${o.chart ? 'Shot chart' : 'Half court'}"><defs><clipPath id="${cid}"><rect x="0" y="505" width="500" height="65"/></clipPath></defs>
 <g${live ? ' data-cg="1"' : ''} transform="rotate(${r} ${cx} ${cy})">
 <rect x="-40" y="-40" width="580" height="652" fill="${C.ap}"/><rect x="0" y="0" width="500" height="570" fill="${C.fl}"/>
 <path d="M52.5 0 V52.5 A197.5 197.5 0 0 0 447.5 52.5 V0 Z" fill="${C.arc}" ${sk}/>
 <rect x="190" y="0" width="120" height="190" fill="${C.pt}" ${sk}/>
 <path d="M190 190 A60 60 0 0 0 310 190 Z" fill="${C.key}" ${sk}/><path d="M190 190 A60 60 0 0 1 310 190" ${ln} stroke-dasharray="9 8"/>
 <path d="M0 0 H500 M0 0 V490 M500 0 V490 M0 505 V570 H500 V505 M0 420 H500" ${ln}/><circle cx="250" cy="420" r="60" ${ln}/>
 <g clip-path="url(#${cid})"><path d="M52.5 570 V517.5 A197.5 197.5 0 0 1 447.5 517.5 V570 Z" fill="${C.arc}" ${sk}/><rect x="190" y="380" width="120" height="190" fill="${C.pt}" ${sk}/></g>
 <path d="${zt}${zb}Z" fill="${C.ap}"/>
 <line x1="220" y1="532" x2="280" y2="532" stroke="${C.bb}" stroke-width="5"/><circle cx="250" cy="519" r="9" stroke="#c2410c" stroke-width="3" fill="none"/>
 <line x1="220" y1="40" x2="280" y2="40" stroke="${C.bb}" stroke-width="5"/><line x1="250" y1="40" x2="250" y2="44" stroke="${C.bb}" stroke-width="3"/>
 <circle cx="250" cy="52.5" r="9" stroke="#c2410c" stroke-width="3.5" fill="none"/>`;
  if (live && o.shots !== 'off') for (const sh of st!.shots) { if (sh.void || sh.x == null || (o.shots === 'period' && sh.per !== st!.period)) continue; s += mark(sh); }
  if (o.dot && o.dot.x != null) s += mark(o.dot);
  if (o.chart) for (const sh of o.chart) if (sh.x != null) s += mark(sh);
  if (live) {
    const p = st!.pending;
    if (p?.kind === 'shot') s += `<g class="pend"><circle cx="${p.x}" cy="${p.y}" r="17" fill="rgba(22,163,74,.2)" stroke="#16a34a" stroke-width="3.5"/><text x="${p.x}" y="${p.y}" transform="rotate(${-r} ${p.x} ${p.y})" text-anchor="middle" dominant-baseline="central" font-family="ui-sans-serif,system-ui,sans-serif" font-weight="800" font-size="19" fill="#14532d">${p.v}</text></g>`;
    if (o.spots) for (const k of SPOTS) s += `<circle data-spot="${k.k}" cx="${k.x}" cy="${k.y}" r="16" class="spot${o.spots.pulse ? ' sp' : ''}${o.spots.on === k.k ? ' on' : ''}"/>`;
    else if (st!.inbounding) { const k = SPOTS.find(z => z.k === st!.inbounding); if (k) s += `<circle cx="${k.x}" cy="${k.y}" r="10" fill="#16a34a"/>`; }
    const hot = (st!.phase === 'shot' && !(p?.kind === 'shot' && p.blocked)) || st!.phase === 'ft';
    s += `<circle data-basket="1" cx="250" cy="52.5" r="34" class="${hot ? 'bp' : 'bh'}"/>`;
  }
  return s + '</g></svg>';
}
