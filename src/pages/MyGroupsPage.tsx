import React, { useEffect, useState } from 'react';
import { Plus, Users, CheckCircle2, AlertTriangle, Link2, ShieldCheck, Lock } from 'lucide-react';
import { PageHeader } from '../components/common/PageHeader';
import { Button } from '../components/common/Button';
import { Modal } from '../components/common/Modal';
import { useData } from '../context/DataContext';
import { useToast } from '../context/ToastContext';
import { useAuth } from '../context/AuthContext';
import { getSharedSupabaseClient, isSupabaseConfigured } from '../services/supabaseAdapter';
import type { GroupType, HulugaGroup } from '../types';

const DEFAULT_GROUP_ID = '00000000-0000-0000-0000-000000000001';
const newId = () => (globalThis.crypto?.randomUUID?.() || `g_${Date.now()}_${Math.random().toString(16).slice(2)}`);

function userKeyFor(user: any) {
  return user?.authUserId || user?.id || null;
}
function getStoredActiveGroupId(user: any) {
  const k = userKeyFor(user);
  if (!k) return null;
  try { return window.localStorage.getItem(`huluga_active_group_${k}`); } catch { return null; }
}
function setStoredActiveGroup(user: any, groupId: string) {
  const k = userKeyFor(user);
  if (!k) return;
  try {
    window.localStorage.setItem(`huluga_active_group_${k}`, groupId);
    // Keep the profile selection aligned: only pin the current profile when it
    // belongs to the target group, otherwise clear it so the next sign-in loads
    // the profile of the newly selected group.
    if (user?.id && user?.groupId === groupId) {
      window.localStorage.setItem(`huluga_active_profile_${k}`, user.id);
    } else {
      window.localStorage.removeItem(`huluga_active_profile_${k}`);
    }
  } catch {}
}

