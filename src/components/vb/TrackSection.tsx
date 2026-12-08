import type { TrackRecord } from '../../volleyball/track.ts';
import { TrackCharts } from './TrackCharts.tsx';
import './vbapp.css';
import './vbtrack.css';

/** The action tracker's box score and charts on a match or season page (dark court panel inside the light page). */
export function TrackSection({ tracks, title, sample }: { tracks: TrackRecord[]; title: string; sample?: boolean }) {
  const list = tracks.filter(t => t.sets.some(s => s.events.some(e => e.t === 'pt')));
  if (!list.length) return null;
  const pts = list.reduce((a, t) => a + t.sets.reduce((b, s) => b + s.events.filter(e => e.t === 'pt').length, 0), 0);
  return (
    <section className="mt-8">
      <h2 className="text-xl font-bold">{title}</h2>
      <p className="mt-1 text-sm text-zinc-600">
        From the action tracker: {pts} rallies{list.length > 1 ? ` in ${list.length} matches` : ''}. Our players by jersey number; the opponent as a team.
        Kills, digs, assists, passing, blocks, and where serves and untouched balls went.
      </p>
      <div className="vbapp mt-3 overflow-hidden rounded-xl" style={{ minHeight: 0, height: 'min(820px, 92vh)', display: 'flex', flexDirection: 'column' }}>
        <TrackCharts matches={list.map(t => ({ gradePerfect: t.graded, sets: t.sets }))} sample={sample} />
      </div>
    </section>
  );
}
