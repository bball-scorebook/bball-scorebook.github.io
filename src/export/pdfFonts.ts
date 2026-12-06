import type { jsPDF as JsPDF } from 'jspdf';
// The live scorebook's own fonts, embedded in the volleyball PDF so it looks like the sheet on screen (Ben, 2026-12-05).
// Archivo and Archivo Narrow are under the SIL Open Font License (see ./fonts/OFL-*.txt), which allows embedding.
// The files are built into /assets/, so the service worker keeps them after the first PDF made online.
import narrowMedium from './fonts/ArchivoNarrow-Medium.ttf?url';
import narrowBold from './fonts/ArchivoNarrow-Bold.ttf?url';
import archivoBlack from './fonts/Archivo-Black.ttf?url';

const FILES: [url: string, file: string, family: string, style: string][] = [
  [narrowMedium, 'ArchivoNarrow-Medium.ttf', 'ArchivoNarrow', 'normal'],
  [narrowBold, 'ArchivoNarrow-Bold.ttf', 'ArchivoNarrow', 'bold'],
  [archivoBlack, 'Archivo-Black.ttf', 'ArchivoBlack', 'normal'],
];

const loaded = new Map<string, string>();

async function base64(url: string): Promise<string> {
  const hit = loaded.get(url);
  if (hit) return hit;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`font ${res.status}`);
  const bytes = new Uint8Array(await res.arrayBuffer());
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  const b64 = btoa(bin);
  loaded.set(url, b64);
  return b64;
}

/** Adds the sheet fonts to the document. False (and the PDF falls back to Helvetica) if they can't be loaded. */
export async function addSheetFonts(doc: JsPDF): Promise<boolean> {
  try {
    const data = await Promise.all(FILES.map(([url]) => base64(url)));
    FILES.forEach(([, file, family, style], k) => { doc.addFileToVFS(file, data[k]); doc.addFont(file, family, style); });
    return true;
  } catch {
    return false;
  }
}
