import React, { useEffect, useMemo, useState } from 'react';
import {
  Shield,
  CheckCircle2,
  AlertTriangle,
  Users,
  ArrowLeftRight,
  FolderOpen,
  Lock,
  Unlock,
} from 'lucide-react';
import { PageHeader } from '../components/common/PageHeader';
import { Button } from '../components/common/Button';
import { Modal } from '../components/common/Modal';
import { useToast } from '../context/ToastContext';
import { useAuth } from '../context/AuthContext';
import { getSharedSupabaseClient, isSupabaseConfigured } from '../services/supabaseAdapter';
import type { TreasurerGroupRestriction } from '../types';

interface AdminGroupRow {
  id: string;
  name: string;
  groupType: 'huluga' | 'coop';
  shareValue: number;
  defaultMonthlyInterestRate: number;
  currencySymbol?: string;
  ownerAuthUserId?: string;
  ownerProfileId?: string;
}

/**
 * Super admin dashboard: account / role / group access oversight only.
 * - Lists registered accounts and switches each account between member and treasurer.
 * - Allows locking a treasurer to specific group(s) so they cannot mistakenly access others.
 * - Shows a read-only overview of groups. No member, loan, share, or group-edit actions.
 */
export const GroupAdminPage: React.FC = () => {
  const { showToast } = useToast();
  const { authEmail, currentUser } = useAuth();
  const [groups, setGroups] = useState<AdminGroupRow[]>([]);
  const [groupsLoading, setGroupsLoading] = useState(true);
  const [promoting, setPromoting] = useState(false);
  const [accounts, setAccounts] = useState<any[]>([]);
  const [restrictionsByAuthId, setRestrictionsByAuthId] = useState<
    Record<string, TreasurerGroupRestriction>
  >({});

  // Restriction editor modal state
  const [editingAccount, setEditingAccount] = useState<any | null>(null);
  const [formRestricted, setFormRestricted] = useState(true);
  const [formAllowedGroupIds, setFormAllowedGroupIds] = useState<string[]>([]);
  const [formCanCreateGroups, setFormCanCreateGroups] = useState(false);
  const [formNotes, setFormNotes] = useState('');
  const [savingRestriction, setSavingRestriction] = useState(false);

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
        .select(
          'id,name,group_type,share_value,default_monthly_interest_rate,currency_symbol,owner_auth_user_id,owner_profile_id'
        )
        .order('created_at', { ascending: true });
      if (error) throw error;
      setGroups(
        (data || []).map((g: any) => ({
          id: g.id,
          name: g.name,
          groupType: g.group_type === 'coop' ? 'coop' : 'huluga',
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

  const loadRestrictions = async () => {
    if (!isSupabaseConfigured()) return;
    const client = getSharedSupabaseClient();
    if (!client) return;
    try {
      const { data, error } = await client
        .from('treasurer_group_restrictions')
        .select('auth_user_id,is_restricted,allowed_group_ids,can_create_groups,notes,updated_at');
      if (error) return;
      const map: Record<string, TreasurerGroupRestriction> = {};
      for (const row of data || []) {
        if (!row?.auth_user_id) continue;
        map[row.auth_user_id] = {
          authUserId: row.auth_user_id,
          isRestricted: Boolean(row.is_restricted),
          allowedGroupIds: Array.isArray(row.allowed_group_ids) ? row.allowed_group_ids : [],
          canCreateGroups: row.can_create_groups !== false,
          notes: row.notes || undefined,
          updatedAt: row.updated_at || undefined,
        };
      }
      setRestrictionsByAuthId(map);
    } catch {
      // Optional table on older environments
    }
  };

  useEffect(() => {
    void Promise.all([loadAccounts(), loadGroups(), loadRestrictions()]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authEmail]);

  const groupNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const g of groups) map.set(g.id, g.name || 'Untitled group');
    return map;
  }, [groups]);

  const ownerNameByAuthId = useMemo(() => {
    const map = new Map<string, string>();
    for (const a of accounts) {
      const label = a.full_name || a.username || a.email;
      if (!label) continue;
      if (a.auth_user_id) map.set(a.auth_user_id, label);
      if (a.id) map.set(a.id, label);
    }
    return map;
  }, [accounts]);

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
      await Promise.all([loadAccounts(), loadGroups(), loadRestrictions()]);
    } catch (e: any) {
      showToast(e?.message || 'Could not update account role.', 'error');
    } finally {
      setPromoting(false);
    }
  };

  const openRestrictionModal = (account: any) => {
    const authUid: string | undefined = account.auth_user_id || undefined;
    if (!authUid) {
      showToast('This account has not signed in yet. Ask them to sign in first.', 'error');
      return;
    }
    const existing = restrictionsByAuthId[authUid];
    const ownedIds = groups
      .filter((g) => g.ownerAuthUserId === authUid || g.ownerProfileId === account.id)
      .map((g) => g.id);
    const defaultIds =
      existing?.allowedGroupIds && existing.allowedGroupIds.length > 0
        ? existing.allowedGroupIds
        : ownedIds.length > 0
          ? ownedIds
          : account.group_id
            ? [account.group_id]
            : [];

    setEditingAccount(account);
    setFormRestricted(existing ? existing.isRestricted : true);
    setFormAllowedGroupIds(defaultIds);
    setFormCanCreateGroups(existing ? existing.canCreateGroups : false);
    setFormNotes(existing?.notes || '');
  };

  const toggleGroupSelection = (groupId: string) => {
    setFormAllowedGroupIds((prev) =>
      prev.includes(groupId) ? prev.filter((id) => id !== groupId) : [...prev, groupId]
    );
  };

  const saveRestriction = async () => {
    if (!editingAccount?.auth_user_id) return;
    if (formRestricted && formAllowedGroupIds.length === 0) {
      showToast('Select at least one group this treasurer is allowed to access.', 'error');
      return;
    }
    setSavingRestriction(true);
    try {
      const client = getSharedSupabaseClient();
      if (!client) throw new Error('Supabase client unavailable');
      const { error } = await client.rpc('admin_set_treasurer_group_restriction', {
        p_auth_user_id: editingAccount.auth_user_id,
        p_is_restricted: formRestricted,
        p_allowed_group_ids: formRestricted ? formAllowedGroupIds : [],
        p_can_create_groups: formRestricted ? formCanCreateGroups : true,
        p_notes: formNotes.trim() || null,
      });
      if (error) throw error;
      const name = editingAccount.full_name || editingAccount.username || 'Treasurer';
      showToast(
        formRestricted
          ? `${name} is now locked to ${formAllowedGroupIds.length} allowed group${
              formAllowedGroupIds.length === 1 ? '' : 's'
            }.`
          : `Group restrictions removed for ${name}.`,
        'success'
      );
      setEditingAccount(null);
      await loadRestrictions();
    } catch (e: any) {
      showToast(e?.message || 'Could not save group access restriction.', 'error');
    } finally {
      setSavingRestriction(false);
    }
  };

  return (
    <div className="space-y-5 sm:space-y-6">
      <PageHeader
        title="Super Admin"
        description="Promote treasurers, lock group access, and oversee Huluga groups."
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
          <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
            Registered accounts
          </h3>
        </div>
        <p className="text-xs text-zinc-500 dark:text-zinc-400">
          Switch accounts between Member and Treasurer, or lock a treasurer to specific group(s) so
          they cannot mistakenly open or switch to another group.
        </p>
        <div>
          {accounts.length === 0 ? (
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              No accounts found yet. Ask the treasurer to sign in with Google first.
            </p>
          ) : (
            <div className="space-y-2 max-h-96 overflow-auto pr-1">
              {accounts.map((a) => {
                const isTreasurer = a.role === 'treasurer';
                const restriction = a.auth_user_id
                  ? restrictionsByAuthId[a.auth_user_id]
                  : undefined;
                const isLocked = Boolean(restriction?.isRestricted);
                const allowedLabels = (restriction?.allowedGroupIds || [])
                  .map((gid) => groupNameById.get(gid) || gid.slice(0, 8))
                  .join(', ');

                return (
                  <div
                    key={a.id}
                    data-testid={`admin-account-row-${a.id}`}
                    className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 py-2.5 border-b border-zinc-100 dark:border-zinc-800 last:border-0"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-xs font-medium text-zinc-800 dark:text-zinc-200 truncate">
                          {a.full_name || a.username || 'Unnamed account'}
                        </span>
                        {isTreasurer && isLocked && (
                          <span
                            data-testid={`admin-lock-badge-${a.id}`}
                            className="inline-flex items-center gap-1 text-[10px] font-medium px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300"
                          >
                            <Lock className="w-2.5 h-2.5" />
                            Locked: {allowedLabels || '0 groups'}
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
                        {a.email || a.username || 'no email'}
                        {a.auth_user_id ? ' · signed in' : ' · not signed in'}
                        {a.group_id
                          ? ` · ${groupNameById.get(a.group_id) || `group ${String(a.group_id).slice(0, 8)}`}`
                          : ' · account-level'}
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 shrink-0 self-start sm:self-auto">
                      <span
                        className={`text-[11px] px-2 py-0.5 rounded-full ${
                          isTreasurer
                            ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300'
                            : 'bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300'
                        }`}
                      >
                        {a.role}
                      </span>
                      {isTreasurer && (
                        <button
                          type="button"
                          disabled={!a.auth_user_id || promoting}
                          data-testid={`admin-restrict-btn-${a.id}`}
                          title={
                            !a.auth_user_id
                              ? 'Account must sign in first'
                              : isLocked
                                ? 'Edit group access restriction'
                                : 'Restrict treasurer to specific groups'
                          }
                          onClick={() => openRestrictionModal(a)}
                          className={`inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border text-xs font-medium transition-colors disabled:opacity-50 cursor-pointer ${
                            isLocked
                              ? 'border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200 dark:hover:bg-amber-950/70'
                              : 'border-zinc-300 dark:border-zinc-700 text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                          }`}
                        >
                          {isLocked ? (
                            <Lock className="w-3.5 h-3.5" />
                          ) : (
                            <Unlock className="w-3.5 h-3.5" />
                          )}
                          {isLocked ? 'Edit Access' : 'Restrict Groups'}
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={promoting}
                        title={isTreasurer ? 'Switch to Member' : 'Switch to Treasurer'}
                        onClick={() => void toggleRole(a)}
                        className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-zinc-300 dark:border-zinc-700 text-xs font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-50 cursor-pointer"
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
          Groups are isolated at the database level. Locking a treasurer restricts both the app UI
          and live database access strictly to their allowed group(s).
        </span>
      </div>

      <div className="space-y-3">
        <div className="flex items-center gap-2">
          <FolderOpen className="w-4 h-4 text-emerald-600" />
          <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
            Groups overview
          </h2>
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
            {groups.map((g) => {
              const ownerLabel =
                (g.ownerAuthUserId && ownerNameByAuthId.get(g.ownerAuthUserId)) ||
                (g.ownerProfileId && ownerNameByAuthId.get(g.ownerProfileId)) ||
                (g.ownerAuthUserId ? g.ownerAuthUserId.slice(0, 8) : null);

              return (
                <div
                  key={g.id}
                  className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                          {g.name || 'Untitled group'}
                        </h3>
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase tracking-wide ${
                            g.groupType === 'coop'
                              ? 'bg-sky-100 text-sky-800 dark:bg-sky-950/60 dark:text-sky-300'
                              : 'bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300'
                          }`}
                        >
                          {g.groupType === 'coop' ? 'Coop' : 'Huluga'}
                        </span>
                        {g.id === '00000000-0000-0000-0000-000000000001' && (
                          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Default group
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5 tabular-nums">
                        Per share {g.currencySymbol}
                        {Number(g.shareValue || 0).toLocaleString()} · Interest{' '}
                        {Number(g.defaultMonthlyInterestRate || 0)}% / month
                      </p>
                      <p className="text-[11px] text-zinc-400 mt-0.5">
                        {ownerLabel ? `Owner: ${ownerLabel}` : 'No treasurer owner yet'}
                        {' · '}Group ID: {g.id.slice(0, 8)}
                      </p>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Group Access Restriction Modal */}
      <Modal
        isOpen={Boolean(editingAccount)}
        onClose={() => !savingRestriction && setEditingAccount(null)}
        title="Treasurer Group Access"
        description={
          editingAccount
            ? `Control which Huluga group(s) ${editingAccount.full_name || editingAccount.username || 'this treasurer'} can open or manage.`
            : undefined
        }
        size="md"
        footer={
          <div className="flex items-center justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={savingRestriction}
              onClick={() => setEditingAccount(null)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="primary"
              size="sm"
              isLoading={savingRestriction}
              data-testid="admin-save-restriction-btn"
              onClick={() => void saveRestriction()}
            >
              Save Access Rules
            </Button>
          </div>
        }
      >
        <div className="space-y-4">
          <label className="flex items-start gap-3 p-3 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900 cursor-pointer">
            <input
              type="checkbox"
              data-testid="admin-restrict-toggle"
              checked={formRestricted}
              onChange={(e) => {
                const next = e.target.checked;
                setFormRestricted(next);
                if (next && formAllowedGroupIds.length === 0 && editingAccount) {
                  const ownedIds = groups
                    .filter(
                      (g) =>
                        g.ownerAuthUserId === editingAccount.auth_user_id ||
                        g.ownerProfileId === editingAccount.id
                    )
                    .map((g) => g.id);
                  if (ownedIds.length > 0) setFormAllowedGroupIds(ownedIds);
                }
              }}
              className="mt-0.5 h-4 w-4 rounded border-zinc-300 text-emerald-700 focus:ring-emerald-600"
            />
            <div className="text-xs space-y-0.5">
              <div className="font-semibold text-zinc-900 dark:text-zinc-100">
                Lock this treasurer to selected group(s) only
              </div>
              <p className="text-zinc-500 dark:text-zinc-400">
                When enabled, all other groups are hidden and blocked at the database level so this
                treasurer cannot accidentally switch into or edit another group.
              </p>
            </div>
          </label>

          {formRestricted && (
            <>
              <div className="space-y-2">
                <div className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
                  Allowed group(s)
                </div>
                {groups.length === 0 ? (
                  <p className="text-xs text-zinc-500">No groups exist yet.</p>
                ) : (
                  <div className="space-y-1.5 max-h-52 overflow-auto pr-1">
                    {groups.map((g) => {
                      const checked = formAllowedGroupIds.includes(g.id);
                      const isOwner =
                        editingAccount &&
                        (g.ownerAuthUserId === editingAccount.auth_user_id ||
                          g.ownerProfileId === editingAccount.id);
                      return (
                        <label
                          key={g.id}
                          className={`flex items-center justify-between gap-3 p-2.5 rounded-lg border text-xs cursor-pointer transition-colors ${
                            checked
                              ? 'border-emerald-400 bg-emerald-50/60 dark:border-emerald-800 dark:bg-emerald-950/30'
                              : 'border-zinc-200 dark:border-zinc-800 hover:bg-zinc-50 dark:hover:bg-zinc-850'
                          }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <input
                              type="checkbox"
                              data-testid={`admin-allow-group-${g.id}`}
                              checked={checked}
                              onChange={() => toggleGroupSelection(g.id)}
                              className="h-4 w-4 rounded border-zinc-300 text-emerald-700 focus:ring-emerald-600 shrink-0"
                            />
                            <div className="min-w-0">
                              <div className="font-medium text-zinc-900 dark:text-zinc-100 truncate">
                                {g.name || 'Untitled group'}
                              </div>
                              <div className="text-[11px] text-zinc-500 dark:text-zinc-400 tabular-nums">
                                {g.currencySymbol}
                                {Number(g.shareValue || 0).toLocaleString()}/share ·{' '}
                                {Number(g.defaultMonthlyInterestRate || 0)}%/mo
                              </div>
                            </div>
                          </div>
                          {isOwner && (
                            <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 shrink-0">
                              Owner
                            </span>
                          )}
                        </label>
                      );
                    })}
                  </div>
                )}
              </div>

              <label className="flex items-start gap-3 p-3 rounded-xl border border-zinc-200 dark:border-zinc-800 cursor-pointer">
                <input
                  type="checkbox"
                  data-testid="admin-block-create-toggle"
                  checked={!formCanCreateGroups}
                  onChange={(e) => setFormCanCreateGroups(!e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-zinc-300 text-emerald-700 focus:ring-emerald-600"
                />
                <div className="text-xs space-y-0.5">
                  <div className="font-medium text-zinc-900 dark:text-zinc-100">
                    Block creating new groups
                  </div>
                  <p className="text-zinc-500 dark:text-zinc-400">
                    Recommended — prevents accidentally creating another group while locked.
                  </p>
                </div>
              </label>

              <div>
                <label className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1">
                  Admin note (optional)
                </label>
                <input
                  type="text"
                  value={formNotes}
                  onChange={(e) => setFormNotes(e.target.value)}
                  placeholder="e.g. Locked to DPES Beauties only"
                  className="w-full h-9 px-3 text-xs rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>
            </>
          )}
        </div>
      </Modal>
    </div>
  );
};
