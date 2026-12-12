import { useEffect } from 'react';
import { HashRouter, Route, Routes, useLocation } from 'react-router-dom';
import { applyHomeApp } from './homeScreen.ts';
import { HomePage } from './pages/HomePage.tsx';
import { ScorekeeperPage } from './pages/ScorekeeperPage.tsx';
import { LivePage } from './pages/LivePage.tsx';
import { GamePage } from './pages/GamePage.tsx';
import { PastGamePage } from './pages/PastGamePage.tsx';
import { TeamRoute } from './pages/TeamRoute.tsx';
import { VbGamePage } from './pages/VbGamePage.tsx';
import { VbLivePage } from './pages/VbLivePage.tsx';
import { VbTrackPage } from './pages/VbTrackPage.tsx';
import { TrackPage } from './pages/TrackPage.tsx';

/** Keeps the home-screen app tags in step with the page (see homeScreen.ts). */
function HomeScreenTags() {
  const { pathname } = useLocation();
  useEffect(() => applyHomeApp(pathname), [pathname]);
  return null;
}

export function App() {
  return (
    <HashRouter>
      <HomeScreenTags />
      <Routes>
        <Route path="/" element={<HomePage />} />
        <Route path="/scorekeeper" element={<ScorekeeperPage />} />
        <Route path="/scorekeeper/submit/:liveId" element={<ScorekeeperPage />} />
        <Route path="/game/:id" element={<GamePage />} />
        <Route path="/live" element={<LivePage />} />
        <Route path="/live/:id" element={<LivePage />} />
        <Route path="/past" element={<PastGamePage />} />
        <Route path="/past/:id" element={<PastGamePage />} />
        <Route path="/track" element={<TrackPage />} />
        <Route path="/track/:id" element={<TrackPage />} />
        <Route path="/vb/game/:id" element={<VbGamePage />} />
        <Route path="/vb/live" element={<VbLivePage />} />
        <Route path="/vb/live/:id" element={<VbLivePage />} />
        <Route path="/vb/track" element={<VbTrackPage />} />
        <Route path="/vb/track/:id" element={<VbTrackPage />} />
        <Route path="/:slug" element={<TeamRoute />} />
      </Routes>
    </HashRouter>
  );
}
