import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

/**
 * Real pages for the trackers' home-screen apps (src/homeScreen.ts): /track/ and /vb/track/ are copies of the built
 * index.html that name the tracker's manifest, icon and title in the HTML itself, so Safari on older iPads sees them.
 */
function trackerPages(): Plugin {
  const pages = [
    { file: 'track/index.html', manifest: '/track.webmanifest', icon: '/icons/bb-tracker-180.png', title: 'BB Tracker' },
    { file: 'vb/track/index.html', manifest: '/vb-track.webmanifest', icon: '/icons/vb-tracker-180.png', title: 'VB Tracker' },
  ];
  return {
    name: 'tracker-pages',
    apply: 'build',
    enforce: 'post',
    generateBundle(_, bundle) {
      const index = bundle['index.html'];
      if (!index || index.type !== 'asset') return;
      const html = String(index.source);
      for (const p of pages) {
        const out = html
          .replace('href="/manifest.webmanifest"', `href="${p.manifest}"`)
          .replace('href="/icons/scorebook-180.png"', `href="${p.icon}"`)
          .replace('name="apple-mobile-web-app-title" content="Scorebook"', `name="apple-mobile-web-app-title" content="${p.title}"`)
          .replace('<title>Scorebook</title>', `<title>${p.title}</title>`);
        if (!out.includes(p.manifest)) this.error(`tracker page ${p.file}: manifest link not found in index.html`);
        this.emitFile({ type: 'asset', fileName: p.file, source: out });
      }
    },
  };
}

// bball-scorebook.github.io is an organization site, so it is served from the root.
export default defineConfig({
  base: '/',
  plugins: [react(), tailwindcss(), trackerPages()],
});
