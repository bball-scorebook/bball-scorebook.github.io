import { db, supabase } from './client.ts';
import type { Backup } from '../live/backup.ts';

/**
 * Live-game backups on the website (`scorebook.live_backups`): editors only, numbers only. The database refuses
 * anything else (see supabase/scorebook_setup.sql).
 */

/** Signed in on this laptop (the scorekeeper area's sign-in); backups need it. */
export async function backupSignedIn(): Promise<boolean> {
  if (!supabase) return false;
  const { data } = await supabase.auth.getSession();
  return !!data.session;
}

export async function saveBackup(b: Backup): Promise<void> {
  const { error } = await db().from('live_backups').upsert({ id: b.id, sheet: b.sheet, state: b.state });
  if (error) throw new Error(error.message || 'Backup failed');
}

export interface BackupRow { id: string; sheet: unknown; state: unknown; updated_at: string }

export async function listBackups(): Promise<BackupRow[]> {
  const { data, error } = await db().from('live_backups').select('id, sheet, state, updated_at').order('updated_at', { ascending: false }).limit(50);
  if (error) throw new Error('Could not load the backups. Check your connection and that you are signed in.');
  return (data ?? []) as BackupRow[];
}

export async function deleteBackup(id: string): Promise<void> {
  const { error } = await db().from('live_backups').delete().eq('id', id);
  if (error) throw new Error('Could not delete the backup.');
}
