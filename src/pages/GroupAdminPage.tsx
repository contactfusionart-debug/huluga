import React, { useEffect, useState } from 'react';
import { Shield, CheckCircle2, AlertTriangle, Users, ArrowLeftRight, FolderOpen } from 'lucide-react';
import { PageHeader } from '../components/common/PageHeader';
import { useToast } from '../context/ToastContext';
import { useAuth } from '../context/AuthContext';
import { getSharedSupabaseClient, isSupabaseConfigured } from '../services/supabaseAdapter';

interface AdminGroupRow {
  id: string;
  name: string;
  shareValue: number;
  defaultMonthlyInterestRate: number;
  currencySymbol?: string;
  ownerAuthUserId?: string;
  ownerProfileId?: string;
}

/**
 * Super admin dashboard: account / role / group oversight only.
 * - Lists registered accounts and switches each account between member and treasurer.
 * - Shows a read-only overview of groups. No member, loan, share, or group-edit actions.
 */
export const GroupAdminPage: React.FC = () => {
  const { showToast } = useToast();
  const { authEmail, currentUser } = useAuth();
  const [groups, setGroups] = useState<AdminGroupRow[]>([]);
  const [groupsLoading, setGroupsLoading] = useState(true);
  const [promoting, setPromoting] = useState(false);
  const [accounts, setAccounts] = useState<any[]>([]);

  const superAdminUid = (currentUser as any)?.authUserId || currentUser?.id;

  const loadAccounts = async () => {
    if (!isSupabaseConfigured()) return;
    const client = getSharedSupabaseClient();
    if (!client) return;
    const { data } = await client
      .from('profiles')
      .select('id,full_name,username,email,role,status,group_id,auth_user_id,created_at')
      .order('created_at', { ascending: false })
      .limit(500);
    const list = (data || []).filter((p: any) => {
      if (p.id === superAdminUid || p.auth_user_id === superAdminUid) return false;
      return (p.email || '').toLowerCase() !== (authEmail || '').toLowerCase();
    });
    setAccounts(list);
  };

  const loadGroups = async () => {
    if (!isSupabaseConfigured()) {
      setGroupsLoading(false);
      return;
    }
    const client = getSharedSupabaseClient();
    if (!client) {
      setGroupsLoading(false);
      return;
    }
    try {
      const { data, error } = await client
        .from('groups')
        .select('id,name,share_value,default_monthly_interest_rate,currency_symbol,owner_auth_user_id,owner_profile_id')
        .order('created_at', { ascending: true });
      if (error) throw error;
      setGroups(
        (data || []).map((g: any) => ({
          id: g.id,
          name: g.name,
          shareValue: Number(g.share_value ?? 0),
          defaultMonthlyInterestRate: Number(g.default_monthly_interest_rate ?? 0),
          currencySymbol: g.currency_symbol || '₱',
          ownerAuthUserId: g.owner_auth_user_id || undefined,
          ownerProfileId: g.owner_profile_id || undefined,
        }))
      );
    } catch {
      setGroups([]);
    } finally {
      setGroupsLoading(false);
    }
  };

  useEffect(() => {
    void loadAccounts();
    void loadGroups();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authEmail]);

  const toggleRole = async (a: any) => {
    try {
      setPromoting(true);
      const client = getSharedSupabaseClient();
      if (!client) throw new Error('Supabase client unavailable');
      const nextRole = a.role === 'treasurer' ? 'member' : 'treasurer';
      const { error } = await client.rpc('set_account_role', {
        p_profile_id: a.id,
        p_role: nextRole,
      });
      if (error) throw error;
      showToast(
        `${a.full_name || a.username || a.email || 'Account'} is now a ${
          nextRole === 'treasurer' ? 'Treasurer' : 'Member'
        }.`,
        'success'
      );
      await Promise.all([loadAccounts(), loadGroups()]);
    } catch (e: any) {
      showToast(e?.message || 'Could not update account role.', 'error');
    } finally {
      setPromoting(false);
    }
  };

  return (
    <div className="space-y-5 sm:space-y-6">
      <PageHeader
        title="Super Admin"
        description="Promote treasurers and oversee Huluga groups. No member, loan, or share actions here."
        badge={
          <span className="inline-flex items-center gap-1 text-[11px] font-medium px-2 py-1 rounded-full bg-emerald-100 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300">
            <Shield className="w-3 h-3" />
            {authEmail || 'Super admin'}
          </span>
        }
      />

      <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4 space-y-3">
        <div className="flex items-center gap-2">
          <Users className="w-4 h-4 text-emerald-600" />
          <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">Registered accounts</h3>
        </div>
        <p className="text-xs text-zinc-500 dark:text-zinc-400">
          Accounts that signed in appear here. Use the switch button to change an account between Member and Treasurer.
        </p>
        <div>
          {accounts.length === 0 ? (
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              No accounts found yet. Ask the treasurer to sign in with Google first.
            </p>
          ) : (
            <div className="space-y-2 max-h-80 overflow-auto pr-1">
              {accounts.map((a) => {
                const isTreasurer = a.role === 'treasurer';
                return (
                  <div
                    key={a.id}
                    className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 py-2 border-b border-zinc-100 dark:border-zinc-800 last:border-0"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-zinc-800 dark:text-zinc-200 truncate">
                        {a.full_name || a.username || 'Unnamed account'}
                      </div>
                      <div className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
                        {a.email || a.username || 'no email'}
                        {a.auth_user_id ? ' · signed in' : ' · not signed in'}
                        {a.group_id ? ` · group ${String(a.group_id).slice(0, 8)}` : ' · no group yet'}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0 self-start sm:self-auto">
                      <span
                        className={`text-[11px] px-2 py-0.5 rounded-full ${
                          isTreasurer
                            ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300'
                            : 'bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300'
                        }`}
                      >
                        {a.role}
                      </span>
                      <button
                        type="button"
                        disabled={promoting}
                        title={isTreasurer ? 'Switch to Member' : 'Switch to Treasurer'}
                        onClick={() => void toggleRole(a)}
                        className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-zinc-300 dark:border-zinc-700 text-xs font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-50"
                      >
                        <ArrowLeftRight className="w-3.5 h-3.5" />
                        {isTreasurer ? 'Make Member' : 'Make Treasurer'}
                      </button>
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
        <span>
          Groups are isolated. Each group has one treasurer owner. Treasurers create and manage their own groups (up to 3) from their account.
        </span>
      </div>

      <div className="space-y-3">
        <div className="flex items-center gap-2">
          <FolderOpen className="w-4 h-4 text-emerald-600" />
          <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">Groups overview</h2>
          <span className="text-[11px] text-zinc-500 dark:text-zinc-400">(read-only)</span>
        </div>
        {groupsLoading ? (
          <p className="text-xs text-zinc-500 dark:text-zinc-400">Loading groups...</p>
        ) : groups.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-zinc-300 dark:border-zinc-700 p-6 text-center text-sm text-zinc-500 dark:text-zinc-400">
            No groups yet. A promoted treasurer can create the first group from My Groups.
          </div>
        ) : (
          <div className="grid gap-3">
            {groups.map((g) => (
              <div
                key={g.id}
                className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                        {g.name || 'Untitled group'}
                      </h3>
                      {g.id === '00000000-0000-0000-0000-000000000001' && (
                        <span className="inline-flex items-center gap-1 text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Default group
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                      Per share {g.currencySymbol}
                      {Number(g.shareValue || 0).toLocaleString()} · Interest{' '}
                      {Number(g.defaultMonthlyInterestRate || 0)}% / month
                    </p>
                    <p className="text-[11px] text-zinc-400 mt-0.5">
                      {g.ownerAuthUserId
                        ? `Owner: ${g.ownerAuthUserId.slice(0, 8)}`
                        : 'No treasurer owner yet'}
                      {' · '}Group ID: {g.id.slice(0, 8)}
                    </p>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
