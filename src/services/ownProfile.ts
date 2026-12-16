import type { SupabaseClient } from '@supabase/supabase-js';

/**
 * Loads the signed-in account's own profile row. When the login exists but its
 * profile is missing, asks the database to recreate it, so member actions do not
 * fail later with "Member profile not found."
 *
 * Returns null only when the profile is missing and could not be recreated.
 * Throws when the lookup itself fails, so a network error is never mistaken for
 * a missing profile.
 */
export async function loadOwnProfile(
  client: SupabaseClient,
  userId: string
): Promise<Record<string, any> | null> {
  const { data, error } = await client
    .from('profiles')
    .select('*')
    .eq('id', userId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (data) return data;

  const { data: created, error: createError } = await client.rpc('ensure_my_profile');
  if (createError) return null;
  const row = Array.isArray(created) ? created[0] : created;
  return row?.id === userId ? row : null;
}
