import React, { useEffect, useState } from 'react';
import { Plus, Shield, CheckCircle2, AlertTriangle, UserPlus, Users, ArrowLeftRight } from 'lucide-react';
import { PageHeader } from '../components/common/PageHeader';
import { Button } from '../components/common/Button';
import { useData } from '../context/DataContext';
import { useToast } from '../context/ToastContext';
import { useAuth } from '../context/AuthContext';
import { getSharedSupabaseClient, isSupabaseConfigured } from '../services/supabaseAdapter';
import type { HulugaGroup } from '../types';

const DEFAULT_GROUP_ID = '00000000-0000-0000-0000-000000000001';
const newId = () => (globalThis.crypto?.randomUUID?.() || `g_${Date.now()}_${Math.random().toString(16).slice(2)}`);

export const GroupAdminPage: React.FC = () => {
  const { settings, updateSettings, refreshData } = useData();
  const { showToast } = useToast();
  const { authEmail } = useAuth();
  const [groups, setGroups] = useState<HulugaGroup[]>([]);
  const [activeGroupId, setActiveGroupId] = useState<string>(DEFAULT_GROUP_ID);
  const [saving, setSaving] = useState(false);
  const [promoteEmail, setPromoteEmail] = useState('');
  const [promoting, setPromoting] = useState(false);
  const [accounts, setAccounts] = useState<any[]>([]);

  useEffect(() => {
    if (!settings) return;
    const gs = (settings.groups && settings.groups.length > 0)
      ? settings.groups
      : [{
          id: DEFAULT_GROUP_ID,
          name: settings.organizationName || 'Huluga Community Fund',
          shareValue: settings.shareValue ?? 2000,
          defaultMonthlyInterestRate: settings.defaultMonthlyInterestRate ?? 10,
          currencySymbol: settings.currencySymbol || 'PHP',
        }];
    setGroups(gs);
    setActiveGroupId(settings.activeGroupId || gs[0].id);
  }, [settings]);

  const loadAccounts = async () => {
    if (!isSupabaseConfigured()) return;
    const client = getSharedSupabaseClient();
    if (!client) return;
    const { data } = await client.from('profiles').select('id,full_name,username,email,role,status,group_id,auth_user_id,created_at').order('created_at', { ascending: false }).limit(50);
    const list = (data || []).filter((p: any) => (p.email || '').toLowerCase() !== (authEmail || '').toLowerCase());
    setAccounts(list);
  };

  useEffect(() => { void loadAccounts(); }, [authEmail]);

  const currency = settings?.currencySymbol || 'PHP';

  const save = async (nextGroups: HulugaGroup[], nextActiveId: string, message: string) => {
    setSaving(true);
    try {
      const nextActive = nextGroups.find((g) => g.id === nextActiveId) || nextGroups[0];
      await updateSettings({
        ...settings,
        organizationName: nextActive?.name || settings?.organizationName || 'Huluga Community Fund',
        currencySymbol: nextActive?.currencySymbol || settings?.currencySymbol || 'PHP',
        shareValue: Number(nextActive?.shareValue ?? 2000),
        defaultMonthlyInterestRate: Number(nextActive?.defaultMonthlyInterestRate ?? 10),
        activeGroupId: nextActive?.id || nextActiveId,
        groups: nextGroups,
      } as any);
      await refreshData();
      showToast(message, 'success');
    } catch (e: any) {
      showToast(e?.message || 'Could not save group settings.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const promoteTreasurer = async () => {
    const email = promoteEmail.trim().toLowerCase();
    if (!email || !email.includes('@')) { showToast('Enter a valid Gmail/email address.', 'error'); return; }
    if (!isSupabaseConfigured()) { showToast('Supabase is not configured.', 'error'); return; }
    setPromoting(true);
    try {
      const client = getSharedSupabaseClient();
      if (!client) throw new Error('Supabase client unavailable');
      const { error } = await client.rpc('promote_to_treasurer', { p_email: email });
      if (error) throw error;
      setPromoteEmail('');
      showToast(`${email} is now a Treasurer. They can create up to 3 groups.`, 'success');
      await loadAccounts();
    } catch (e: any) {
      showToast(e?.message || 'Could not promote account.', 'error');
    } finally {
      setPromoting(false);
    }
  };

  const addGroup = async () => {
    const g: HulugaGroup = {
      id: newId(),
      name: `Huluga ${groups.length + 1}`,
      shareValue: 2000,
      defaultMonthlyInterestRate: 10,
      currencySymbol: settings?.currencySymbol || 'PHP',
      isActive: true,
    };
    const next = [...groups, g];
    setGroups(next);
    setActiveGroupId(g.id);
    await save(next, g.id, `${g.name} created. It has its own members and records.`);
  };

  const updateGroup = (id: string, patch: Partial<HulugaGroup>) => {
    setGroups((prev) => prev.map((g) => (g.id === id ? { ...g, ...patch } : g)));
  };

  const switchGroup = async (id: string) => {
    const g = groups.find((x) => x.id === id);
    if (!g) return;
    setActiveGroupId(id);
    await save(groups, id, `Switched to ${g.name}.`);
  };

  const saveActive = async () => {
    const g = groups.find((x) => x.id === activeGroupId);
    if (!g) return;
    if (!g.name.trim()) { showToast('Group name is required.', 'error'); return; }
    if (!Number(g.shareValue) || Number(g.shareValue) <= 0) { showToast('Per-share amount must be greater than 0.', 'error'); return; }
    await save(groups, activeGroupId, `${g.name} saved.`);
  };

  return (
    <div className="space-y-5 sm:space-y-6">
      <PageHeader
        title="Super Admin"
        description="Promote treasurers and oversee Huluga groups. No member, loan, or share actions here."
        badge={<span className="inline-flex items-center gap-1 text-[11px] font-medium px-2 py-1 rounded-full bg-emerald-100 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300"><Shield className="w-3 h-3" />{authEmail || 'Super admin'}</span>}
      />

      <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4 space-y-3">
        <div className="flex items-center gap-2">
          <UserPlus className="w-4 h-4 text-emerald-600" />
          <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">Promote to Treasurer</h3>
        </div>
        <p className="text-xs text-zinc-500 dark:text-zinc-400">The person must sign in with Google first. Enter their Gmail, then promote them. Each treasurer can create up to 3 groups.</p>
        <div className="flex flex-col sm:flex-row gap-2">
          <input
            type="email"
            value={promoteEmail}
            onChange={(e) => setPromoteEmail(e.target.value)}
            placeholder="treasurer@gmail.com"
            className="flex-1 h-11 px-3 text-sm rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-800"
          />
          <Button variant="primary" size="md" className="min-h-[44px]" onClick={promoteTreasurer} disabled={promoting}>
            {promoting ? 'Promoting...' : 'Make Treasurer'}
          </Button>
        </div>
        <div className="pt-2 border-t border-zinc-100 dark:border-zinc-800">
          <div className="flex items-center gap-2 mb-2 text-xs font-medium text-zinc-700 dark:text-zinc-300"><Users className="w-3.5 h-3.5" />Registered accounts</div>
          {accounts.length === 0 ? (
            <p className="text-xs text-zinc-500 dark:text-zinc-400">No accounts found yet. Ask the treasurer to sign in with Google first.</p>
          ) : (
            <div className="space-y-2 max-h-72 overflow-auto pr-1">
              {accounts.map((a) => {
                const isTreasurer = a.role === 'treasurer';
                return (
                  <div key={a.id} className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 py-2 border-b border-zinc-100 dark:border-zinc-800 last:border-0">
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-zinc-800 dark:text-zinc-200 truncate">{a.full_name || a.username || 'Unnamed account'}</div>
                      <div className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">{a.email || a.username || 'no email'}{a.auth_user_id ? ' ? signed in' : ''}</div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0 self-start sm:self-auto">
                      <span className={`text-[11px] px-2 py-0.5 rounded-full ${isTreasurer ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300' : 'bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300'}`}>{a.role}</span>
                      {a.email && (
                        <button
                          type="button"
                          disabled={promoting}
                          title={isTreasurer ? 'Switch to Member' : 'Switch to Treasurer'}
                          onClick={async () => {
                            try {
                              setPromoting(true);
                              const client = getSharedSupabaseClient();
                              if (!client) throw new Error('Supabase client unavailable');
                              const rpc = isTreasurer ? 'demote_to_member' : 'promote_to_treasurer';
                              const { error } = await client.rpc(rpc, { p_email: a.email });
                              if (error) throw error;
                              showToast(isTreasurer ? `${a.email} is now a Member.` : `${a.email} is now a Treasurer.`, 'success');
                              await loadAccounts();
                            } catch (e:any) { showToast(e?.message || 'Could not update account role.', 'error'); }
                            finally { setPromoting(false); }
                          }}
                          className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-zinc-300 dark:border-zinc-700 text-xs font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-50"
                        >
                          <ArrowLeftRight className="w-3.5 h-3.5" />
                          {isTreasurer ? 'Make Member' : 'Make Treasurer'}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      <div className="rounded-xl border border-amber-200 bg-amber-50 dark:bg-amber-950/30 dark:border-amber-900 p-3 text-xs text-amber-900 dark:text-amber-200 flex gap-2">
        <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
        <span>Groups are isolated. Each group has one treasurer owner. Treasurers manage their own groups (up to 3) from their account.</span>
      </div>

      <div className="flex items-center justify-between gap-3">
        <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">Groups overview</h2>
        <Button variant="outline" size="sm" onClick={addGroup} disabled={saving} icon={<Plus className="w-3.5 h-3.5" />}>Add group</Button>
      </div>

      <div className="grid gap-3">
        {groups.map((g) => {
          const isActive = g.id === activeGroupId;
          return (
            <div key={g.id} className={`rounded-2xl border p-4 ${isActive ? 'border-emerald-400 bg-emerald-50/40 dark:bg-emerald-950/20 dark:border-emerald-800' : 'border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900'}`}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">{g.name || 'Untitled group'}</h3>
                    {isActive && <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-400"><CheckCircle2 className="w-3.5 h-3.5" />Active</span>}
                  </div>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">Per share {currency}{Number(g.shareValue||0).toLocaleString()}  � Interest {Number(g.defaultMonthlyInterestRate||0)}% / month</p>
                  {g.ownerAuthUserId && <p className="text-[11px] text-zinc-400 mt-0.5">Owner: {g.ownerAuthUserId.slice(0,8)}�</p>}
                </div>
                {!isActive && <Button variant="outline" size="sm" onClick={() => switchGroup(g.id)} disabled={saving}>Switch</Button>}
              </div>

              {isActive && (
                <div className="mt-4 space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <label className="text-xs text-zinc-700 dark:text-zinc-300">Group name
                      <input className="mt-1 w-full h-11 px-3 text-sm rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-800" value={g.name} onChange={(e) => updateGroup(g.id, { name: e.target.value })} />
                    </label>
                    <label className="text-xs text-zinc-700 dark:text-zinc-300">Per-share amount ({currency})
                      <input type="number" min="1" step="100" className="mt-1 w-full h-11 px-3 text-sm rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-800" value={g.shareValue} onChange={(e) => updateGroup(g.id, { shareValue: parseFloat(e.target.value) || 0 })} />
                    </label>
                    <label className="text-xs text-zinc-700 dark:text-zinc-300">Monthly interest rate (%)
                      <input type="number" min="0" step="0.1" className="mt-1 w-full h-11 px-3 text-sm rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-800" value={g.defaultMonthlyInterestRate} onChange={(e) => updateGroup(g.id, { defaultMonthlyInterestRate: parseFloat(e.target.value) || 0 })} />
                    </label>
                  </div>
                  <div className="flex justify-end">
                    <Button variant="primary" size="md" className="min-h-[44px] w-full sm:w-auto" onClick={saveActive} disabled={saving}>{saving ? 'Saving...' : 'Save group'}</Button>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
