import { supabase } from '../data/client.ts';
import type { BookLayout, ScanResult } from './extraction.ts';
import { preparePhoto } from './photo.ts';

/** Send one photographed page to the scan function and get back what it read. */
export async function scanPage(file: File, layout: BookLayout = 'current'): Promise<ScanResult> {
  if (!supabase) throw new Error('This site is not connected to its database yet.');
  const body = { ...(await preparePhoto(file)), layout };
  const { data, error } = await supabase.functions.invoke('scorebook-scan', { body });
  if (error) {
    let message = 'Could not read the photo. Try again.';
    try {
      const ctx = (error as { context?: Response }).context;
      const j = ctx ? await ctx.json() : null;
      if (j && typeof j.error === 'string') message = j.error;
    } catch { /* keep the general message */ }
    throw new Error(message);
  }
  const reply = data as { layout?: BookLayout; scan: unknown };
  // An older scan function (before the older book was added) replies without a layout.
  if ((reply.layout ?? 'current') !== layout) throw new Error('The scan function is out of date. Run "Deploy scan function" on GitHub, then try again.');
  return { layout, scan: reply.scan } as ScanResult;
}
