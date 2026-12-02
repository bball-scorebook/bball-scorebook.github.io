import { createClient, type SupabaseClient } from '@supabase/supabase-js';

/**
 * Browser Supabase client, or null when the build has no Supabase settings
 * (then the site shows only the sample teams). Only the public URL and
 * publishable key are used here; never put a secret in a VITE_ variable.
 */
// import.meta.env exists in Vite builds only; tests run without it.
const env: Record<string, string | undefined> = import.meta.env ?? {};
const url = env.VITE_SUPABASE_URL;
const key = env.VITE_SUPABASE_PUBLISHABLE_KEY;

export const supabase: SupabaseClient | null = url && key
  ? createClient(url, key, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, storageKey: 'scorebook-auth' },
    })
  : null;

export const db = () => {
  if (!supabase) throw new Error('This site is not connected to its database yet.');
  return supabase.schema('scorebook');
};
