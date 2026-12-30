import React, { createContext, useContext, useState, useCallback, useMemo, useEffect } from 'react';
import type { UserProfile } from '../types';
import { INITIAL_PROFILES } from '../services/mockData';
import { STORAGE_KEYS, localStorageAdapter } from '../services/localStorageAdapter';
import {
  isSupabaseConfigured,
  getSharedSupabaseClient,
} from '../services/supabaseAdapter';
import { loadOwnProfile } from '../services/ownProfile';
import { toISODateString } from '../utils/formatters';
import { getPendingInvite, rememberPendingInviteFromLocation } from '../utils/pendingInvite';

export const ACTIVE_USER_STORAGE_KEY = 'huluga_active_user';
export const SUPER_ADMIN_EMAIL = 'nftxpecialist@gmail.com';

export function isSuperAdminEmail(email?: string | null): boolean {
  return (email || '').trim().toLowerCase() === SUPER_ADMIN_EMAIL;
}

function sanitizeUserForSession(user: UserProfile): UserProfile {
  const { generatedPassword: _omitted, ...safeUser } = user;
  return safeUser;
}

function persistActiveUser(user: UserProfile | null): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      if (!user) {
        window.localStorage.setItem(ACTIVE_USER_STORAGE_KEY, 'none');
      } else {
        window.localStorage.setItem(
          ACTIVE_USER_STORAGE_KEY,
          JSON.stringify(sanitizeUserForSession(user))
        );
      }
    }
  } catch {
    // ignore storage errors
  }
}

export interface AuthContextValue {
  currentUser: UserProfile | null;
  authEmail: string | null;
  isAuthenticated: boolean;
  isTreasurer: boolean;
  isSuperAdmin: boolean;
  loginWithUsername: (username: string, password?: string) => Promise<{ success: boolean; error?: string }>;
  registerWithUsername: (
    username: string,
    fullName: string,
    password?: string
  ) => Promise<{ success: boolean; error?: string }>;
  loginWithGoogle: () => Promise<{ success: boolean; error?: string }>;
  logout: () => void;
  changePassword: (newPassword: string) => Promise<{ success: boolean; error?: string }>;
  switchDemoUser: (userId: string) => void;
  availableUsers: UserProfile[];
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

function getInitialUser(): UserProfile | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const stored = window.localStorage.getItem(ACTIVE_USER_STORAGE_KEY);
      if (stored === 'none' || stored === 'null') {
        return null;
      }
      if (stored) {
        const parsed = JSON.parse(stored);
        if (parsed && typeof parsed === 'object' && parsed.id && parsed.role) {
          return sanitizeUserForSession(parsed as UserProfile);
        }
      }
    }
  } catch {
    // Fall back to default profile on parse or storage access error
  }

  const useSupabaseAuth = import.meta.env.MODE !== 'test' && isSupabaseConfigured();
  if (useSupabaseAuth) {
    return null;
  }

  // Default to Maria Santos (Treasurer) in local/test mode
  const defaultUser = INITIAL_PROFILES[0];
  if (defaultUser) {
    persistActiveUser(defaultUser);
    return sanitizeUserForSession(defaultUser);
  }
  return defaultUser;
}

function getInitialProfiles(): UserProfile[] {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const stored = window.localStorage.getItem(STORAGE_KEYS.PROFILES);
      if (stored) {
        const parsed = JSON.parse(stored);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed as UserProfile[];
        }
      }
    }
  } catch {}
  if (import.meta.env.MODE !== 'test' && isSupabaseConfigured()) {
    return [];
  }
  return INITIAL_PROFILES;
}

export interface AuthProviderProps {
  children: React.ReactNode;
  initialUser?: UserProfile | null;
}