export const MyGroupsPage: React.FC = () => {
  const { settings, groupRestriction, updateSettings, refreshData, enrollMember } = useData();
  const { showToast } = useToast();
  const { currentUser } = useAuth();
  const [groups, setGroups] = useState<HulugaGroup[]>([]);
  const [saving, setSaving] = useState(false);

  const ownerAuthUserId = currentUser?.authUserId || currentUser?.id || undefined;
  const ownerProfileId = currentUser?.id || undefined;

  const allGroups: HulugaGroup[] = ((settings?.groups || []) as HulugaGroup[]);
  const isMine = (g: any) => {
    if (!g) return false;
    if (ownerAuthUserId && g.ownerAuthUserId === ownerAuthUserId) return true;
    if (ownerProfileId && g.ownerProfileId === ownerProfileId) return true;
    // Allow managing a legacy group only if the treasurer's own profile belongs to it
    if (currentUser?.role === 'treasurer' && currentUser?.groupId && g.id === currentUser.groupId) return true;
    // In local/demo mode (not Supabase), allow managing the default group
    if (!isSupabaseConfigured() && !g.ownerAuthUserId && !g.ownerProfileId && g.id === DEFAULT_GROUP_ID) return true;
    return false;
  };
  const isRestricted = Boolean(groupRestriction?.isRestricted);
  const allowedSet = isRestricted ? new Set(groupRestriction?.allowedGroupIds || []) : null;
  const canCreateByAdmin = !isRestricted || groupRestriction?.canCreateGroups !== false;
  const myGroups = allGroups.filter((g) => isMine(g) && (!allowedSet || allowedSet.has(g.id)));
  const canCreate = canCreateByAdmin && myGroups.length < 3;
  const storedActive = getStoredActiveGroupId(currentUser);
  const activeGroupId =
    (storedActive && myGroups.some((g) => g.id === storedActive) ? storedActive : null) ||
    (settings?.activeGroupId && myGroups.some((g) => g.id === settings.activeGroupId) ? settings.activeGroupId : null) ||
    myGroups[0]?.id ||
    '';
  const activeGroup = myGroups.find((g) => g.id === activeGroupId) || null;

  useEffect(() => {
    setGroups(myGroups);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings, ownerAuthUserId, ownerProfileId]);

  const persistGroupsToDb = async (nextAll: HulugaGroup[]) => {
    if (!isSupabaseConfigured()) return;
    const client = getSharedSupabaseClient();
    if (!client) return;
    for (const g of nextAll.filter((x: any) => isMine(x))) {
      const payload: any = {
        id: g.id,
        name: g.name,
        group_type: g.groupType === 'coop' ? 'coop' : 'huluga',
        share_value: g.shareValue,
        default_monthly_interest_rate: g.defaultMonthlyInterestRate,
        currency_symbol: g.currencySymbol || '₱',
        is_active: g.isActive ?? true,
        owner_auth_user_id: (g as any).ownerAuthUserId || ownerAuthUserId || null,
        owner_profile_id: (g as any).ownerProfileId || ownerProfileId || null,
      };
      const { error } = await client.from('groups').upsert(payload, { onConflict: 'id' });
      if (error) throw new Error(error.message || 'Could not save the group record.');
    }
  };

  const saveAll = async (nextAll: HulugaGroup[], nextActiveId: string, message: string, opts?: { switchActive?: boolean }) => {
    setSaving(true);
    try {
      const switchActive = opts?.switchActive !== false;
      const activeId = switchActive ? nextActiveId : (getStoredActiveGroupId(currentUser) || settings?.activeGroupId || nextActiveId);
      const nextActive = nextAll.find((g) => g.id === activeId) || nextAll.find((g) => g.id === nextActiveId) || nextAll[0];
      // ensure owned groups have owner stamped
      const stamped = nextAll.map((g: any) => isMine(g) ? { ...g, ownerAuthUserId: g.ownerAuthUserId || ownerAuthUserId, ownerProfileId: g.ownerProfileId || ownerProfileId } : g);
      // Persist the authoritative `groups` table first (it drives RPC group
      // policies and RLS). If that fails nothing else is saved.
      await persistGroupsToDb(stamped as any);
      // Only the groups list (per-group settings) and active id are written.
      // The shared top-level app_settings columns (org name, share value, rate)
      // are global defaults and must not be overwritten with this group's values,
      // otherwise another group would inherit them.
      await updateSettings({
        groups: stamped,
        activeGroupId: nextActive?.id || activeId,
      } as any);
      if (switchActive && nextActive?.id) setStoredActiveGroup(currentUser, nextActive.id);
      await refreshData();
      showToast(message, 'success');
    } catch (e: any) {
      showToast(e?.message || 'Could not save group.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const createGroup = async (groupType: GroupType = 'huluga') => {
    if (!canCreateByAdmin) { showToast('Group creation is locked by the Super Admin.', 'error'); return; }
    if (!ownerAuthUserId && !ownerProfileId) { showToast('Sign in again to continue.', 'error'); return; }
    if (myGroups.length >= 3) { showToast('You can create up to 3 groups only.', 'error'); return; }
    const isCoopNew = groupType === 'coop';
    const g: HulugaGroup = {
      id: newId(),
      name: isCoopNew ? `Credit Cooperative ${myGroups.length + 1}` : `Huluga Group ${myGroups.length + 1}`,
      groupType,
      shareValue: isCoopNew ? 1000 : 2000,
      defaultMonthlyInterestRate: isCoopNew ? 2 : 10,
      currencySymbol: settings?.currencySymbol || '₱',
      isActive: true,
      ownerAuthUserId,
      ownerProfileId,
      // Each new group starts with its own copy of the current policies (then edits are isolated per group).
      memberLoanLimit: settings?.memberLoanLimit,
      loanShareMultiplier: settings?.loanShareMultiplier,
      treasuryReservePercent: settings?.treasuryReservePercent,
      maxPoolConcentrationPercent: settings?.maxPoolConcentrationPercent,
      treasurerFeePercent: settings?.treasurerFeePercent,
      customDividendFees: settings?.customDividendFees ? JSON.parse(JSON.stringify(settings.customDividendFees)) : undefined,
      coMakerLoanThreshold: settings?.coMakerLoanThreshold,
      createdAt: new Date().toISOString(),
    };
    const nextAll = [...allGroups.filter((x:any)=>x.id !== g.id), g];
    await saveAll(nextAll, g.id, `${g.name} (${isCoopNew ? 'Coop' : 'Huluga'}) created.`, { switchActive: true });
  };

  const updateMine = (id: string, patch: Partial<HulugaGroup>) => {
    setGroups((prev) => prev.map((g) => (g.id === id ? { ...g, ...patch } : g)));
  };

  const saveGroup = async (id: string) => {
    const edited = groups.find(x => x.id === id);
    if (!edited) return;
    if (!edited.name.trim()) { showToast('Group name is required.', 'error'); return; }
    if (!Number(edited.shareValue) || Number(edited.shareValue) <= 0) { showToast('Per-share amount must be greater than 0.', 'error'); return; }
    if (Number(edited.defaultMonthlyInterestRate) < 0) { showToast('Interest rate cannot be negative.', 'error'); return; }
    const nextAll = allGroups.map((x: any) => (x.id === id ? { ...x, ...edited, ownerAuthUserId: x.ownerAuthUserId || ownerAuthUserId, ownerProfileId: x.ownerProfileId || ownerProfileId } : x));
    const shouldSwitch = id === activeGroupId; // keep active group if editing active one; don't force-switch otherwise
    await saveAll(nextAll, shouldSwitch ? id : (activeGroupId || id), `${edited.name} saved.`, { switchActive: shouldSwitch });
  };

  const switchGroup = async (id: string) => {
    if (allowedSet && !allowedSet.has(id)) {
      showToast('Access to this group is restricted by the Super Admin.', 'error');
      return;
    }
    const target = allGroups.find((g) => g.id === id);
    if (!target) { showToast('Group not found.', 'error'); return; }
    await saveAll(allGroups, id, `Switched to ${target.name}.`, { switchActive: true });
  };

  const [inviteName, setInviteName] = useState('');
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteGroupId, setInviteGroupId] = useState('');
  const [inviteLink, setInviteLink] = useState('');
  const [inviting, setInviting] = useState(false);
  const [pendingInvites, setPendingInvites] = useState<any[]>([]);

  const myGroupIdsKey = myGroups.map((g) => g.id).sort().join(',');
  const loadPendingInvites = async () => {
    if (!isSupabaseConfigured()) { setPendingInvites([]); return; }
    const ids = myGroups.map((g) => g.id);
    if (ids.length === 0) { setPendingInvites([]); return; }
    const client = getSharedSupabaseClient();
    if (!client) return;
    try {
      const nowIso = new Date().toISOString();
      // Mark stale invites as expired so they no longer show up as pending.
      try {
        await client
          .from('group_invites')
          .update({ status: 'expired' })
          .in('group_id', ids)
          .eq('status', 'pending')
          .lt('expires_at', nowIso);
      } catch { /* best effort */ }
      const { data, error } = await client
        .from('group_invites')
        .select('id,group_id,full_name,invited_email,role,status,expires_at,created_at')
        .in('group_id', ids)
        .eq('status', 'pending')
        .or(`expires_at.is.null,expires_at.gt.${nowIso}`)
        .order('created_at', { ascending: false });
      if (!error && Array.isArray(data)) setPendingInvites(data);
    } catch { /* invites list is optional */ }
  };

  useEffect(() => {
    void loadPendingInvites();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [myGroupIdsKey, settings]);

  const revokeInvite = async (id: string) => {
    if (!isSupabaseConfigured()) return;
    const client = getSharedSupabaseClient();
    if (!client) return;
    try {
      const { error } = await client.from('group_invites').update({ status: 'revoked', revoked_at: new Date().toISOString() }).eq('id', id);
      if (error) throw error;
      setPendingInvites((prev) => prev.filter((inv) => inv.id !== id));
      showToast('Invite link revoked.', 'success');
    } catch (e:any) { showToast(e?.message || 'Could not revoke invite.', 'error'); }
  };

  // Enroll member directly into active group
  const [enrollName, setEnrollName] = useState('');
  const [enrollPhone, setEnrollPhone] = useState('');
  const [enrollShares, setEnrollShares] = useState('1');
  const [enrollMode, setEnrollMode] = useState<'paid'|'committed'>('paid');
  const [enrolling, setEnrolling] = useState(false);
  const [confirmEnrollOpen, setConfirmEnrollOpen] = useState(false);
  const [lastEnrolled, setLastEnrolled] = useState<{
    fullName: string;
    username: string;
    password?: string;
    groupName: string;
    shares: number;
    mode: 'paid' | 'committed';
  } | null>(null);

  const createInvite = async () => {
    const gid = inviteGroupId || activeGroupId || myGroups[0]?.id;
    if (!gid) { showToast('Create/select a group first.', 'error'); return; }
    if (!inviteName.trim()) { showToast('Enter member name.', 'error'); return; }
    if (!isSupabaseConfigured()) { showToast('Supabase is not configured.', 'error'); return; }
    setInviting(true);
    try {
      const client = getSharedSupabaseClient();
      if (!client) throw new Error('Supabase client unavailable');
      const raw = (globalThis.crypto?.randomUUID?.() || Math.random().toString(36).slice(2)) + Math.random().toString(36).slice(2);
      const enc = new TextEncoder().encode(raw);
      const hashBuf = await crypto.subtle.digest('SHA-256', enc);
      const hash = Array.from(new Uint8Array(hashBuf)).map(b => b.toString(16).padStart(2, '0')).join('');
      const { error } = await client.from('group_invites').insert({
        group_id: gid,
        full_name: inviteName.trim(),
        invited_email: inviteEmail.trim().toLowerCase() || null,
        role: 'member',
        token_hash: hash,
        invited_by_profile_id: currentUser?.id || null,
        invited_by_auth_user_id: ownerAuthUserId || null,
        status: 'pending',
      });
      if (error) throw error;
      const link = `${window.location.origin}${window.location.pathname}#/invite/${raw}`;
      setInviteLink(link);
      try { await navigator.clipboard.writeText(link); showToast('Invite link created and copied.', 'success'); } catch { showToast('Invite link created.', 'success'); }
      setInviteName(''); setInviteEmail('');
      void loadPendingInvites();
    } catch (e: any) { showToast(e?.message || 'Could not create invite.', 'error'); }
    finally { setInviting(false); }
  };

  const requestEnrollConfirm = () => {
    const parts = enrollName.trim().split(/\s+/).filter(Boolean);
    if (parts.length < 2) { showToast('Enter first and last name.', 'error'); return; }
    const shares = Math.max(0, parseFloat(enrollShares) || 0);
    if (shares <= 0) { showToast('Enter shares (at least 1).', 'error'); return; }
    if (!activeGroupId || !activeGroup) { showToast('Create and select a group above first.', 'error'); return; }
    setConfirmEnrollOpen(true);
  };

  const doEnroll = async () => {
    const parts = enrollName.trim().split(/\s+/).filter(Boolean);
    if (parts.length < 2) { showToast('Enter first and last name.', 'error'); return; }
    const shares = Math.max(0, parseFloat(enrollShares) || 0);
    if (shares <= 0) { showToast('Enter shares (at least 1).', 'error'); return; }
    if (!activeGroupId || !activeGroup) { showToast('Create and select a group above first.', 'error'); return; }
    setEnrolling(true);
    try {
      // ensure active group is the selected one
      setStoredActiveGroup(currentUser, activeGroupId);
      const firstName = parts[0];
      const lastName = parts.slice(1).join(' ');
      const created = await enrollMember({
        firstName, lastName, phoneNumber: enrollPhone.trim() || undefined,
        sharesCount: shares, enrollmentMode: enrollMode, advanceInterestPaidNow: true,
      } as any);
      setLastEnrolled({
        fullName: created.fullName,
        username: created.username,
        password: created.generatedPassword,
        groupName: activeGroup.name,
        shares,
        mode: enrollMode,
      });
      setConfirmEnrollOpen(false);
      showToast(`Enrollment successful! ${created.fullName} added to ${activeGroup.name}.`, 'success');
      setEnrollName(''); setEnrollPhone(''); setEnrollShares('1'); setEnrollMode('paid');
    } catch (e:any) {
      showToast(e?.message || 'Could not add member.', 'error');
    } finally { setEnrolling(false); }
  };

  const currency = settings?.currencySymbol || '₱';

  return (
    <div className="space-y-5 sm:space-y-6">
      <PageHeader title="My Groups" description={isRestricted ? 'Manage your assigned group, members, and invite links.' : 'Create and manage up to 3 Huluga or Cooperative groups. Each group is separate with its own members and records.'} badge={<span className="inline-flex items-center gap-1 text-[11px] font-medium px-2 py-1 rounded-full bg-emerald-100 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300"><Users className="w-3 h-3" />Treasurer</span>} actions={canCreateByAdmin ? <div className="flex flex-wrap items-center gap-2"><Button variant="primary" size="sm" onClick={() => createGroup('huluga')} disabled={saving || !canCreate} icon={<Plus className="w-3.5 h-3.5" />}>{myGroups.length >= 3 ? '3 groups max' : 'Create group'}</Button><Button variant="outline" size="sm" onClick={() => createGroup('coop')} disabled={saving || !canCreate} icon={<Plus className="w-3.5 h-3.5" />} data-testid="create-coop-group-btn">New Coop</Button></div> : <span data-testid="my-groups-locked-badge" className="inline-flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-lg border border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200"><Lock className="w-3.5 h-3.5" />Locked by Admin</span>} />
      {isRestricted && (
        <div
          data-testid="my-groups-restriction-banner"
          className="rounded-xl border border-amber-300/90 bg-amber-50/90 dark:bg-amber-950/40 dark:border-amber-800/80 p-3 text-xs text-amber-900 dark:text-amber-200 flex gap-2"
        >
          <Lock className="w-4 h-4 shrink-0 mt-0.5" />
          <span>
            <strong>Group access restricted by Super Admin:</strong> You are locked to{' '}
            <strong>{myGroups.map((g) => g.name).join(', ') || 'your assigned group'}</strong> so you cannot mistakenly access other groups.
            {groupRestriction?.notes ? ` Note: ${groupRestriction.notes}` : ''}
          </span>
        </div>
      )}
      <div className="rounded-xl border border-amber-200 bg-amber-50 dark:bg-amber-950/30 dark:border-amber-900 p-3 text-xs text-amber-900 dark:text-amber-200 flex gap-2"><AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" /><span>Each group has only one treasurer (you). Members can be invited to a specific group. Confirm the active group before adding members or money.</span></div>
      {myGroups.length === 0 && <div className="rounded-2xl border border-dashed border-zinc-300 dark:border-zinc-700 p-6 text-center text-sm text-zinc-500 dark:text-zinc-400">No groups yet. Create your first Huluga group.</div>}
      <div className="grid gap-3">
        {myGroups.map((g) => {
          const isActive = g.id === activeGroupId;
          const edited = groups.find(x => x.id === g.id) || g;
          return (
            <div key={g.id} className={`rounded-2xl border p-4 ${isActive ? 'border-emerald-400 bg-emerald-50/40 dark:bg-emerald-950/20 dark:border-emerald-800' : 'border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900'}`}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">{edited.name || 'Untitled group'}</h3>
                    <span
                      data-testid={`group-type-badge-${g.id}`}
                      className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase tracking-wide ${
                        edited.groupType === 'coop'
                          ? 'bg-sky-100 text-sky-800 dark:bg-sky-950/60 dark:text-sky-300'
                          : 'bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300'
                      }`}
                    >
                      {edited.groupType === 'coop' ? 'Cooperative (Coop)' : 'Huluga'}
                    </span>
                    {isActive && <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700 dark:text-emerald-400"><CheckCircle2 className="w-3.5 h-3.5" />Active</span>}
                  </div>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">Per share {currency}{Number(edited.shareValue || 0).toLocaleString()} · Interest {Number(edited.defaultMonthlyInterestRate || 0)}% / month</p>
                  <p className="text-[11px] text-zinc-400 mt-0.5">Group ID: {g.id.slice(0, 8)}</p>
                </div>
                <div className="flex gap-2">{!isActive && <Button variant="outline" size="sm" onClick={() => switchGroup(g.id)} disabled={saving}>Use this group</Button>}</div>
              </div>
              <div className="mt-4 space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <label className="text-xs text-zinc-700 dark:text-zinc-300">Group name<input className="mt-1 w-full h-11 px-3 text-sm rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-800" value={edited.name} onChange={(e) => updateMine(g.id, { name: e.target.value })} /></label>
                  <label className="text-xs text-zinc-700 dark:text-zinc-300">Group type
                    <select
                      data-testid={`group-type-select-${g.id}`}
                      className="mt-1 w-full h-11 px-3 text-sm rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-800"
                      value={edited.groupType === 'coop' ? 'coop' : 'huluga'}
                      onChange={(e) => updateMine(g.id, { groupType: e.target.value as GroupType })}
                    >
                      <option value="huluga">Huluga (Annual cycle + Committed shares)</option>
                      <option value="coop">Cooperative / Coop (Capital Share + CBU + Savings)</option>
                    </select>
                  </label>
                  <label className="text-xs text-zinc-700 dark:text-zinc-300">Per-share amount ({currency})<input type="number" min="1" step="100" className="mt-1 w-full h-11 px-3 text-sm rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-800" value={edited.shareValue} onChange={(e) => updateMine(g.id, { shareValue: parseFloat(e.target.value) || 0 })} /></label>
                  <label className="text-xs text-zinc-700 dark:text-zinc-300">Monthly interest rate (%)<input type="number" min="0" step="0.1" className="mt-1 w-full h-11 px-3 text-sm rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-800" value={edited.defaultMonthlyInterestRate} onChange={(e) => updateMine(g.id, { defaultMonthlyInterestRate: parseFloat(e.target.value) || 0 })} /></label>
                </div>
                <div className="flex justify-end"><Button variant="primary" size="md" className="min-h-[44px] w-full sm:w-auto" onClick={() => saveGroup(g.id)} disabled={saving} data-testid={`save-group-btn-${g.id}`}>{saving ? 'Saving...' : 'Save group'}</Button></div>
              </div>
            </div>
          );
        })}
      </div>
      <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">Enroll member to active group</h3>
          {activeGroup ? (
            <span className="inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300">
              Active: {activeGroup.name}
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300">
              Create a group first
            </span>
          )}
        </div>
        <p className="text-xs text-zinc-500 dark:text-zinc-400">
          {activeGroup
            ? `Enroll a member directly into ${activeGroup.name} (${currency}${Number(activeGroup.shareValue || 0).toLocaleString()}/share). They can also sign in later with their generated credentials or an invite link.`
            : 'Click "Create group" above before enrolling members.'}
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className="text-xs text-zinc-700 dark:text-zinc-300">Full name<input className="mt-1 w-full h-11 px-3 text-sm rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-800" value={enrollName} onChange={(e)=>setEnrollName(e.target.value)} placeholder="First Last" disabled={!activeGroup || enrolling} /></label>
          <label className="text-xs text-zinc-700 dark:text-zinc-300">Phone (optional)<input className="mt-1 w-full h-11 px-3 text-sm rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-800" value={enrollPhone} onChange={(e)=>setEnrollPhone(e.target.value)} placeholder="09..." disabled={!activeGroup || enrolling} /></label>
          <label className="text-xs text-zinc-700 dark:text-zinc-300">Shares<input type="number" min="0.5" step="0.5" className="mt-1 w-full h-11 px-3 text-sm rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-800" value={enrollShares} onChange={(e)=>setEnrollShares(e.target.value)} disabled={!activeGroup || enrolling} /></label>
          <label className="text-xs text-zinc-700 dark:text-zinc-300">Type<select className="mt-1 w-full h-11 px-3 text-sm rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-800" value={activeGroup?.groupType === 'coop' ? 'paid' : enrollMode} onChange={(e)=>setEnrollMode(e.target.value as any)} disabled={!activeGroup || enrolling}><option value="paid">{activeGroup?.groupType === 'coop' ? 'Initial share capital (Coop)' : 'Paid capital'}</option>{activeGroup?.groupType !== 'coop' && <option value="committed">Committed (pays interest)</option>}</select></label>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="primary" size="md" className="min-h-[44px]" onClick={requestEnrollConfirm} disabled={enrolling || !activeGroup} data-testid="my-groups-enroll-btn">{enrolling ? 'Enrolling...' : 'Enroll member'}</Button>
        </div>
        {lastEnrolled && (
          <div
            data-testid="my-groups-enroll-success"
            className="rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/30 p-3.5 flex items-start gap-2.5 text-xs text-emerald-900 dark:text-emerald-200"
          >
            <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <div className="font-semibold text-sm text-emerald-950 dark:text-emerald-100">
                Enrollment Successful!
              </div>
              <div>
                <strong>{lastEnrolled.fullName}</strong> has been enrolled in <strong>{lastEnrolled.groupName}</strong> ({lastEnrolled.shares} {lastEnrolled.shares === 1 ? 'share' : 'shares'}, {lastEnrolled.mode === 'paid' ? 'paid capital' : 'committed shares'}).
              </div>
              <div>
                Username: <code className="font-mono font-semibold">{lastEnrolled.username}</code>
                {lastEnrolled.password && <> · Temporary password: <code className="font-mono font-semibold">{lastEnrolled.password}</code></>}
              </div>
            </div>
          </div>
        )}
      </div>

      <Modal
        isOpen={confirmEnrollOpen}
        onClose={() => { if (!enrolling) setConfirmEnrollOpen(false); }}
        title="Confirm Member Enrollment"
        description="Please verify the details before enrolling this member."
        size="sm"
      >
        <div className="space-y-4" data-testid="my-groups-enroll-confirm-modal">
          <div className="flex items-start gap-2.5 p-3 rounded-xl border border-amber-200 bg-amber-50/80 text-amber-900 dark:bg-amber-950/40 dark:border-amber-800/80 dark:text-amber-200 text-xs">
            <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
            <span>
              Are you sure you want to enroll <strong>{enrollName.trim()}</strong> into{' '}
              <strong>{activeGroup?.name || 'this group'}</strong>?
            </span>
          </div>
          <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-800/40 p-3.5 space-y-2 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="text-zinc-500 dark:text-zinc-400">Active Group</span>
              <span className="font-semibold text-zinc-900 dark:text-zinc-100">{activeGroup?.name}</span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-zinc-500 dark:text-zinc-400">Member Name</span>
              <span className="font-semibold text-zinc-900 dark:text-zinc-100">{enrollName.trim()}</span>
            </div>
            {enrollPhone.trim() && (
              <div className="flex items-center justify-between gap-2">
                <span className="text-zinc-500 dark:text-zinc-400">Phone</span>
                <span className="font-mono text-zinc-900 dark:text-zinc-100">{enrollPhone.trim()}</span>
              </div>
            )}
            <div className="flex items-center justify-between gap-2">
              <span className="text-zinc-500 dark:text-zinc-400">Shares</span>
              <span className="font-mono font-semibold text-zinc-900 dark:text-zinc-100">
                {parseFloat(enrollShares) || 0} ({currency}{((parseFloat(enrollShares) || 0) * Number(activeGroup?.shareValue || 0)).toLocaleString()})
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-zinc-500 dark:text-zinc-400">Type</span>
              <span className="font-medium text-zinc-900 dark:text-zinc-100">
                {enrollMode === 'paid' ? 'Paid capital' : 'Committed (advance interest paid)'}
              </span>
            </div>
          </div>
          <div className="flex items-center justify-end gap-2 pt-2 border-t border-zinc-100 dark:border-zinc-800">
            <Button variant="outline" size="sm" disabled={enrolling} onClick={() => setConfirmEnrollOpen(false)}>
              Go Back
            </Button>
            <Button variant="primary" size="sm" isLoading={enrolling} onClick={doEnroll} data-testid="my-groups-confirm-enroll-btn">
              Confirm &amp; Enroll
            </Button>
          </div>
        </div>
      </Modal>

      <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4 space-y-3">
        <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">Invite member</h3>
        <p className="text-xs text-zinc-500 dark:text-zinc-400">Create an invite link for a specific group. The member signs in with Google and joins that group.</p>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <label className="text-xs text-zinc-700 dark:text-zinc-300">Member name<input className="mt-1 w-full h-11 px-3 text-sm rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-800" value={inviteName} onChange={(e) => setInviteName(e.target.value)} placeholder="Full name" /></label>
          <label className="text-xs text-zinc-700 dark:text-zinc-300">Email (optional)<input className="mt-1 w-full h-11 px-3 text-sm rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-800" value={inviteEmail} onChange={(e) => setInviteEmail(e.target.value)} placeholder="member@gmail.com" /></label>
          <label className="text-xs text-zinc-700 dark:text-zinc-300">Group<select className="mt-1 w-full h-11 px-3 text-sm rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-800" value={inviteGroupId || activeGroupId || ''} onChange={(e) => setInviteGroupId(e.target.value)}>{myGroups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}</select></label>
        </div>
        <div className="flex flex-col sm:flex-row gap-2 sm:items-center">
          <Button variant="primary" size="md" className="min-h-[44px]" onClick={createInvite} disabled={inviting || myGroups.length === 0}>{inviting ? 'Creating...' : 'Create invite link'}</Button>
          {inviteLink && <input readOnly className="flex-1 h-11 px-3 text-xs rounded-lg border border-zinc-300 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800" value={inviteLink} onFocus={(e) => e.currentTarget.select()} />}
        </div>
        {inviteLink && <p className="text-[11px] text-zinc-500 dark:text-zinc-400 flex items-center gap-1"><Link2 className="w-3 h-3" />Send this link to the member. It works after they sign in with Google.</p>}
      </div>

      <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4 space-y-3">
        <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">Pending invites</h3>
        <p className="text-xs text-zinc-500 dark:text-zinc-400">Members who have not signed in yet. Only invited people appear here until they accept.</p>
        {pendingInvites.length === 0 ? (
          <p className="text-xs text-zinc-500 dark:text-zinc-400">No pending invites.</p>
        ) : (
          <div className="space-y-2">
            {pendingInvites.map((inv) => {
              const grp = myGroups.find((g) => g.id === inv.group_id);
              const expires = inv.expires_at ? new Date(inv.expires_at).toLocaleDateString() : '';
              return (
                <div key={inv.id} className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 py-2 border-b border-zinc-100 dark:border-zinc-800 last:border-0">
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-zinc-800 dark:text-zinc-200 truncate">{inv.full_name || 'Unnamed invite'}</div>
                    <div className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
                      {grp?.name || 'Group'} · {inv.invited_email || 'No email'} · expires {expires}
                    </div>
                  </div>
                  <Button variant="outline" size="sm" onClick={() => revokeInvite(inv.id)}>Revoke</Button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
