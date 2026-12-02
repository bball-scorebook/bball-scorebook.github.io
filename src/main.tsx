import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import './styles.css';

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>);

// Offline support for live scoring (production builds only).
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => undefined);
    // Fetch the PDF library while online so the service worker keeps a copy for offline exports.
    if (navigator.onLine) setTimeout(() => { import('./export/sheetPdf.ts').then(m => m.warmUpPdf()).catch(() => undefined); }, 3000);
  });
}
