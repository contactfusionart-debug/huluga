import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Wallet,
  FileCheck2,
  ArrowUpRight,
  ArrowDownLeft,
  Plus,
  UserPlus,
  Receipt,
  ClipboardCopy,
  Check,
  Users,
  CalendarDays,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useData } from '../context/DataContext';
import { useToast } from '../context/ToastContext';
import { calculateLoanSummary } from '../services/interestEngine';
import { getPaymentAlerts } from '../utils/paymentAlerts';
import { PaymentAlertsBanner } from '../components/loans/PaymentAlertsBanner';
import { BooksHealthBanner } from '../components/dashboard/BooksHealthBanner';
import { PendingShareRequestsPanel } from '../components/funds/PendingShareRequestsPanel';
import { QuickCapitalModal } from '../components/funds/QuickCapitalModal';
import { CoopTransactionModal } from '../components/funds/CoopTransactionModal';
import { AddFundModal } from '../components/funds/AddFundModal';
import { EnrollMemberModal } from '../components/members/EnrollMemberModal';
import { AnnouncementsBoard } from '../components/common/AnnouncementsBoard';
import {
  formatCurrency,
  formatDate,
  formatPercent,
  formatShares,
  calculateShares,
  DEFAULT_SHARE_VALUE,
  toISODateString,
} from '../utils/formatters';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '../components/common/Card';
import { Button } from '../components/common/Button';
import { Badge } from '../components/common/Badge';
import { EmptyState } from '../components/common/EmptyState';
import { PageHeader } from '../components/common/PageHeader';
import { MemberDashboard } from '../components/dashboard/MemberDashboard';
import { CoopExecutiveCockpit } from '../components/dashboard/CoopExecutiveCockpit';
import { cn } from '../utils/cn';
import { addMoney, multiplyMoney, roundMoney, subtractMoney, sumMoney } from '../utils/money';
import { reconcileBooks } from '../utils/reconciliation';

