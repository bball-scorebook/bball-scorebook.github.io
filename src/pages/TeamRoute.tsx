import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { getVbTeam } from '../data/vb.ts';
import type { VbTeam } from '../volleyball/sample.ts';
import { SeasonPage } from './SeasonPage.tsx';
import { VbSeasonPage } from './VbSeasonPage.tsx';

/** A coach link: volleyball teams get the volleyball season page, everything else the basketball one. */
export function TeamRoute() {
  const { slug = '' } = useParams();
  const [vb, setVb] = useState<VbTeam | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    setVb(undefined);
    getVbTeam(slug).then(t => { if (live) setVb(t ?? null); }).catch(() => { if (live) setVb(null); });
    return () => { live = false; };
  }, [slug]);
  if (vb === undefined) return <main className="mx-auto max-w-5xl px-4 py-10 text-zinc-500">Loading…</main>;
  return vb ? <VbSeasonPage team={vb} /> : <SeasonPage />;
}
