import { Link } from 'react-router-dom';
import { sampleTeams } from '../data/teams.ts';
import { SAMPLE_VB_TEAM } from '../volleyball/sample.ts';

export function HomePage() {
  return (
    <main className="mx-auto max-w-2xl px-4 py-10 sm:py-16">
      <div className="flex items-center gap-3">
        <img src="/favicon.svg" alt="" className="h-10 w-10" />
        <h1 className="text-3xl font-bold tracking-tight">Scorebook</h1>
      </div>
      <p className="mt-4 text-lg text-zinc-700">
        Season totals for school basketball and volleyball teams, updated after every game.
      </p>
      <p className="mt-3 text-zinc-700">
        Each team has its own page. Ask your scorekeeper for your team's link.
      </p>

      <p className="mt-3 text-sm text-zinc-500">
        Scorekeepers: <Link to="/live" className="font-medium text-accent underline underline-offset-4">live scoring</Link> ·{' '}
        <Link to="/vb/live" className="font-medium text-accent underline underline-offset-4">volleyball scoring</Link> ·{' '}
        <Link to="/scorekeeper" className="font-medium text-accent underline underline-offset-4">scorekeeper sign-in</Link>
      </p>

      <section className="mt-10 rounded-xl border border-zinc-200 bg-white p-5">
        <h2 className="font-semibold">See an example</h2>
        <p className="mt-1 text-sm text-zinc-600">These teams and every number on their pages are invented.</p>
        <ul className="mt-4 space-y-2">
          {sampleTeams().map(t => (
            <li key={t.slug}>
              <Link to={`/${t.slug}`} className="font-medium text-accent underline underline-offset-4 hover:no-underline">
                {t.name}
              </Link>
              <span className="text-sm text-zinc-500">
                {' '}— {t.jerseyMode === 'single' ? 'players wear one number' : 'players wear different home and away numbers'}
              </span>
            </li>
          ))}
          <li>
            <Link to={`/${SAMPLE_VB_TEAM.slug}`} className="font-medium text-accent underline underline-offset-4 hover:no-underline">{SAMPLE_VB_TEAM.name}</Link>
            <span className="text-sm text-zinc-500"> — volleyball</span>
          </li>
        </ul>
      </section>
    </main>
  );
}