async function copyText(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

export const DashboardPage: React.FC = () => {
  const { isTreasurer } = useAuth();
  const { fundEntries, shareRequests = [], loans, applications, members, settings, dataSource } = useData();
  const { showToast } = useToast();
  const needsGroupSetup = dataSource === 'supabase' && !settings?.activeGroupId;

  const [isQuickCapitalOpen, setIsQuickCapitalOpen] = useState(false);
  const [isEnrollOpen, setIsEnrollOpen] = useState(false);
  const [isPaymentOpen, setIsPaymentOpen] = useState(false);
  const [copiedReport, setCopiedReport] = useState(false);
  const [mobileSection, setMobileSection] = useState<'all' | 'approvals' | 'ledger' | 'notices'>('all');

  const currency = settings.currencySymbol || '₱';
  const shareValue = settings.shareValue || DEFAULT_SHARE_VALUE;
  const orgName = settings.organizationName || 'Huluga Community Fund';

  const treasurerMetrics = useMemo(() => {
    const totalInflows = sumMoney(
      fundEntries.filter((e) => e.direction === 'inflow').map((e) => e.amount)
    );

    const totalOutflows = sumMoney(
      fundEntries.filter((e) => e.direction === 'outflow').map((e) => e.amount)
    );

    const netLiquidFundPool = subtractMoney(totalInflows, totalOutflows);

    const contributions = fundEntries.filter((e) => e.type === 'contribution');
    const paidShareCapital = sumMoney(contributions.map((e) => e.amount || 0));
    const paidTotalShares = roundMoney(
      contributions.reduce(
        (sum, e) => sum + (e.sharesCount ?? calculateShares(e.amount || 0, shareValue)),
        0
      )
    );

    const activeLoans = loans.filter((l) => l.status === 'active');
    const activeLoansPrincipal = sumMoney(
      activeLoans.map((l) => Math.max(0, subtractMoney(l.principalAmount, l.principalPaid || 0)))
    );

    const totalUnpaidAccruedInterest = sumMoney(
      activeLoans.map((l) => calculateLoanSummary(l).unpaidInterest)
    );

    const pendingApps = applications.filter((a) => a.status === 'pending');
    const pendingShareReqs = shareRequests.filter((r) => r.status === 'pending');
    const pendingCommittedReqs = pendingShareReqs.filter((r) => r.requestType === 'committed');
    const pendingCommittedShares = roundMoney(
      pendingCommittedReqs.reduce((sum, r) => sum + r.sharesCount, 0)
    );
    const pendingCommittedCapital = sumMoney(
      pendingCommittedReqs.map((r) => multiplyMoney(r.sharesCount, r.perShareValue))
    );

    const recentLedgerEntries = [...fundEntries]
      .sort((a, b) => b.date.localeCompare(a.date))
      .slice(0, 6);

    const liquidPositive = Math.max(0, netLiquidFundPool);
    const totalAssets = addMoney(liquidPositive, activeLoansPrincipal, totalUnpaidAccruedInterest);
    const liquidPct = totalAssets > 0 ? Math.round((liquidPositive / totalAssets) * 100) : 0;
    const deployedPct = totalAssets > 0 ? Math.round((activeLoansPrincipal / totalAssets) * 100) : 0;
    const interestPct = totalAssets > 0 ? Math.max(0, 100 - liquidPct - deployedPct) : 0;

    // Committed share capital is unpaid receivable (NOT cash on hand until settled)
    const committedMembers = members.filter((m) => (m.committedShares || 0) > 0);
    const totalCommittedShares = roundMoney(
      committedMembers.reduce((sum, m) => sum + (m.committedShares || 0), 0)
    );
    const totalCommittedCapital = sumMoney(
      committedMembers.map((m) =>
        m.committedCapital || multiplyMoney(m.committedShares || 0, shareValue)
      )
    );

    const totalApprovalsCount = pendingApps.length + pendingShareReqs.length;

    return {
      totalInflows,
      totalOutflows,
      netLiquidFundPool,
      paidShareCapital,
      paidTotalShares,
      activeLoansPrincipal,
      activeLoansCount: activeLoans.length,
      totalUnpaidAccruedInterest,
      pendingAppsCount: pendingApps.length,
      pendingAppsQueue: pendingApps.slice(0, 5),
      pendingShareReqsCount: pendingShareReqs.length,
      pendingCommittedShares,
      pendingCommittedCapital,
      totalApprovalsCount,
      recentLedgerEntries,
      paymentAlerts: getPaymentAlerts(loans),
      liquidPct,
      deployedPct,
      interestPct,
      totalCommittedShares,
      totalCommittedCapital,
      committedMembersCount: committedMembers.length,
      totalMembersCount: members.filter((m) => !m.isNonMember).length,
    };
  }, [fundEntries, shareRequests, loans, applications, members, shareValue]);

  const booksHealth = useMemo(
    () =>
      reconcileBooks({
        fundEntries,
        loans,
        members,
        shareRequests,
        settings,
      }),
    [fundEntries, loans, members, shareRequests, settings]
  );

  const handleCopyTreasuryReport = async () => {
    const today = formatDate(toISODateString(new Date()));
    const lines = [
      `=== ${orgName.toUpperCase()} ===`,
      `TREASURY SUMMARY REPORT (${today})`,
      ``,
      `CASH & SHARE CAPITAL`,
      `- Cash On Hand (Net Liquid Pool): ${formatCurrency(treasurerMetrics.netLiquidFundPool, currency)}`,
      `- Paid-Up Share Capital: ${formatCurrency(treasurerMetrics.paidShareCapital, currency)} (${formatShares(treasurerMetrics.paidTotalShares)})`,
      `- Committed Share Capital (Not On Hand): ${formatCurrency(treasurerMetrics.totalCommittedCapital, currency)} (${formatShares(treasurerMetrics.totalCommittedShares)}, ${treasurerMetrics.committedMembersCount} member${treasurerMetrics.committedMembersCount === 1 ? '' : 's'})`,
      ...(treasurerMetrics.pendingCommittedShares > 0
        ? [
            `- Pending Committed Shares (Unpaid Interest): ${formatCurrency(treasurerMetrics.pendingCommittedCapital, currency)} (${formatShares(treasurerMetrics.pendingCommittedShares)})`,
          ]
        : []),
      `- Total Inflows: ${formatCurrency(treasurerMetrics.totalInflows, currency)} | Outflows: ${formatCurrency(treasurerMetrics.totalOutflows, currency)}`,
      ``,
      `LOANS & STANDING`,
      `- Active Loans Principal: ${formatCurrency(treasurerMetrics.activeLoansPrincipal, currency)} (${treasurerMetrics.activeLoansCount} active)`,
      `- Unpaid Accrued Interest: ${formatCurrency(treasurerMetrics.totalUnpaidAccruedInterest, currency)} (${formatPercent(settings.defaultMonthlyInterestRate)}/mo)`,
      `- Pending Loan Applications: ${treasurerMetrics.pendingAppsCount}`,
      `- Pending Share Verifications: ${treasurerMetrics.pendingShareReqsCount}`,
      `- Total Enrolled Members: ${treasurerMetrics.totalMembersCount}`,
    ];

    const ok = await copyText(lines.join('\n'));
    if (ok) {
      setCopiedReport(true);
      showToast('Treasury report copied — ready to paste in Messenger or group chat.', 'success');
      window.setTimeout(() => setCopiedReport(false), 2500);
    } else {
      showToast('Could not copy report automatically.', 'error');
    }
  };

  if (!isTreasurer) {
    return <MemberDashboard />;
  }

  if (settings.groupType === 'coop' && !needsGroupSetup) {
    return <CoopExecutiveCockpit />;
  }

  return (
    <div className="space-y-5 sm:space-y-6" data-testid="dashboard-page">
      <PageHeader
        title="Executive Cockpit"
        description="Cash on hand, share capital accounting, loans, and approvals."
        badge={
          <div className="flex items-center gap-1.5">
            <Badge variant="emerald" size="sm">
              Treasurer
            </Badge>
            {settings.groupType === 'coop' && (
              <Badge variant="sky" size="sm">
                Cooperative
              </Badge>
            )}
          </div>
        }
        actions={
          <div className="hidden sm:flex items-center gap-2">
            <Link
              to="/calendar"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-transparent hover:bg-zinc-50 dark:hover:bg-zinc-800 text-xs font-medium text-zinc-800 dark:text-zinc-200 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
            >
              <CalendarDays className="w-3.5 h-3.5" aria-hidden="true" />
              Due Calendar
            </Link>
            <Button
              variant="outline"
              size="sm"
              className="rounded-xl"
              onClick={handleCopyTreasuryReport}
              icon={
                copiedReport ? (
                  <Check className="w-3.5 h-3.5 text-emerald-600" />
                ) : (
                  <ClipboardCopy className="w-3.5 h-3.5" />
                )
              }
            >
              {copiedReport ? 'Report Copied' : 'Copy Report'}
            </Button>
            <Button
              variant="primary"
              size="sm"
              className="rounded-xl"
              onClick={() => setIsQuickCapitalOpen(true)}
              icon={<Plus className="w-3.5 h-3.5" />}
            >
              Add Capital
            </Button>
          </div>
        }
      />

      <div className="space-y-5 sm:space-y-6" data-testid="treasurer-dashboard">
        {needsGroupSetup && (
          <div className="rounded-2xl border border-amber-200 bg-amber-50 dark:bg-amber-950/30 dark:border-amber-900 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-amber-900 dark:text-amber-200">
            <div>
              <p className="text-sm font-semibold">Create your first Huluga group</p>
              <p className="mt-0.5 text-amber-800 dark:text-amber-300">
                Set up a group with your per-share value and monthly interest rate before enrolling members or recording loans.
              </p>
            </div>
            <Link
              to="/my-groups"
              className="inline-flex items-center justify-center px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold shrink-0 transition-colors"
            >
              Go to My Groups
            </Link>
          </div>
        )}
        <BooksHealthBanner result={booksHealth} currency={currency} />

        {/* Hero Treasury Wallet Card + Mobile-First Quick Actions + 2x2 Reporting Grid */}
        <section
          aria-label="Treasury summary"
          className="rounded-2xl border border-zinc-200/85 dark:border-zinc-800 bg-white dark:bg-zinc-900 shadow-card overflow-hidden"
        >
          {/* Cash On Hand + Paid-Up Capital Summary */}
          <div className="p-4 sm:p-6 space-y-5" data-testid="stat-fund-pool">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
              <div className="space-y-1 min-w-0">
                <div className="flex items-center gap-2">
                  <span className="text-xs sm:text-sm font-medium text-zinc-500 dark:text-zinc-400">
                    Net Liquid Fund Pool (Cash On Hand)
                  </span>
                </div>
                <div
                  className={cn(
                    'text-3xl sm:text-4xl font-bold font-mono tabular-nums tracking-[-0.03em]',
                    treasurerMetrics.netLiquidFundPool >= 0
                      ? 'text-zinc-950 dark:text-zinc-50'
                      : 'text-rose-700 dark:text-rose-400'
                  )}
                >
                  {formatCurrency(treasurerMetrics.netLiquidFundPool, currency)}
                </div>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-1 text-xs">
                  <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-mono tabular-nums">
                    <ArrowDownLeft className="w-3.5 h-3.5" aria-hidden="true" />
                    In {formatCurrency(treasurerMetrics.totalInflows, currency)}
                  </span>
                  <span className="inline-flex items-center gap-1 text-zinc-500 dark:text-zinc-400 font-mono tabular-nums">
                    <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
                    Out {formatCurrency(treasurerMetrics.totalOutflows, currency)}
                  </span>
                  <span className="text-zinc-600 dark:text-zinc-300 font-mono tabular-nums">
                    Paid Shares: <strong>{formatCurrency(treasurerMetrics.paidShareCapital, currency)}</strong> ({formatShares(treasurerMetrics.paidTotalShares)})
                  </span>
                </div>
              </div>

              <div className="hidden md:flex flex-col items-end text-right shrink-0 text-xs text-zinc-500 dark:text-zinc-400">
                <span className="inline-flex items-center gap-1.5 font-medium text-zinc-700 dark:text-zinc-200">
                  <Users className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" />
                  {treasurerMetrics.totalMembersCount} enrolled members
                </span>
                <span className="font-mono mt-0.5">
                  {formatCurrency(shareValue, currency)}/share, {formatPercent(settings.defaultMonthlyInterestRate)}/mo
                </span>
              </div>
            </div>

            {/* Prime Thumb-Zone 4-Action Quick Dock (Crystal-clear on Mobile & Desktop) */}
            <div
              className="grid grid-cols-4 gap-2 sm:gap-3 pt-1"
              data-testid="treasurer-quick-actions"
            >
              <button
                type="button"
                disabled={needsGroupSetup}
                onClick={() => setIsQuickCapitalOpen(true)}
                data-testid="treasurer-quick-add-capital-btn"
                className="group flex flex-col items-center gap-1.5 py-2 px-1 rounded-2xl hover:bg-zinc-50 dark:hover:bg-zinc-850 transition-colors cursor-pointer disabled:opacity-40 disabled:pointer-events-none"
              >
                <span className="w-12 h-12 rounded-full bg-emerald-600 text-white group-hover:bg-emerald-700 flex items-center justify-center shadow-xs transition-colors">
                  <Plus className="w-5 h-5" aria-hidden="true" />
                </span>
                <span className="text-[11px] sm:text-xs font-semibold text-zinc-900 dark:text-zinc-100 text-center leading-tight">
                  Add Capital
                </span>
              </button>

              <button
                type="button"
                disabled={needsGroupSetup}
                onClick={() => setIsEnrollOpen(true)}
                data-testid="treasurer-quick-enroll-btn"
                className="group flex flex-col items-center gap-1.5 py-2 px-1 rounded-2xl hover:bg-zinc-50 dark:hover:bg-zinc-850 transition-colors cursor-pointer disabled:opacity-40 disabled:pointer-events-none"
              >
                <span className="w-12 h-12 rounded-full bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-950 group-hover:bg-zinc-800 dark:group-hover:bg-white flex items-center justify-center shadow-xs transition-colors">
                  <UserPlus className="w-5 h-5" aria-hidden="true" />
                </span>
                <span className="text-[11px] sm:text-xs font-medium text-zinc-800 dark:text-zinc-200 text-center leading-tight">
                  Enroll
                </span>
              </button>

              <button
                type="button"
                onClick={() => setIsPaymentOpen(true)}
                data-testid="treasurer-quick-payment-btn"
                className="group flex flex-col items-center gap-1.5 py-2 px-1 rounded-2xl hover:bg-zinc-50 dark:hover:bg-zinc-850 transition-colors cursor-pointer"
              >
                <span className="w-12 h-12 rounded-full bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200 group-hover:bg-zinc-200/80 dark:group-hover:bg-zinc-700 flex items-center justify-center transition-colors">
                  <Receipt className="w-5 h-5" aria-hidden="true" />
                </span>
                <span className="text-[11px] sm:text-xs font-medium text-zinc-800 dark:text-zinc-200 text-center leading-tight">
                  Loan Pay
                </span>
              </button>

              <button
                type="button"
                onClick={handleCopyTreasuryReport}
                data-testid="treasurer-copy-report-btn"
                className="group flex flex-col items-center gap-1.5 py-2 px-1 rounded-2xl hover:bg-zinc-50 dark:hover:bg-zinc-850 transition-colors cursor-pointer"
              >
                <span
                  className={cn(
                    'w-12 h-12 rounded-full flex items-center justify-center transition-colors',
                    copiedReport
                      ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-400'
                      : 'bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200 group-hover:bg-zinc-200/80 dark:group-hover:bg-zinc-700'
                  )}
                >
                  {copiedReport ? (
                    <Check className="w-5 h-5" aria-hidden="true" />
                  ) : (
                    <ClipboardCopy className="w-5 h-5" aria-hidden="true" />
                  )}
                </span>
                <span className="text-[11px] sm:text-xs font-medium text-zinc-800 dark:text-zinc-200 text-center leading-tight">
                  {copiedReport ? 'Copied' : 'Copy Report'}
                </span>
              </button>
            </div>
          </div>

          {/* Compact 2x2 Mobile / 4-Column Desktop Reporting Grid */}
          <div className="grid grid-cols-2 xl:grid-cols-4 border-t border-zinc-200/80 dark:border-zinc-800 bg-zinc-50/40 dark:bg-zinc-850/30">
            <div
              className="p-3.5 sm:px-5 sm:py-4 border-r border-b xl:border-b-0 border-zinc-200/80 dark:border-zinc-800"
              data-testid="stat-active-loans-principal"
            >
              <div className="text-[11px] sm:text-xs font-medium text-zinc-500 dark:text-zinc-400 truncate">
                Active Loans Principal
              </div>
              <div className="mt-1 text-base sm:text-xl font-semibold font-mono tabular-nums tracking-[-0.02em] text-zinc-950 dark:text-zinc-50 truncate">
                {formatCurrency(treasurerMetrics.activeLoansPrincipal, currency)}
              </div>
              <div className="mt-0.5 text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
                {treasurerMetrics.activeLoansCount} active disbursed
              </div>
            </div>

            <div
              className="p-3.5 sm:px-5 sm:py-4 border-b xl:border-b-0 xl:border-r border-zinc-200/80 dark:border-zinc-800"
              data-testid="stat-unpaid-interest"
            >
              <div className="text-[11px] sm:text-xs font-medium text-zinc-500 dark:text-zinc-400 truncate">
                Unpaid Interest
              </div>
              <div className="mt-1 text-base sm:text-xl font-semibold font-mono tabular-nums tracking-[-0.02em] text-zinc-950 dark:text-zinc-50 truncate">
                {formatCurrency(treasurerMetrics.totalUnpaidAccruedInterest, currency)}
              </div>
              <div className="mt-0.5 text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
                {formatPercent(settings.defaultMonthlyInterestRate)}/mo rate
              </div>
            </div>

            <Link
              to="/committed-shares"
              className="group block p-3.5 sm:px-5 sm:py-4 border-r border-zinc-200/80 dark:border-zinc-800 hover:bg-amber-50/40 dark:hover:bg-amber-950/20 transition-colors"
              data-testid="stat-committed-capital"
            >
              <div className="flex items-center justify-between gap-1">
                <span className="text-[11px] sm:text-xs font-medium text-zinc-500 dark:text-zinc-400 truncate">
                  Committed Shares
                </span>
                <Badge variant="amber" size="sm" className="shrink-0 text-[10px]">
                  Not On Hand
                </Badge>
              </div>
              <div className="mt-1 text-base sm:text-xl font-semibold font-mono tabular-nums tracking-[-0.02em] text-amber-700 dark:text-amber-400 truncate">
                {formatCurrency(treasurerMetrics.totalCommittedCapital, currency)}
              </div>
              <div className="mt-0.5 text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
                {treasurerMetrics.totalCommittedShares > 0
                  ? `${formatShares(treasurerMetrics.totalCommittedShares)} active`
                  : '0 active'}
                {treasurerMetrics.pendingCommittedShares > 0
                  ? `, +${formatShares(treasurerMetrics.pendingCommittedShares)} pending`
                  : ''}
              </div>
            </Link>

            <Link
              to="/loans?tab=applications"
              className="group block p-3.5 sm:px-5 sm:py-4 hover:bg-zinc-50/90 dark:hover:bg-zinc-850 transition-colors"
              data-testid="stat-pending-applications"
            >
              <div className="flex items-center justify-between gap-1">
                <span className="text-[11px] sm:text-xs font-medium text-zinc-500 dark:text-zinc-400 truncate">
                  Pending Apps
                </span>
                {treasurerMetrics.pendingAppsCount > 0 && (
                  <Badge variant="amber" size="sm" className="shrink-0 text-[10px]">
                    Review
                  </Badge>
                )}
              </div>
              <div className="mt-1 flex items-baseline justify-between gap-1">
                <span className="text-base sm:text-xl font-semibold font-mono tabular-nums tracking-[-0.02em] text-zinc-950 dark:text-zinc-50">
                  {treasurerMetrics.pendingAppsCount}
                </span>
                <span className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400 group-hover:underline">
                  Open
                </span>
              </div>
              <div className="mt-0.5 text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
                {treasurerMetrics.pendingShareReqsCount > 0
                  ? `${treasurerMetrics.pendingShareReqsCount} share req pending`
                  : 'Loan approval queue'}
              </div>
            </Link>
          </div>

          {/* Proportional Pool Allocation Strip */}
          <div className="px-4 sm:px-6 py-3 border-t border-zinc-200/80 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-850/50 space-y-2">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] sm:text-xs text-zinc-600 dark:text-zinc-400">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" aria-hidden="true" />
                <span>Cash</span>
                <span className="font-mono tabular-nums font-semibold text-zinc-900 dark:text-zinc-100">
                  {treasurerMetrics.liquidPct}%
                </span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-zinc-800 dark:bg-zinc-400 shrink-0" aria-hidden="true" />
                <span>Loaned</span>
                <span className="font-mono tabular-nums font-semibold text-zinc-900 dark:text-zinc-100">
                  {treasurerMetrics.deployedPct}%
                </span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-amber-500 shrink-0" aria-hidden="true" />
                <span>Interest Due</span>
                <span className="font-mono tabular-nums font-semibold text-zinc-900 dark:text-zinc-100">
                  {treasurerMetrics.interestPct}%
                </span>
              </span>
            </div>
            <div
              className="h-2 w-full rounded-full bg-zinc-200/80 dark:bg-zinc-800 overflow-hidden flex"
              role="img"
              aria-label={`Pool allocation: ${treasurerMetrics.liquidPct}% liquid cash, ${treasurerMetrics.deployedPct}% active principal, ${treasurerMetrics.interestPct}% unpaid interest`}
            >
              {treasurerMetrics.liquidPct > 0 && (
                <div
                  className="h-full bg-emerald-500 transition-[width] duration-300"
                  style={{ width: `${treasurerMetrics.liquidPct}%` }}
                />
              )}
              {treasurerMetrics.deployedPct > 0 && (
                <div
                  className="h-full bg-zinc-800 dark:bg-zinc-400 transition-[width] duration-300"
                  style={{ width: `${treasurerMetrics.deployedPct}%` }}
                />
              )}
              {treasurerMetrics.interestPct > 0 && (
                <div
                  className="h-full bg-amber-500 transition-[width] duration-300"
                  style={{ width: `${treasurerMetrics.interestPct}%` }}
                />
              )}
            </div>
          </div>
        </section>

        {/* Mobile Section Filter Bar (Prevents long vertical scroll on phones) */}
        <div
          className="lg:hidden grid grid-cols-4 gap-1 p-1 rounded-xl bg-zinc-200/60 dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800"
          role="tablist"
          aria-label="Filter treasurer sections"
          data-testid="treasurer-mobile-tabs"
        >
          {(
            [
              { id: 'all', label: 'All' },
              {
                id: 'approvals',
                label:
                  treasurerMetrics.totalApprovalsCount > 0
                    ? `Queue (${treasurerMetrics.totalApprovalsCount})`
                    : 'Queue',
              },
              { id: 'ledger', label: 'Ledger' },
              { id: 'notices', label: 'Notices' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={mobileSection === tab.id}
              onClick={() => setMobileSection(tab.id)}
              className={cn(
                'min-h-[38px] px-2 rounded-lg text-xs font-medium transition-colors truncate cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600',
                mobileSection === tab.id
                  ? 'bg-white dark:bg-zinc-800 text-zinc-950 dark:text-zinc-50 font-semibold shadow-2xs'
                  : 'text-zinc-600 dark:text-zinc-400'
              )}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Action Needed: Pending Share Verifications & Payment Alerts */}
        <div
          className={cn(
            'space-y-4',
            (mobileSection === 'ledger' || mobileSection === 'notices') && 'hidden lg:block'
          )}
        >
          <PendingShareRequestsPanel compact />

          <PaymentAlertsBanner
            alerts={treasurerMetrics.paymentAlerts}
            mode="treasurer"
            currency={currency}
            organizationName={settings.organizationName}
          />
        </div>

        {/* Working Panels: Pending Applications Queue + Recent Treasury Ledger */}
        <div
          className={cn(
            'grid grid-cols-1 lg:grid-cols-12 gap-5',
            mobileSection === 'notices' && 'hidden lg:grid'
          )}
        >
          <Card
            className={cn(
              'lg:col-span-5 flex flex-col',
              mobileSection === 'ledger' && 'hidden lg:flex'
            )}
          >
            <CardHeader className="flex flex-row items-start justify-between pb-4 border-b border-zinc-200/80 dark:border-zinc-800">
              <div>
                <CardTitle>Pending Applications Queue</CardTitle>
                <CardDescription>
                  Loan requests awaiting verification
                </CardDescription>
              </div>
              <Link
                to="/loans?tab=applications"
                className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:underline shrink-0 pt-0.5"
              >
                View All
              </Link>
            </CardHeader>
            <CardContent className="flex-1 pt-2">
              {treasurerMetrics.pendingAppsQueue.length === 0 ? (
                <div className="py-4">
                  <EmptyState
                    icon={<FileCheck2 className="w-5 h-5" />}
                    title="Queue is Clear"
                    description="There are currently no pending loan applications awaiting review."
                  />
                </div>
              ) : (
                <div className="divide-y divide-zinc-200/75 dark:divide-zinc-800">
                  {treasurerMetrics.pendingAppsQueue.map((app) => (
                    <div
                      key={app.id}
                      className="py-3.5 flex items-center justify-between gap-3 text-sm"
                    >
                      <div className="min-w-0">
                        <div className="font-semibold text-zinc-950 dark:text-zinc-100 truncate">
                          {app.borrowerName}
                        </div>
                        <div className="text-xs text-zinc-500 dark:text-zinc-400 truncate mt-0.5">
                          {app.purpose} ({formatDate(app.appliedDate)})
                        </div>
                      </div>

                      <div className="flex items-center gap-3 shrink-0">
                        <div className="text-right">
                          <div className="font-mono font-semibold text-zinc-950 dark:text-zinc-100 tabular-nums">
                            {formatCurrency(app.requestedAmount, currency)}
                          </div>
                          <div className="text-[11px] font-mono text-zinc-500">
                            {app.monthlyInterestRate}% / mo
                          </div>
                        </div>
                        <Link to="/loans?tab=applications">
                          <Button variant="outline" size="sm" className="rounded-xl">
                            Review
                          </Button>
                        </Link>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          <Card
            className={cn(
              'lg:col-span-7 flex flex-col',
              mobileSection === 'approvals' && 'hidden lg:flex'
            )}
          >
            <CardHeader className="flex flex-row items-start justify-between pb-4 border-b border-zinc-200/80 dark:border-zinc-800">
              <div>
                <CardTitle>Recent Treasury Ledger</CardTitle>
                <CardDescription>
                  Latest cash inflows, disbursements, and expenses
                </CardDescription>
              </div>
              <Link
                to="/shares"
                className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:underline shrink-0 pt-0.5"
              >
                Full Ledger
              </Link>
            </CardHeader>
            <CardContent className="flex-1 pt-2">
              {treasurerMetrics.recentLedgerEntries.length === 0 ? (
                <div className="py-4">
                  <EmptyState
                    icon={<Wallet className="w-5 h-5" />}
                    title="No Entries"
                    description="No treasury transactions recorded yet."
                  />
                </div>
              ) : (
                <div className="divide-y divide-zinc-200/75 dark:divide-zinc-800">
                  {treasurerMetrics.recentLedgerEntries.map((entry) => {
                    const isInflow = entry.direction === 'inflow';
                    return (
                      <div
                        key={entry.id}
                        className="py-3.5 flex items-center justify-between gap-3 text-sm"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <span
                            className={cn(
                              'w-9 h-9 rounded-full flex items-center justify-center shrink-0',
                              isInflow
                                ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-400'
                                : 'bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-400'
                            )}
                            aria-hidden="true"
                          >
                            {isInflow ? (
                              <ArrowDownLeft className="w-4 h-4" />
                            ) : (
                              <ArrowUpRight className="w-4 h-4" />
                            )}
                          </span>
                          <div className="min-w-0">
                            <div className="font-medium text-zinc-950 dark:text-zinc-100 truncate">
                              {entry.description}
                            </div>
                            <div className="text-xs text-zinc-500 dark:text-zinc-400 truncate mt-0.5">
                              {formatDate(entry.date)} — {entry.memberName || entry.recordedBy}
                            </div>
                          </div>
                        </div>

                        <div className="text-right shrink-0">
                          <span
                            className={cn(
                              'font-mono font-semibold tabular-nums text-sm',
                              isInflow
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : 'text-rose-700 dark:text-rose-400'
                            )}
                          >
                            {isInflow ? '+' : '-'}
                            {formatCurrency(entry.amount, currency)}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </CardContent>
          </Card>
        </div>

        {/* Cooperative Notice Board (Treasurer Broadcasts) */}
        <div
          className={cn(
            (mobileSection === 'approvals' || mobileSection === 'ledger') && 'hidden lg:block'
          )}
        >
          <AnnouncementsBoard mode="treasurer" />
        </div>
      </div>

      {/* Direct Action Modals — Zero Extra Page Hops on Mobile */}
      {settings.groupType === 'coop' ? (
        <CoopTransactionModal
          isOpen={isQuickCapitalOpen}
          onClose={() => setIsQuickCapitalOpen(false)}
        />
      ) : (
        <QuickCapitalModal
          isOpen={isQuickCapitalOpen}
          onClose={() => setIsQuickCapitalOpen(false)}
          onRequestEnrollMember={() => setIsEnrollOpen(true)}
        />
      )}

      <EnrollMemberModal
        isOpen={isEnrollOpen}
        onClose={() => setIsEnrollOpen(false)}
      />

      <AddFundModal
        isOpen={isPaymentOpen}
        onClose={() => setIsPaymentOpen(false)}
      />
    </div>
  );
};
