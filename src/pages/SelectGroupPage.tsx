import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Users, FolderPlus, Lock } from 'lucide-react';
import { Button } from '../components/common/Button';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { getSharedSupabaseClient, isSupabaseConfigured } from '../services/supabaseAdapter';

export const SelectGroupPage: React.FC = () => {
  const { currentUser, isSuperAdmin, isTreasurer } = useAuth();
  const { showToast } = useToast();
  const navigate = useNavigate();
  const [items, setItems] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [isRestricted, setIsRestricted] = useState(false);
  const [canCreateGroups, setCanCreateGroups] = useState(true);

  const uid = (currentUser as any)?.authUserId || currentUser?.id;

  useEffect(() => {
    if (isSuperAdmin) {
      navigate('/admin', { replace: true });
    }
  }, [isSuperAdmin, navigate]);

  useEffect(() => {
    const load = async () => {
      if (!isSupabaseConfigured() || !uid) { setLoading(false); return; }
      const client = getSharedSupabaseClient();
      if (!client) { setLoading(false); return; }
      try {
        let restricted = false;
        let allowedSet: Set<string> | null = null;
        let allowCreate = true;
        try {
          const { data: rData } = await (client as any).rpc('get_my_group_restriction');
          if (rData && typeof rData === 'object' && rData.is_restricted) {
            restricted = true;
            allowedSet = new Set(
              Array.isArray(rData.allowed_group_ids) ? rData.allowed_group_ids : []
            );
            allowCreate = rData.can_create_groups !== false;
          }
        } catch {
          // Older DB without restriction RPC
        }
        setIsRestricted(restricted);
        setCanCreateGroups(allowCreate);

        let { data: profiles } = await client
          .from('profiles')
          .select('id,group_id,role,full_name,status')
          .eq('auth_user_id', uid)
          .eq('status', 'active');
        if (!profiles || profiles.length === 0) {
          const { data: byId } = await client
            .from('profiles')
            .select('id,group_id,role,full_name,status')
            .eq('id', uid)
            .eq('status', 'active');
          profiles = byId || [];
        }
        // Only real group memberships are listed. A profile with no group_id is an
        // account that has not joined any group yet (invitee / treasurer onboarding).
        const memberships = (profiles || []).filter((p: any) => Boolean(p.group_id));
        const memberGroupIds = Array.from(new Set(memberships.map((p: any) => p.group_id)));

        // Treasurers promoted by the super admin own groups via owner_auth_user_id
        // even though their account-level profile has group_id = null.
        const { data: ownedGroups } = await client
          .from('groups')
          .select('id,name,group_type,share_value,default_monthly_interest_rate,currency_symbol')
          .eq('owner_auth_user_id', uid)
          .order('created_at', { ascending: true });

        let memberGroups: any[] = [];
        if (memberGroupIds.length > 0) {
          const { data } = await client
            .from('groups')
            .select('id,name,group_type,share_value,default_monthly_interest_rate,currency_symbol')
            .in('id', memberGroupIds);
          memberGroups = data || [];
        }
        const byId = new Map<string, any>();
        for (const g of memberGroups) byId.set(g.id, g);
        for (const g of ownedGroups || []) byId.set(g.id, g);

        const mergedByGroup = new Map<string, any>();
        for (const p of memberships) {
          mergedByGroup.set(p.group_id, {
            ...p,
            group: byId.get(p.group_id) || { id: p.group_id, name: 'Huluga Group' },
          });
        }
        for (const g of ownedGroups || []) {
          if (!mergedByGroup.has(g.id)) {
            mergedByGroup.set(g.id, {
              id: `owner-${g.id}`,
              profileId: undefined,
              group_id: g.id,
              role: 'treasurer',
              group: g,
            });
          } else {
            const existing = mergedByGroup.get(g.id);
            mergedByGroup.set(g.id, { ...existing, role: 'treasurer', group: g });
          }
        }
        const merged = Array.from(mergedByGroup.values()).filter((item: any) =>
          !allowedSet ? true : allowedSet.has(item.group_id)
        );
        setItems(merged);
        setLoading(false);
        try {
          const has = uid ? window.localStorage.getItem('huluga_active_group_' + uid) : null;
          if (merged.length === 1 && merged[0]?.group_id) {
            // If the user's currently active group is stale (not one of their
            // memberships/owned groups), realign it to their only group.
            const activeIsMember = has ? merged.some((m: any) => m.group_id === has) : false;
            if (!has || !activeIsMember) {
              window.localStorage.setItem('huluga_active_group_' + uid, merged[0].group_id);
              const profId = merged[0]?.profileId ?? (String(merged[0]?.id || '').startsWith('owner-') ? undefined : merged[0]?.id);
              if (profId) window.localStorage.setItem('huluga_active_profile_' + uid, profId);
              else window.localStorage.removeItem('huluga_active_profile_' + uid);
              window.location.hash = '#/';
              window.location.reload();
            }
          }
        } catch {}
      } catch {
        setLoading(false);
      }
    };
    void load();
  }, [uid]);

  const pick = (groupId: string, profileId?: string) => {
    if (!uid || !groupId) return;
    try {
      window.localStorage.setItem('huluga_active_group_' + uid, groupId);
      if (profileId) window.localStorage.setItem('huluga_active_profile_' + uid, profileId);
      else window.localStorage.removeItem('huluga_active_profile_' + uid);
    } catch {}
    showToast('Group selected.', 'success');
    window.location.hash = '#/';
    window.location.reload();
  };

  if (isSuperAdmin) return null;

  return (
    <div className="min-h-screen flex items-center justify-center p-4 bg-zinc-50 dark:bg-zinc-950">
      <div className="w-full max-w-lg rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-6 space-y-4">
        <div>
          <h1 className="text-lg font-semibold text-zinc-900 dark:text-zinc-100">Choose group</h1>
          <p className="text-sm text-zinc-500 dark:text-zinc-400 mt-1">Select which Huluga group you want to manage right now.</p>
          {isRestricted && (
            <div className="mt-2 inline-flex items-center gap-1.5 text-xs font-medium px-2.5 py-1 rounded-full bg-amber-100 text-amber-900 dark:bg-amber-950/60 dark:text-amber-200">
              <Lock className="w-3 h-3" />
              Access locked by Super Admin
            </div>
          )}
        </div>
        {loading ? <p className="text-sm text-zinc-500">Loading...</p> : items.length === 0 ? (
          <div className="rounded-xl border border-amber-200 bg-amber-50 dark:bg-amber-950/30 dark:border-amber-900 p-4 space-y-2">
            <p className="text-sm font-medium text-amber-900 dark:text-amber-200">No group access yet</p>
            <p className="text-xs text-amber-800 dark:text-amber-300">
              If you are a member, ask your treasurer for an invite link. If you are a treasurer, your account must be promoted by the super admin; after that you can create up to 3 groups from My Groups.
            </p>
            {isTreasurer && canCreateGroups && (
              <Button variant="primary" size="sm" className="min-h-[40px]" onClick={() => navigate('/my-groups')} icon={<FolderPlus className="w-4 h-4" />}>
                Go to My Groups
              </Button>
            )}
          </div>
        ) : (
          <div className="space-y-2">
            {items.map((m) => (
              <button
                key={m.id}
                onClick={() =>
                  pick(
                    m.group_id,
                    String(m.id || '').startsWith('owner-') ? undefined : m.id
                  )
                }
                className="w-full text-left rounded-xl border border-zinc-200 dark:border-zinc-700 p-4 hover:border-emerald-400 hover:bg-emerald-50/40 dark:hover:bg-emerald-950/20 transition-colors"
              >
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-medium text-zinc-900 dark:text-zinc-100">{m.group?.name || 'Huluga Group'}</span>
                      <span className={`inline-flex items-center px-1.5 py-0.5 rounded-full text-[10px] font-semibold uppercase tracking-wide ${m.group?.group_type === 'coop' ? 'bg-sky-100 text-sky-800 dark:bg-sky-950/60 dark:text-sky-300' : 'bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300'}`}>
                        {m.group?.group_type === 'coop' ? 'Coop' : 'Huluga'}
                      </span>
                    </div>
                    <div className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">Role: {m.role} {m.group?.share_value ? `• Per share ${m.group.share_value}` : ''}</div>
                  </div>
                  <Users className="w-4 h-4 text-zinc-400" />
                </div>
              </button>
            ))}
            {isTreasurer && canCreateGroups && (
              <Button variant="outline" size="sm" onClick={() => navigate('/my-groups')} icon={<FolderPlus className="w-4 h-4" />}>
                Manage my groups
              </Button>
            )}
          </div>
        )}
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={() => window.location.reload()}>Check again</Button>
          <Button variant="ghost" size="sm" onClick={() => { try { if (uid) { window.localStorage.removeItem('huluga_active_group_' + uid); window.localStorage.removeItem('huluga_active_profile_' + uid); } } catch {}; window.location.hash = '#/login'; window.location.reload(); }}>Back to login</Button>
        </div>
      </div>
    </div>
  );
};
