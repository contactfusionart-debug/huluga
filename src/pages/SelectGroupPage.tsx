import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Users } from 'lucide-react';
import { Button } from '../components/common/Button';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { getSharedSupabaseClient, isSupabaseConfigured } from '../services/supabaseAdapter';

export const SelectGroupPage: React.FC = () => {
  const { currentUser, isSuperAdmin } = useAuth();
  const { showToast } = useToast();
  const navigate = useNavigate();
  const [items, setItems] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  const uid = (currentUser as any)?.authUserId || currentUser?.id;

  useEffect(() => {
    const load = async () => {
      if (!isSupabaseConfigured() || !uid) { setLoading(false); return; }
      const client = getSharedSupabaseClient();
      if (!client) { setLoading(false); return; }
      let { data: profiles } = await client.from('profiles').select('id,group_id,role,full_name,status').eq('auth_user_id', uid).eq('status','active');
      if (!profiles || profiles.length === 0) {
        const { data: byId } = await client.from('profiles').select('id,group_id,role,full_name,status').eq('id', uid).eq('status','active');
        profiles = byId || [];
      }
      const groupIds = Array.from(new Set((profiles || []).map((p: any) => p.group_id).filter(Boolean)));
      let groups: any[] = [];
      if (groupIds.length > 0) {
        const { data } = await client.from('groups').select('id,name,share_value,default_monthly_interest_rate,currency_symbol').in('id', groupIds);
        groups = data || [];
      }
      // fallback to settings groups
      const { data: settingsRow } = await client.from('app_settings').select('groups').eq('id','00000000-0000-0000-0000-000000000001').maybeSingle();
      const settingsGroups = Array.isArray((settingsRow as any)?.groups) ? (settingsRow as any).groups : [];
      const byId = new Map(groups.map((g:any)=>[g.id,g]));
      for (const sg of settingsGroups) { if (sg?.id && !byId.has(sg.id)) byId.set(sg.id, sg); }
      const merged = (profiles || []).map((p:any) => { const gid = p.group_id || '00000000-0000-0000-0000-000000000001'; return { ...p, group_id: gid, group: byId.get(gid) || byId.get(p.group_id) || { id: gid, name: 'Huluga Group' } }; });
      setItems(merged);
      setLoading(false);
      try {
        const has = uid ? window.localStorage.getItem('huluga_active_group_' + uid) : null;
        if (!has && merged.length === 1 && merged[0]?.group_id) {
          window.localStorage.setItem('huluga_active_group_' + uid, merged[0].group_id);
          if (merged[0]?.id) window.localStorage.setItem('huluga_active_profile_' + uid, merged[0].id);
          window.location.hash = '#/';
          window.location.reload();
          return;
        }
        // No memberships: show onboarding screen (no auto-redirect).
      } catch {}
    };
    void load();
  }, [uid]);

  const pick = (groupId: string, profileId?: string) => {
    if (!uid || !groupId) return;
    try {
      window.localStorage.setItem('huluga_active_group_' + uid, groupId);
      if (profileId) window.localStorage.setItem('huluga_active_profile_' + uid, profileId);
    } catch {}
    showToast('Group selected.', 'success');
    window.location.hash = '#/';
    window.location.reload();
  };

  if (isSuperAdmin) { navigate('/admin', { replace: true }); return null; }

  return (
    <div className="min-h-screen flex items-center justify-center p-4 bg-zinc-50 dark:bg-zinc-950">
      <div className="w-full max-w-lg rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-6 space-y-4">
        <div>
          <h1 className="text-lg font-semibold text-zinc-900 dark:text-zinc-100">Choose group</h1>
          <p className="text-sm text-zinc-500 dark:text-zinc-400 mt-1">Select which Huluga group you want to manage right now.</p>
        </div>
        {loading ? <p className="text-sm text-zinc-500">Loading...</p> : items.length === 0 ? (
          <div className="rounded-xl border border-amber-200 bg-amber-50 dark:bg-amber-950/30 dark:border-amber-900 p-4 space-y-2">
            <p className="text-sm font-medium text-amber-900 dark:text-amber-200">No group access yet</p>
            <p className="text-xs text-amber-800 dark:text-amber-300">If you are a member, ask your treasurer for an invite link. If you are a treasurer, sign in with Google then ask the super admin to promote your account. After that, you can create up to 3 groups.</p>
          </div>
        ) : (
          <div className="space-y-2">
            {items.map((m) => (
              <button key={m.id} onClick={() => pick(m.group_id, m.id)} className="w-full text-left rounded-xl border border-zinc-200 dark:border-zinc-700 p-4 hover:border-emerald-400 hover:bg-emerald-50/40 dark:hover:bg-emerald-950/20 transition-colors">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <div className="text-sm font-medium text-zinc-900 dark:text-zinc-100">{m.group?.name || 'Huluga Group'}</div>
                    <div className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">Role: {m.role} {m.group?.share_value ? `• Per share ${m.group.share_value}` : ''}</div>
                  </div>
                  <Users className="w-4 h-4 text-zinc-400" />
                </div>
              </button>
            ))}
          </div>
        )}
        <div className="flex gap-2"><Button variant="outline" size="sm" onClick={() => window.location.reload()}>Check again</Button><Button variant="ghost" size="sm" onClick={() => { try { if (uid) { window.localStorage.removeItem('huluga_active_group_'+uid); window.localStorage.removeItem('huluga_active_profile_'+uid);} } catch {}; window.location.hash='#/login'; window.location.reload(); }}>Back to login</Button></div>
      </div>
    </div>
  );
};