export const AuthProvider: React.FC<AuthProviderProps> = ({ children, initialUser }) => {
  const [currentUser, setCurrentUser] = useState<UserProfile | null>(() => {
    if (initialUser !== undefined) {
      return initialUser;
    }
    return getInitialUser();
  });

  const [availableUsers, setAvailableUsers] = useState<UserProfile[]>(() => getInitialProfiles());
  const [authEmail, setAuthEmail] = useState<string | null>(null);

  // Sync Supabase Auth sessions (including Google OAuth PKCE callbacks) into currentUser
  useEffect(() => {
    if (initialUser !== undefined || import.meta.env.MODE === 'test' || !isSupabaseConfigured()) {
      return;
    }

    const client = getSharedSupabaseClient();
    if (!client) return;

    let active = true;

    const hydrateSupabaseSession = async (userId: string, fallbackEmail?: string, meta?: Record<string, any>) => {
      try {
        setAuthEmail(fallbackEmail?.trim().toLowerCase() || null);
        const pendingInvite = getPendingInvite();
        const profileData = await loadOwnProfile(client, userId);

        if (!active) return;

        if (!profileData && pendingInvite) {
          // Invitee signed in with Google but has no profile yet. Keep a lightweight
          // session identity so the invite page can call claim_group_invite, and do
          // not auto-enrol this account into any group.
          const inviteUsername =
            meta?.username ||
            (fallbackEmail ? fallbackEmail.split('@')[0] : `user_${userId.slice(0, 8)}`);
          const inviteEmail = fallbackEmail?.trim().toLowerCase() || undefined;
          const inviteProfile: UserProfile = sanitizeUserForSession({
            id: userId,
            authUserId: userId,
            email: inviteEmail,
            username: inviteUsername,
            fullName: meta?.full_name || meta?.name || inviteUsername,
            role: 'member',
            joinedDate: toISODateString(new Date()),
            status: 'active',
            avatarUrl: meta?.avatar_url || undefined,
          });
          setCurrentUser(inviteProfile);
          persistActiveUser(inviteProfile);
        } else if (profileData) {
          if (profileData.status === 'suspended') {
            void client.auth.signOut();
            setCurrentUser(null);
            persistActiveUser(null);
            return;
          }
          // Keep auth linkage for admin promotion / multi-group membership.
          if (fallbackEmail || !(profileData as any).auth_user_id) {
            void client.from('profiles').update({ auth_user_id: userId, email: fallbackEmail?.trim().toLowerCase() || (profileData as any).email || null }).eq('id', profileData.id);
          }
          const profile: UserProfile = sanitizeUserForSession({
            id: profileData.id,
            groupId: (profileData as any).group_id || undefined,
            authUserId: (profileData as any).auth_user_id || userId,
            email: (profileData as any).email || fallbackEmail?.trim().toLowerCase() || undefined,
            username: profileData.username,
            fullName: profileData.full_name,
            firstName: profileData.first_name || undefined,
            lastName: profileData.last_name || undefined,
            address: profileData.address || undefined,
            role: profileData.role,
            joinedDate: profileData.joined_date,
            status: profileData.status,
            avatarUrl: profileData.avatar_url || undefined,
            phoneNumber: profileData.phone_number || undefined,
            committedShares:
              profileData.committed_shares != null ? Number(profileData.committed_shares) : undefined,
            committedCapital:
              profileData.committed_capital != null ? Number(profileData.committed_capital) : undefined,
            creditLimit:
              profileData.credit_limit != null ? Number(profileData.credit_limit) : undefined,
          });
          setCurrentUser(profile);
          persistActiveUser(profile);
        } else {
          const fallbackUsername =
            meta?.username ||
            (fallbackEmail ? fallbackEmail.split('@')[0] : `user_${userId.slice(0, 8)}`);
          const emailLower = fallbackEmail?.trim().toLowerCase() || null;

          // Create/link a basic profile row so super admin can promote this account.
          let createdProfile: any = null;
          try {
            const baseProfile = {
              auth_user_id: userId,
              email: emailLower,
              username: fallbackUsername,
              full_name: meta?.full_name || meta?.name || fallbackUsername,
              role: 'member' as const,
              status: 'active' as const,
              joined_date: toISODateString(new Date()),
              avatar_url: meta?.avatar_url || undefined,
            };
            // If a profile was pre-created by admin promotion (by email), claim it.
            if (emailLower) {
              const { data: byEmail } = await client.from('profiles').select('*').ilike('email', emailLower).is('auth_user_id', null).limit(1).maybeSingle();
              if (byEmail?.id) {
                const { data: claimed } = await client.from('profiles').update({ auth_user_id: userId, avatar_url: baseProfile.avatar_url || byEmail.avatar_url }).eq('id', byEmail.id).select('*').maybeSingle();
                createdProfile = claimed || byEmail;
              }
            }
            if (!createdProfile) {
              // Try insert with auth user id as profile id (simple case)
              const { data: inserted } = await client.from('profiles').insert({ id: userId, ...baseProfile }).select('*').maybeSingle();
              createdProfile = inserted;
              if (!createdProfile) {
                // fallback: insert without forcing id
                const { data: inserted2 } = await client.from('profiles').insert(baseProfile).select('*').maybeSingle();
                createdProfile = inserted2;
              }
            }
          } catch {
            // ignore - fallback below
          }

          const source = createdProfile || {};
          const fallbackProfile: UserProfile = sanitizeUserForSession({
            id: source.id || userId,
            username: source.username || fallbackUsername,
            fullName: source.full_name || meta?.full_name || meta?.name || fallbackUsername,
            role: source.role || 'member',
            avatarUrl: source.avatar_url || meta?.avatar_url || undefined,
            joinedDate: source.joined_date || toISODateString(new Date()),
            status: source.status || 'active',
            groupId: source.group_id || undefined,
            authUserId: source.auth_user_id || userId,
            email: source.email || emailLower || undefined,
          });
          setCurrentUser(fallbackProfile);
          persistActiveUser(fallbackProfile);
        }

        // Remove OAuth ?code= query parameter from the address bar after exchange
        if (typeof window !== 'undefined' && window.location.search.includes('code=')) {
          const cleanUrl = `${window.location.origin}${window.location.pathname}${window.location.hash || '#/'}`;
          window.history.replaceState({}, document.title, cleanUrl);
        }
      } catch {
        // Ignore transient profile hydration errors
      }
    };

    void client.auth.getSession().then(({ data }) => {
      if (!active) return;
      if (data?.session?.user) {
        void hydrateSupabaseSession(
          data.session.user.id,
          data.session.user.email,
          data.session.user.user_metadata
        );
      } else {
        // Clear any stale cached user when no live Supabase session exists
        setCurrentUser(null);
        setAuthEmail(null);
        persistActiveUser(null);
      }
    });

    const { data: authListener } = client.auth.onAuthStateChange((event, session) => {
      if (!active) return;
      if ((event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED' || event === 'INITIAL_SESSION') && session?.user) {
        void hydrateSupabaseSession(
          session.user.id,
          session.user.email,
          session.user.user_metadata
        );
      } else if (event === 'SIGNED_OUT') {
        setCurrentUser(null);
        setAuthEmail(null);
        persistActiveUser(null);
      }
    });

    return () => {
      active = false;
      authListener?.subscription?.unsubscribe();
    };
  }, [initialUser]);

  const loginWithUsername = useCallback(
    async (username: string, password?: string): Promise<{ success: boolean; error?: string }> => {
      const cleanUsername = username.trim().toLowerCase();
      if (!cleanUsername) {
        return { success: false, error: 'Username is required.' };
      }

      // Check Supabase if configured
      if (isSupabaseConfigured() && password) {
        try {
          const client = getSharedSupabaseClient();
          if (client) {
            const email = cleanUsername.includes('@')
              ? cleanUsername
              : `${cleanUsername}@huluga.app`;

            const { data, error } = await client.auth.signInWithPassword({
              email,
              password,
            });

            if (error) {
              // Fallback: allow enrolled members with username + generated_password in profiles table
              let matchedProfile: any = null;

              const { data: rpcData, error: rpcError } = await client.rpc('member_login', {
                p_username: cleanUsername,
                p_password: password,
              });
              if (!rpcError && Array.isArray(rpcData) && rpcData[0]) {
                matchedProfile = rpcData[0];
              } else if (!rpcError && rpcData && !Array.isArray(rpcData)) {
                matchedProfile = rpcData;
              }

              if (matchedProfile) {
                if (matchedProfile.status === 'suspended') {
                  return { success: false, error: 'Account is suspended.' };
                }

                // Auto-upgrade pre-enrolled member to a real Supabase Auth session (JWT)
                // so RLS policies and auth.uid()-guarded RPCs work seamlessly.
                let resolvedId = matchedProfile.id;
                try {
                  const { data: upgradedAuth } = await client.auth.signUp({
                    email,
                    password,
                    options: {
                      data: {
                        username: matchedProfile.username,
                        full_name: matchedProfile.full_name,
                      },
                    },
                  });
                  if (upgradedAuth?.user?.id) {
                    resolvedId = upgradedAuth.user.id;
                  }
                } catch {
                  // Continue with matched profile if auto-upgrade is unavailable
                }

                const profile: UserProfile = sanitizeUserForSession({
                  id: resolvedId,
                  username: matchedProfile.username,
                  fullName: matchedProfile.full_name,
                  firstName: matchedProfile.first_name || undefined,
                  lastName: matchedProfile.last_name || undefined,
                  address: matchedProfile.address || undefined,
                  role: matchedProfile.role,
                  joinedDate: matchedProfile.joined_date,
                  status: matchedProfile.status,
                  avatarUrl: matchedProfile.avatar_url || undefined,
                  phoneNumber: matchedProfile.phone_number || undefined,
                  committedShares:
                    matchedProfile.committed_shares != null
                      ? Number(matchedProfile.committed_shares)
                      : undefined,
                  committedCapital:
                    matchedProfile.committed_capital != null
                      ? Number(matchedProfile.committed_capital)
                      : undefined,
                  creditLimit:
                    matchedProfile.credit_limit != null
                      ? Number(matchedProfile.credit_limit)
                      : undefined,
                });
                setCurrentUser(profile);
                persistActiveUser(profile);
                setAuthEmail(email.toLowerCase());
                return { success: true };
              }

              if (import.meta.env.MODE !== 'test') {
                return { success: false, error: error.message };
              }
            } else if (data.user) {
              // Fetch user profile from Supabase profiles table
              const profileData = await loadOwnProfile(client, data.user.id);

              if (profileData) {
                if (profileData.status === 'suspended') {
                  void client.auth.signOut();
                  return { success: false, error: 'Account is suspended.' };
                }
                const profile: UserProfile = sanitizeUserForSession({
                  id: profileData.id,
                  username: profileData.username,
                  fullName: profileData.full_name,
                  firstName: profileData.first_name || undefined,
                  lastName: profileData.last_name || undefined,
                  address: profileData.address || undefined,
                  role: profileData.role,
                  joinedDate: profileData.joined_date,
                  status: profileData.status,
                  avatarUrl: profileData.avatar_url || undefined,
                  phoneNumber: profileData.phone_number || undefined,
                  committedShares:
                    profileData.committed_shares != null
                      ? Number(profileData.committed_shares)
                      : undefined,
                  committedCapital:
                    profileData.committed_capital != null
                      ? Number(profileData.committed_capital)
                      : undefined,
                  creditLimit:
                    profileData.credit_limit != null
                      ? Number(profileData.credit_limit)
                      : undefined,
                });
                setCurrentUser(profile);
                persistActiveUser(profile);
                setAuthEmail(email.toLowerCase());
                return { success: true };
              }
            }
          }
        } catch (err) {
          if (import.meta.env.MODE !== 'test') {
            return {
              success: false,
              error: err instanceof Error ? err.message : 'Supabase authentication failed.',
            };
          }
          // If Supabase auth network call fails in test mode, fall through to local lookup
        }
      }

      if (import.meta.env.MODE !== 'test' && isSupabaseConfigured()) {
        return { success: false, error: 'Please enter your Supabase email/username and password.' };
      }

      // Local storage lookup
      let user = availableUsers.find(
        (u) => u.username.toLowerCase() === cleanUsername || u.id.toLowerCase() === cleanUsername
      );

      if (!user) {
        try {
          const freshProfiles = await localStorageAdapter.getProfiles();
          user = freshProfiles.find(
            (u) => u.username.toLowerCase() === cleanUsername || u.id.toLowerCase() === cleanUsername
          );
          if (user) {
            setAvailableUsers(freshProfiles);
          }
        } catch {}
      }

      if (!user) {
        user = INITIAL_PROFILES.find(
          (u) => u.username.toLowerCase() === cleanUsername || u.id.toLowerCase() === cleanUsername
        );
      }

      if (!user) {
        return { success: false, error: 'User not found.' };
      }

      if (user.status === 'suspended') {
        return { success: false, error: 'Account is suspended.' };
      }

      const safeUser = sanitizeUserForSession(user);
      setCurrentUser(safeUser);
      persistActiveUser(safeUser);

      return { success: true };
    },
    [availableUsers]
  );

  const registerWithUsername = useCallback(
    async (
      username: string,
      fullName: string,
      password?: string
    ): Promise<{ success: boolean; error?: string }> => {
      const cleanUsername = username.trim().toLowerCase();
      const cleanFullName = fullName.trim();

      if (!cleanUsername || !cleanFullName) {
        return { success: false, error: 'Username and Full Name are required.' };
      }

      if (import.meta.env.MODE !== 'test' && isSupabaseConfigured()) {
        if (!password || password.length < 6) {
          return { success: false, error: 'Password must be at least 6 characters.' };
        }
        const client = getSharedSupabaseClient();
        if (!client) {
          return { success: false, error: 'Supabase credentials are missing.' };
        }
        const email = cleanUsername.includes('@')
          ? cleanUsername
          : `${cleanUsername}@huluga.app`;

        const { data, error } = await client.auth.signUp({
          email,
          password,
          options: {
            data: {
              username: cleanUsername.split('@')[0],
              full_name: cleanFullName,
            },
          },
        });

        if (error) {
          // The database refuses a username the treasurer has already enrolled.
          const isReserved = /database error saving new user|reserved for an enrolled/i.test(error.message);
          return {
            success: false,
            error: isReserved
              ? 'This username belongs to an enrolled member. If it is yours, sign in with the password your treasurer gave you.'
              : error.message,
          };
        }

        if (!data.session) {
          return {
            success: false,
            error: 'Account created! Please confirm your email in Supabase (or disable email confirmation) then sign in.',
          };
        }

        const { data: profileData } = await client
          .from('profiles')
          .select('*')
          .eq('id', data.user!.id)
          .maybeSingle();

        const newProfile: UserProfile = profileData
          ? {
              id: profileData.id,
              username: profileData.username,
              fullName: profileData.full_name,
              role: profileData.role,
              avatarUrl: profileData.avatar_url || undefined,
              phoneNumber: profileData.phone_number || undefined,
              joinedDate: profileData.joined_date,
              status: profileData.status,
            }
          : {
              id: data.user!.id,
              username: cleanUsername.split('@')[0],
              fullName: cleanFullName,
              role: 'member',
              joinedDate: toISODateString(new Date()),
              status: 'active',
            };

        const safeProfile = sanitizeUserForSession(newProfile);
        setCurrentUser(safeProfile);
        persistActiveUser(safeProfile);
        return { success: true };
      }

      // Check if username already exists
      const existing = availableUsers.some(
        (u) => u.username.toLowerCase() === cleanUsername
      );
      if (existing) {
        return { success: false, error: 'A member with this username already exists.' };
      }

      const newProfile: UserProfile = {
        id: `user-${Date.now()}`,
        username: cleanUsername,
        fullName: cleanFullName,
        role: 'member',
        joinedDate: toISODateString(new Date()),
        status: 'active',
        avatarUrl: `https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?w=150`,
      };

      try {
        await localStorageAdapter.createProfile(newProfile);
      } catch {
        // Continue even if local storage adapter had seeded conflicts
      }

      setAvailableUsers((prev) => [...prev, newProfile]);
      const safeLocalProfile = sanitizeUserForSession(newProfile);
      setCurrentUser(safeLocalProfile);
      persistActiveUser(safeLocalProfile);

      return { success: true };
    },
    [availableUsers]
  );

  const loginWithGoogle = useCallback(async (): Promise<{ success: boolean; error?: string }> => {
    if (isSupabaseConfigured()) {
      try {
        const client = getSharedSupabaseClient();
        if (client) {
          // Preserve an invite link across the OAuth redirect: the hash fragment
          // (#/invite/<token>) is not sent to Google, so keep it in localStorage.
          if (typeof window !== 'undefined') {
            rememberPendingInviteFromLocation();
          }
          const redirectTo =
            typeof window !== 'undefined'
              ? `${window.location.origin}${window.location.pathname}`
              : undefined;
          const { error } = await client.auth.signInWithOAuth({
            provider: 'google',
            options: {
              redirectTo,
            },
          });
          if (error) {
            return { success: false, error: error.message };
          }
          return { success: true };
        }
      } catch (err) {
        if (import.meta.env.MODE !== 'test') {
          return {
            success: false,
            error: err instanceof Error ? err.message : 'Google sign-in failed.',
          };
        }
      }
    }

    // Google login interactive demo stub
    let googleUser = availableUsers.find((u) => u.username === 'google_member');
    if (!googleUser) {
      googleUser = {
        id: 'user-google-demo',
        username: 'google_member',
        fullName: 'Demo Google Member',
        role: 'member',
        joinedDate: toISODateString(new Date()),
        status: 'active',
        avatarUrl: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150',
      };
      try {
        await localStorageAdapter.createProfile(googleUser);
      } catch {}
      setAvailableUsers((prev) => [...prev, googleUser!]);
    }

    const safeGoogleUser = sanitizeUserForSession(googleUser);
    setCurrentUser(safeGoogleUser);
    persistActiveUser(safeGoogleUser);

    return { success: true };
  }, [availableUsers]);

  const logout = useCallback(() => {
    setCurrentUser(null);
    setAuthEmail(null);
    if (import.meta.env.MODE !== 'test' && isSupabaseConfigured()) {
      try {
        const client = getSharedSupabaseClient();
        if (client) {
          void client.auth.signOut();
        }
      } catch {}
    }
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.setItem(ACTIVE_USER_STORAGE_KEY, 'none');
      }
    } catch {}
  }, []);

  const switchDemoUser = useCallback(
    (userId: string) => {
      const cleanId = userId.trim().toLowerCase();
      const user =
        availableUsers.find(
          (u) => u.id.toLowerCase() === cleanId || u.username.toLowerCase() === cleanId
        ) ||
        INITIAL_PROFILES.find(
          (u) => u.id.toLowerCase() === cleanId || u.username.toLowerCase() === cleanId
        );

      if (user) {
        const safeUser = sanitizeUserForSession(user);
        setCurrentUser(safeUser);
        persistActiveUser(safeUser);
      } else {
        console.warn(`[switchDemoUser] User not found for ID or username: ${userId}`);
      }
    },
    [availableUsers]
  );

  const changePassword = useCallback(
    async (newPassword: string): Promise<{ success: boolean; error?: string }> => {
      const trimmed = newPassword.trim();
      if (trimmed.length < 6) {
        return { success: false, error: 'Password must be at least 6 characters.' };
      }
      if (!currentUser) {
        return { success: false, error: 'No signed-in user.' };
      }

      if (isSupabaseConfigured()) {
        try {
          const client = getSharedSupabaseClient();
          if (client) {
            const { data: authData } = await client.auth.getUser();
            if (authData?.user) {
              const { error: authErr } = await client.auth.updateUser({ password: trimmed });
              if (authErr) {
                return { success: false, error: authErr.message };
              }
              // Clear temporary credentials once the member sets a real Supabase Auth password
              await client
                .from('profiles')
                .update({ generated_password: null })
                .eq('id', currentUser.id);
              try {
                await client.from('member_credentials').delete().eq('profile_id', currentUser.id);
              } catch {
                // credentials table may not exist yet on older deployments
              }
            } else {
              const { error: rpcErr } = await client.rpc('member_change_password', {
                p_profile_id: currentUser.id,
                p_new_password: trimmed,
              });
              if (rpcErr) {
                return { success: false, error: rpcErr.message };
              }
            }
          }
        } catch (err) {
          if (import.meta.env.MODE !== 'test') {
            return {
              success: false,
              error: err instanceof Error ? err.message : 'Failed to update password.',
            };
          }
        }
      }

      const updatedUser: UserProfile = {
        ...currentUser,
        generatedPassword: trimmed,
      };
      const safeUpdatedUser = sanitizeUserForSession(updatedUser);
      setCurrentUser(safeUpdatedUser);
      setAvailableUsers((prev) =>
        prev.map((u) => (u.id === updatedUser.id ? updatedUser : u))
      );
      try {
        await localStorageAdapter.createProfile(updatedUser);
      } catch {}
      persistActiveUser(safeUpdatedUser);

      return { success: true };
    },
    [currentUser]
  );

  const isAuthenticated = Boolean(currentUser);
  const isSuperAdmin = isSuperAdminEmail(authEmail);
  const isTreasurer = currentUser?.role === 'treasurer' && !isSuperAdmin;

  const value = useMemo<AuthContextValue>(
    () => ({
      currentUser,
      authEmail,
      isAuthenticated,
      isTreasurer,
      isSuperAdmin,
      loginWithUsername,
      registerWithUsername,
      loginWithGoogle,
      logout,
      changePassword,
      switchDemoUser,
      availableUsers,
    }),
    [
      currentUser,
      authEmail,
      isAuthenticated,
      isTreasurer,
      isSuperAdmin,
      loginWithUsername,
      registerWithUsername,
      loginWithGoogle,
      logout,
      changePassword,
      switchDemoUser,
      availableUsers,
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}

export { AuthContext };
