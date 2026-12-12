// Home-screen apps (Ben, 2026-12-12). iPadOS before 26 opens a home-screen icon as its own app (no Safari bars)
// only when the page names a web app manifest with display "standalone". Each tracker gets its own manifest, so an
// icon added from a tracker page opens straight to that tracker, with its own name and icon. Safari reads these
// tags when "Add to Home Screen" is tapped, so they follow the page the scorekeeper is on.

export interface HomeApp { manifest: string; icon: string; title: string }

const SCOREBOOK: HomeApp = { manifest: '/manifest.webmanifest', icon: '/icons/scorebook-180.png', title: 'Scorebook' };
const BB_TRACKER: HomeApp = { manifest: '/track.webmanifest', icon: '/icons/bb-tracker-180.png', title: 'BB Tracker' };
const VB_TRACKER: HomeApp = { manifest: '/vb-track.webmanifest', icon: '/icons/vb-tracker-180.png', title: 'VB Tracker' };

/** Which home-screen app a route belongs to (`path` is the hash route, e.g. "/track/abc"). */
export function homeAppFor(path: string): HomeApp {
  if (/^\/track(\/|$)/.test(path)) return BB_TRACKER;
  if (/^\/vb\/track(\/|$)/.test(path)) return VB_TRACKER;
  return SCOREBOOK;
}

/** Points the page's manifest, touch icon and app title at the app for this route. */
export function applyHomeApp(path: string, doc: Document = document): void {
  const app = homeAppFor(path);
  const set = (sel: string, attr: string, value: string) => { const el = doc.querySelector(sel); if (el && el.getAttribute(attr) !== value) el.setAttribute(attr, value); };
  set('link[rel="manifest"]', 'href', app.manifest);
  set('link[rel="apple-touch-icon"]', 'href', app.icon);
  set('meta[name="apple-mobile-web-app-title"]', 'content', app.title);
}
