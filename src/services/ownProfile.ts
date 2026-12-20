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
  // Prefer the profile selected by the user (multi-group membership).
  try {
    if (typeof window !== 'undefined') {
      const selectedProfileId = window.localStorage.getItem(`huluga_active_profile_${userId}`);
      const selectedGroupId = window.localStorage.getItem(`huluga_active_group_${userId}`);
      if (selectedProfileId) {
        const { data } = await client.from('profiles').select('*').eq('id', selectedProfileId).maybeSingle();
        if (data) return data;
      }
      if (selectedGroupId) {
        const { data } = await client.from('profiles').select('*').eq('auth_user_id', userId).eq('group_id', selectedGroupId).maybeSingle();
        if (data) return data;
      }
    }
  } catch {}

  const { data, error } = await client
    .from('profiles')
    .select('*')
    .eq('id', userId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (data) return data;

  // Fallback: any profile linked by auth_user_id (multi-group case)
  try {
    const { data: linked } = await (client as any)
      .from('profiles')
      .select('*')
      .eq('auth_user_id', userId)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (linked) return linked;
  } catch {
    // ignore and fall back
  }

  const { data: created, error: createError } = await client.rpc('ensure_my_profile');
  if (createError) return null;
  const row = Array.isArray(created) ? created[0] : created;
  return row?.id === userId ? row : null;
}
