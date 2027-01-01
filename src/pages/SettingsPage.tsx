import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Building,
  Database,
  Code2,
  RefreshCw,
  Save,
  ExternalLink,
  Moon,
  Sun,
  Laptop,
  AlertTriangle,
} from 'lucide-react';
import { useData } from '../context/DataContext';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { useTheme, type Theme } from '../context/ThemeContext';
import { isSupabaseConfigured } from '../services/supabaseAdapter';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '../components/common/Card';
import { Button } from '../components/common/Button';
import { Badge } from '../components/common/Badge';
import { SupabaseConfigModal } from '../components/settings/SupabaseConfigModal';
import { SqlScriptViewer } from '../components/settings/SqlScriptViewer';
import editVoidUpdateSql from '../services/migrations/2026-12-16-edit-void-audit.sql?raw';

export const SettingsPage: React.FC = () => {
  const {
    settings,
    groupRestriction,
    updateSettings,
    dataSource,
    setDataSource,
    resetToMockData,
  } = useData();
  const { currentUser } = useAuth();
  const { showToast } = useToast();
  const { theme, setTheme } = useTheme();
  const navigate = useNavigate();
  const needsGroupSetup = dataSource === 'supabase' && (!settings?.groups || settings.groups.length === 0);
  const isCoopGroup = settings?.groupType === 'coop';

  const [organizationName, setOrganizationName] = useState(settings?.organizationName || 'Huluga Community Fund');
  const [currencySymbol, setCurrencySymbol] = useState(settings?.currencySymbol || '₱');
  const [defaultMonthlyInterestRate, setDefaultMonthlyInterestRate] = useState<number>(
    settings?.defaultMonthlyInterestRate ?? 5.0
  );
  const [shareValue, setShareValue] = useState<number>(settings?.shareValue ?? 2000);
  const [memberLoanLimit, setMemberLoanLimit] = useState<number>(settings?.memberLoanLimit ?? 50000);
  const [coMakerLoanThreshold, setCoMakerLoanThreshold] = useState<number>(
    settings?.coMakerLoanThreshold ?? 20000
  );
  const [treasuryReservePercent, setTreasuryReservePercent] = useState<number>(
    settings?.treasuryReservePercent ?? 15
  );
  const [groups, setGroups] = useState<any[]>(settings?.groups ?? []);
  const [activeGroupId, setActiveGroupId] = useState<string>(settings?.activeGroupId ?? '');

  const [isSaving, setIsSaving] = useState(false);
  const [isResetting, setIsResetting] = useState(false);
  const [isSupabaseModalOpen, setIsSupabaseModalOpen] = useState(false);

  // Sync state when settings in context changes
  useEffect(() => {
    if (settings) {
      setOrganizationName(settings.organizationName);
      setCurrencySymbol(settings.currencySymbol);
      setDefaultMonthlyInterestRate(settings.defaultMonthlyInterestRate);
      setShareValue(settings.shareValue ?? 2000);
      setMemberLoanLimit(settings.memberLoanLimit ?? 50000);
      setCoMakerLoanThreshold(settings.coMakerLoanThreshold ?? 20000);
      setTreasuryReservePercent(settings.treasuryReservePercent ?? 15);
      const gs = (settings.groups && settings.groups.length > 0)
        ? settings.groups
        : dataSource === 'supabase'
          ? []
          : [{ id: 'default', name: settings.organizationName || 'Huluga Community Fund', shareValue: settings.shareValue ?? 2000, defaultMonthlyInterestRate: settings.defaultMonthlyInterestRate ?? 10, currencySymbol: settings.currencySymbol || '₱' }];
      setGroups(gs);
      setActiveGroupId(settings.activeGroupId || gs[0]?.id || '');
    }
  }, [settings, dataSource]);

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();

    const cleanName = organizationName.trim();
    const cleanCurrency = currencySymbol.trim() || '₱';
    const rate = Number(defaultMonthlyInterestRate);
    const sValue = Number(shareValue);
    const limit = Number(memberLoanLimit);
    const coThreshold = Number(coMakerLoanThreshold);
    const reservePct = Number(treasuryReservePercent);

    if (!cleanName) {
      showToast('Organization name cannot be empty.', 'error');
      return;
    }

    if (isNaN(rate) || rate < 0 || rate > 100) {
      showToast('Monthly interest rate must be between 0% and 100%.', 'error');
      return;
    }

    if (isNaN(sValue) || sValue <= 0) {
      showToast('Share value must be greater than zero.', 'error');
      return;
    }

    if (isNaN(limit) || limit <= 0) {
      showToast('Member loan limit must be greater than zero.', 'error');
      return;
    }

    if (isNaN(coThreshold) || coThreshold < 0) {
      showToast('Co-maker loan threshold must be zero or a positive number.', 'error');
      return;
    }

    if (isNaN(reservePct) || reservePct < 0 || reservePct > 90) {
      showToast('Treasury cash reserve must be between 0% and 90%.', 'error');
      return;
    }

    if (needsGroupSetup) {
      showToast('Create a group in My Groups first before saving group settings.', 'error');
      return;
    }

    setIsSaving(true);
    try {
      const active = groups.find((g:any) => g.id === activeGroupId) || groups[0];
      const nextGroups = groups.map((g:any) => g.id === (active?.id) ? {
        ...g,
        name: cleanName,
        shareValue: sValue,
        defaultMonthlyInterestRate: rate,
        currencySymbol: cleanCurrency,
        memberLoanLimit: limit,
        coMakerLoanThreshold: coThreshold,
        treasuryReservePercent: reservePct,
        // keep existing per-group policy fields if present
        loanShareMultiplier: g.loanShareMultiplier ?? settings?.loanShareMultiplier,
        maxPoolConcentrationPercent: g.maxPoolConcentrationPercent ?? settings?.maxPoolConcentrationPercent,
        treasurerFeePercent: g.treasurerFeePercent ?? settings?.treasurerFeePercent,
        customDividendFees: g.customDividendFees ?? settings?.customDividendFees,
      } : g);
      // Save the policy on this group's entry only; never overwrite the shared
      // top-level app_settings values that other groups could inherit.
      await updateSettings({
        activeGroupId: active?.id || activeGroupId,
        groups: nextGroups,
      } as any);
      setGroups(nextGroups);
      const uid = (currentUser as any)?.authUserId || currentUser?.id;
      const gid = active?.id || activeGroupId;
      if (uid && gid) {
        try {
          window.localStorage.setItem('huluga_active_group_' + uid, gid);
          if (currentUser?.id && (currentUser as any)?.groupId === gid) {
            window.localStorage.setItem('huluga_active_profile_' + uid, currentUser.id);
          } else {
            window.localStorage.removeItem('huluga_active_profile_' + uid);
          }
        } catch {}
      }
      showToast('Organization settings updated successfully.', 'success');
    } catch (err: any) {
      showToast(err?.message || 'Failed to update organization settings.', 'error');
    } finally {
      setIsSaving(false);
    }
  };

  const handleResetData = async () => {
    setIsResetting(true);
    try {
      await resetToMockData();
      showToast('Local demo data reset to default seed.', 'success');
    } catch (err: any) {
      showToast(err?.message || 'Failed to reset demo data.', 'error');
    } finally {
      setIsResetting(false);
    }
  };

  const handleToggleDataSource = async () => {
    if (dataSource === 'supabase') {
      try {
        await setDataSource('local');
        showToast('Switched to Local Storage mode.', 'info');
      } catch (err: any) {
        showToast(err?.message || 'Failed to switch data source.', 'error');
      }
    } else {
      if (isSupabaseConfigured()) {
        try {
          await setDataSource('supabase');
          showToast('Connected to Supabase Cloud.', 'success');
        } catch (err: any) {
          showToast(err?.message || 'Failed to connect to Supabase.', 'error');
        }
      } else {
        setIsSupabaseModalOpen(true);
      }
    }
  };

  return (
    <div className="space-y-8" data-testid="settings-page">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-2 border-b border-zinc-200 dark:border-zinc-800">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-2xl font-bold tracking-tight text-zinc-900 dark:text-zinc-50">
              {isCoopGroup ? 'Cooperative Settings' : 'System Settings'}
            </h1>
            <Badge variant="emerald" size="sm" className="font-semibold">
              Treasurer Admin
            </Badge>
            {isCoopGroup && (
              <Badge variant="sky" size="sm" className="font-semibold">
                Cooperative Mode
              </Badge>
            )}
          </div>
          <p className="text-xs sm:text-sm text-zinc-500 dark:text-zinc-400 mt-1">
            {isCoopGroup
              ? 'Configure cooperative identity, par value per share, default lending policies, and database settings.'
              : 'Configure lending policies, switch database persistence modes, and inspect Supabase PostgreSQL DDL.'}
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6">
        {/* ======================================================== */}
        {/* Card 1: Organization & Lending Parameters */}
        {/* ======================================================== */}
        <Card data-testid="organization-settings-card">
          <CardHeader>
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-zinc-100 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 flex items-center justify-center text-zinc-700 dark:text-zinc-300">
                  <Building className="w-4 h-4" />
                </div>
                <div>
                  <CardTitle>
                    {isCoopGroup ? 'Cooperative Identity & Policy Rules' : 'Organization & Lending Rules'}
                  </CardTitle>
                  <CardDescription>
                    {isCoopGroup
                      ? 'Cooperative name, par value per share, reference rates, and member policy caps (fixed-schedule loans support custom scheduled interest per product).'
                      : 'Base community fund parameters, monthly interest rates, and borrowing caps'}
                  </CardDescription>
                </div>
              </div>
            </div>
          </CardHeader>

          <CardContent>
            <form onSubmit={handleSaveSettings} noValidate className="space-y-5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {/* Organization Name */}
                <div className="space-y-1.5">
                  <label
                    htmlFor="organizationName"
                    className="block text-xs font-medium text-zinc-700 dark:text-zinc-300"
                  >
                    Organization Name
                  </label>
                  <input
                    id="organizationName"
                    type="text"
                    value={organizationName}
                    disabled={isSaving}
                    onChange={(e) => setOrganizationName(e.target.value)}
                    data-testid="input-org-name"
                    placeholder="e.g. Huluga Community Fund"
                    className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 placeholder-zinc-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-950 dark:focus-visible:ring-zinc-300 disabled:opacity-60 disabled:cursor-not-allowed transition-colors"
                    required
                  />
                </div>

                {/* Currency Symbol */}
                <div className="space-y-1.5">
                  <label
                    htmlFor="currencySymbol"
                    className="block text-xs font-medium text-zinc-700 dark:text-zinc-300"
                  >
                    Currency Symbol
                  </label>
                  <input
                    id="currencySymbol"
                    type="text"
                    value={currencySymbol}
                    disabled={isSaving}
                    onChange={(e) => setCurrencySymbol(e.target.value)}
                    data-testid="input-currency-symbol"
                    placeholder="₱"
                    maxLength={5}
                    className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 placeholder-zinc-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-950 dark:focus-visible:ring-zinc-300 disabled:opacity-60 disabled:cursor-not-allowed transition-colors"
                    required
                  />
                </div>

                {/* Default Monthly Interest Rate */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label
                      htmlFor="defaultMonthlyInterestRate"
                      className="block text-xs font-medium text-zinc-700 dark:text-zinc-300"
                    >
                      Default Monthly Interest Rate (%)
                    </label>
                    <span className="text-[11px] font-mono text-emerald-600 dark:text-emerald-400">
                      Standard: 5.0% / mo
                    </span>
                  </div>
                  <input
                    id="defaultMonthlyInterestRate"
                    type="number"
                    step="0.1"
                    min="0"
                    max="100"
                    value={defaultMonthlyInterestRate}
                    disabled={isSaving}
                    onChange={(e) => setDefaultMonthlyInterestRate(parseFloat(e.target.value) || 0)}
                    data-testid="input-interest-rate"
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 placeholder-zinc-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-950 dark:focus-visible:ring-zinc-300 disabled:opacity-60 disabled:cursor-not-allowed transition-colors"
                    required
                  />
                </div>

                {/* Share Value */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label
                      htmlFor="shareValue"
                      className="block text-xs font-medium text-zinc-700 dark:text-zinc-300"
                    >
                      Value per Share ({currencySymbol})
                    </label>
                    <span className="text-[11px] font-mono text-zinc-500 dark:text-zinc-400">
                      Default: {currencySymbol}2,000
                    </span>
                  </div>
                  <input
                    id="shareValue"
                    type="number"
                    step="100"
                    min="1"
                    value={shareValue}
                    disabled={isSaving}
                    onChange={(e) => setShareValue(parseFloat(e.target.value) || 0)}
                    data-testid="input-share-value"
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 placeholder-zinc-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-950 dark:focus-visible:ring-zinc-300 disabled:opacity-60 disabled:cursor-not-allowed transition-colors"
                    required
                  />
                </div>

                {/* Member Loan Limit */}
                <div className="space-y-1.5">
                  <label
                    htmlFor="memberLoanLimit"
                    className="block text-xs font-medium text-zinc-700 dark:text-zinc-300"
                  >
                    Max Loan Principal Limit ({currencySymbol})
                  </label>
                  <input
                    id="memberLoanLimit"
                    type="number"
                    step="1000"
                    min="1000"
                    value={memberLoanLimit}
                    disabled={isSaving}
                    onChange={(e) => setMemberLoanLimit(parseFloat(e.target.value) || 0)}
                    data-testid="input-loan-limit"
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 placeholder-zinc-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-950 dark:focus-visible:ring-zinc-300 disabled:opacity-60 disabled:cursor-not-allowed transition-colors"
                    required
                  />
                </div>

                {/* High-Value Loan Co-Maker Threshold */}
                <div className="space-y-1.5">
                  <label
                    htmlFor="coMakerLoanThreshold"
                    className="block text-xs font-medium text-zinc-700 dark:text-zinc-300"
                  >
                    High-Value Co-Maker Threshold ({currencySymbol})
                  </label>
                  <input
                    id="coMakerLoanThreshold"
                    type="number"
                    step="1000"
                    min="0"
                    value={coMakerLoanThreshold}
                    disabled={isSaving}
                    onChange={(e) => setCoMakerLoanThreshold(parseFloat(e.target.value) || 0)}
                    data-testid="input-co-maker-threshold"
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 placeholder-zinc-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-950 dark:focus-visible:ring-zinc-300 disabled:opacity-60 disabled:cursor-not-allowed transition-colors"
                  />
                  <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                    Loans at or above this amount require a co-maker unless waived by the treasurer. Set to 0 to disable.
                  </p>
                </div>

                {/* Treasury Cash Reserve % */}
                <div className="space-y-1.5">
                  <label
                    htmlFor="treasuryReservePercent"
                    className="block text-xs font-medium text-zinc-700 dark:text-zinc-300"
                  >
                    Treasury Cash Reserve (%)
                  </label>
                  <input
                    id="treasuryReservePercent"
                    type="number"
                    step="1"
                    min="0"
                    max="90"
                    value={treasuryReservePercent}
                    disabled={isSaving}
                    onChange={(e) => setTreasuryReservePercent(parseFloat(e.target.value) || 0)}
                    data-testid="input-treasury-reserve"
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 placeholder-zinc-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-950 dark:focus-visible:ring-zinc-300 disabled:opacity-60 disabled:cursor-not-allowed transition-colors"
                  />
                  <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                    Percentage of cash on hand held back from lending (default 15%). Set to 0% to allow lending 100% of cash on hand.
                  </p>
                </div>
              </div>

              <div className="sm:col-span-2 space-y-3 pt-2 border-t border-zinc-200 dark:border-zinc-800">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
                      Huluga Group
                      {groupRestriction?.isRestricted && (
                        <span className="ml-2 inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-medium bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                          Locked by Admin
                        </span>
                      )}
                    </p>
                    <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                      {groupRestriction?.isRestricted
                        ? 'Your account is locked to the allowed group(s) below by the Super Admin.'
                        : 'Each group is separate (its own members and records). Create or switch groups from My Groups.'}
                    </p>
                  </div>
                  <Button type="button" variant="outline" size="sm" onClick={() => navigate('/my-groups')}>
                    Manage Groups
                  </Button>
                </div>
                {needsGroupSetup && (
                  <div className="rounded-lg border border-amber-200 bg-amber-50 dark:bg-amber-950/30 dark:border-amber-900 p-3 flex items-center justify-between gap-3 text-xs text-amber-900 dark:text-amber-200">
                    <span className="flex items-center gap-2"><AlertTriangle className="w-4 h-4 shrink-0" />Create your first group in My Groups before saving group settings.</span>
                    <Button type="button" variant="primary" size="sm" onClick={() => navigate('/my-groups')}>Go to My Groups</Button>
                  </div>
                )}
                <div className="space-y-2">
                  {(groups || []).map((g:any) => (
                    <div key={g.id} className={`rounded-lg border p-3 ${g.id === activeGroupId ? 'border-emerald-400 bg-emerald-50/50 dark:bg-emerald-950/20 dark:border-emerald-800' : 'border-zinc-200 dark:border-zinc-800'}`}>
                      <div className="flex flex-wrap items-center gap-2 justify-between">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <p className="text-sm font-medium text-zinc-900 dark:text-zinc-100 truncate">{g.name}</p>
                            <span className={`inline-flex items-center px-1.5 py-0.5 rounded-full text-[10px] font-semibold uppercase tracking-wide shrink-0 ${g.groupType === 'coop' ? 'bg-sky-100 text-sky-800 dark:bg-sky-950/60 dark:text-sky-300' : 'bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300'}`}>
                              {g.groupType === 'coop' ? 'Coop' : 'Huluga'}
                            </span>
                          </div>
                          <p className="text-[11px] text-zinc-500 dark:text-zinc-400">Per share: {currencySymbol}{Number(g.shareValue||0).toLocaleString()} · Interest: {Number(g.defaultMonthlyInterestRate||0)}% / month</p>
                        </div>
                        <div className="flex items-center gap-2">
                          {g.id === activeGroupId ? (
                            <span className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400">Active</span>
                          ) : (
                            <Button type="button" variant="outline" size="sm" onClick={() => {
                              setActiveGroupId(g.id);
                              setOrganizationName(g.name);
                              setShareValue(Number(g.shareValue||0));
                              setDefaultMonthlyInterestRate(Number(g.defaultMonthlyInterestRate||0));
                              setCurrencySymbol(g.currencySymbol || currencySymbol);
                              showToast(`Switched to ${g.name}. Save settings to load this group.`, 'success');
                            }}>Switch to this group</Button>
                          )}
                        </div>
                      </div>
                      {g.id === activeGroupId && (
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 mt-3">
                          <label className="text-[11px] text-zinc-600 dark:text-zinc-400">Group name
                            <input className="mt-1 w-full px-2 py-2 text-sm rounded-md border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-800" value={g.name} onChange={(e)=>{ const v=e.target.value; setGroups((groups||[]).map((x:any)=>x.id===g.id?{...x,name:v}:x)); setOrganizationName(v); }} />
                          </label>
                          <label className="text-[11px] text-zinc-600 dark:text-zinc-400">Per share ({currencySymbol})
                            <input type="number" min="1" step="100" className="mt-1 w-full px-2 py-2 text-sm rounded-md border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-800" value={g.shareValue} onChange={(e)=>{ const v=parseFloat(e.target.value)||0; setGroups((groups||[]).map((x:any)=>x.id===g.id?{...x,shareValue:v}:x)); setShareValue(v); }} />
                          </label>
                          <label className="text-[11px] text-zinc-600 dark:text-zinc-400">Interest % / month
                            <input type="number" min="0" step="0.1" className="mt-1 w-full px-2 py-2 text-sm rounded-md border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-800" value={g.defaultMonthlyInterestRate} onChange={(e)=>{ const v=parseFloat(e.target.value)||0; setGroups((groups||[]).map((x:any)=>x.id===g.id?{...x,defaultMonthlyInterestRate:v}:x)); setDefaultMonthlyInterestRate(v); }} />
                          </label>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
                <p className="text-[11px] text-zinc-500 dark:text-zinc-400">After switching, click <strong>Save Settings</strong>. Each group keeps its own members and records.</p>
              </div>

              <div className="flex justify-end pt-2">
                <Button
                  type="submit"
                  variant="primary"
                  size="sm"
                  isLoading={isSaving}
                  disabled={needsGroupSetup}
                  data-testid="save-settings-button"
                  icon={<Save className="w-3.5 h-3.5" />}
                >
                  Save Organization Settings
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>

        {/* ======================================================== */}
        {/* Card 2: Database & Backend Mode */}
        {/* ======================================================== */}
        <Card data-testid="database-settings-card">
          <CardHeader>
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-zinc-100 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 flex items-center justify-center text-zinc-700 dark:text-zinc-300">
                <Database className="w-4 h-4" />
              </div>
              <div>
                <CardTitle>Database &amp; Storage Adapter</CardTitle>
                <CardDescription>
                  Switch between Local Browser Storage (offline demo) and Supabase PostgreSQL Cloud
                </CardDescription>
              </div>
            </div>
          </CardHeader>

          <CardContent className="space-y-6">
            {/* Active Mode Row */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-850">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                    Active Storage Mode
                  </span>
                  {dataSource === 'supabase' ? (
                    <Badge variant="emerald" size="sm" dot className="font-semibold">
                      Supabase Cloud (Connected)
                    </Badge>
                  ) : (
                    <Badge variant="zinc" size="sm" dot className="font-semibold">
                      Local Storage (Testing Mode)
                    </Badge>
                  )}
                </div>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  {dataSource === 'supabase'
                    ? 'Connected to real remote Supabase database with PostgreSQL triggers and RLS policies.'
                    : 'All fund entries, applications, and loans persist purely in your browser localStorage.'}
                </p>
              </div>

              <div className="flex items-center gap-2.5 shrink-0">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setIsSupabaseModalOpen(true)}
                  data-testid="open-supabase-modal-button"
                >
                  Configure Credentials
                </Button>

                <Button
                  type="button"
                  variant={dataSource === 'supabase' ? 'secondary' : 'primary'}
                  size="sm"
                  onClick={handleToggleDataSource}
                  data-testid="toggle-datasource-button"
                >
                  {dataSource === 'supabase' ? 'Switch to Local' : 'Connect Supabase'}
                </Button>
              </div>
            </div>

            {/* Reset Demo Data Row (Local Storage only) */}
            {dataSource === 'local' && (
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 rounded-xl border border-dashed border-rose-200 dark:border-rose-900/60 bg-rose-50/30 dark:bg-rose-950/20">
                <div className="space-y-0.5">
                  <div className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                    Reset Local Demo Data
                  </div>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">
                    Restore pre-seeded initial profiles, loans, fund contributions, and pending applications.
                  </p>
                </div>

                <Button
                  type="button"
                  variant="danger"
                  size="sm"
                  onClick={handleResetData}
                  isLoading={isResetting}
                  data-testid="reset-demo-data-button"
                  icon={<RefreshCw className="w-3.5 h-3.5" />}
                >
                  Reset Demo Data
                </Button>
              </div>
            )}
          </CardContent>
        </Card>

        {/* ======================================================== */}
        {/* Card: Appearance & Theme */}
        {/* ======================================================== */}
        <Card data-testid="appearance-settings-card">
          <CardHeader>
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-zinc-100 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 flex items-center justify-center text-zinc-700 dark:text-zinc-300">
                <Sun className="w-4 h-4 text-amber-500 dark:text-amber-400" />
              </div>
              <div>
                <CardTitle>Appearance &amp; Theme</CardTitle>
                <CardDescription>
                  Choose how Huluga looks to you. You can set it to Light, Dark, or sync with your system theme.
                </CardDescription>
              </div>
            </div>
          </CardHeader>

          <CardContent>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {[
                { key: 'light', label: 'Light Mode', icon: Sun, desc: 'Clean, bright layout' },
                { key: 'dark', label: 'Dark Mode', icon: Moon, desc: 'High-contrast, easy on eyes' },
                { key: 'system', label: 'System Default', icon: Laptop, desc: 'Syncs with device appearance' },
              ].map((item) => {
                const IconComponent = item.icon;
                const isSelected = theme === item.key;
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => setTheme(item.key as Theme)}
                    className={`flex items-start gap-3 p-3.5 rounded-xl border text-left transition-all cursor-pointer ${
                      isSelected
                        ? 'border-emerald-500 bg-emerald-50/60 dark:bg-emerald-950/30 ring-2 ring-emerald-500/20'
                        : 'border-zinc-200 dark:border-zinc-800 hover:border-zinc-300 dark:hover:border-zinc-700 bg-white dark:bg-zinc-900'
                    }`}
                  >
                    <div
                      className={`p-2 rounded-lg ${
                        isSelected
                          ? 'bg-emerald-600 text-white'
                          : 'bg-zinc-100 dark:bg-zinc-800 text-zinc-600 dark:text-zinc-300'
                      }`}
                    >
                      <IconComponent className="w-4 h-4" />
                    </div>
                    <div>
                      <div className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 flex items-center gap-1.5">
                        {item.label}
                        {isSelected && (
                          <span className="text-[10px] uppercase font-bold text-emerald-600 dark:text-emerald-400">
                            (Active)
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">{item.desc}</p>
                    </div>
                  </button>
                );
              })}
            </div>
          </CardContent>
        </Card>

        {/* ======================================================== */}
        {/* Card 3: Supabase SQL Schema Setup */}
        {/* ======================================================== */}
        <Card data-testid="sql-schema-card">
          <CardHeader>
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-zinc-100 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 flex items-center justify-center text-zinc-700 dark:text-zinc-300">
                <Code2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              </div>
              <div>
                <CardTitle>Supabase SQL Schema Setup</CardTitle>
                <CardDescription>
                  Paste this into your Supabase SQL Editor to create tables, RLS policies, and the auto-treasurer signup trigger
                </CardDescription>
              </div>
            </div>
          </CardHeader>

          <CardContent className="space-y-4">
            <p className="text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">
              To host Huluga with your own Supabase project: create a free project at{' '}
              <a
                href="https://supabase.com"
                target="_blank"
                rel="noreferrer"
                className="text-emerald-600 dark:text-emerald-400 underline font-medium inline-flex items-center gap-0.5"
              >
                supabase.com <ExternalLink className="w-3 h-3" />
              </a>
              , open the <strong>SQL Editor</strong>, and run the script below. Then copy your project URL and anon key into the configuration modal above.
            </p>

            <SqlScriptViewer />

            <div className="pt-4 border-t border-zinc-200 dark:border-zinc-800 space-y-1.5">
              <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                Database update: edit, void and restore
              </h3>
              <p className="text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">
                Already running Huluga? Run this once in the <strong>SQL Editor</strong> so
                corrections can be saved with who, when and why. It leaves your existing records
                unchanged and is safe to run again.
              </p>
            </div>

            <SqlScriptViewer
              sql={editVoidUpdateSql}
              fileName="2026-12-16-edit-void-audit.sql"
              copyLabel="Copy database update"
              copyTestId="copy-db-update-button"
              footerNote="Adds audit columns and the edit/void functions"
            />
          </CardContent>
        </Card>
      </div>

      {/* Supabase Configuration Modal */}
      <SupabaseConfigModal
        isOpen={isSupabaseModalOpen}
        onClose={() => setIsSupabaseModalOpen(false)}
      />
    </div>
  );
};
