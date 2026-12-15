import React, { useMemo } from 'react';
import { Link } from 'react-router-dom';
import {
  Wallet,
  HandCoins,
  ClipboardList,
  FileCheck2,
  ArrowUpRight,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useData } from '../context/DataContext';
import { calculateLoanSummary } from '../services/interestEngine';
import { getPaymentAlerts } from '../utils/paymentAlerts';
import { PaymentAlertsBanner } from '../components/loans/PaymentAlertsBanner';
import { PendingShareRequestsPanel } from '../components/funds/PendingShareRequestsPanel';
import {
  formatCurrency,
  formatDate,
  formatPercent,
} from '../utils/formatters';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '../components/common/Card';
import { Button } from '../components/common/Button';
import { Badge } from '../components/common/Badge';
import { EmptyState } from '../components/common/EmptyState';
import { PageHeader } from '../components/common/PageHeader';
import { MemberDashboard } from '../components/dashboard/MemberDashboard';
import { cn } from '../utils/cn';

export const DashboardPage: React.FC = () => {
  const { isTreasurer } = useAuth();
  const { fundEntries, loans, applications, settings } = useData();

  const currency = settings.currencySymbol || '₱';

  const treasurerMetrics = useMemo(() => {
    const totalInflows = fundEntries
      .filter((e) => e.direction === 'inflow')
      .reduce((sum, e) => sum + e.amount, 0);

    const totalOutflows = fundEntries
      .filter((e) => e.direction === 'outflow')
      .reduce((sum, e) => sum + e.amount, 0);

    const netLiquidFundPool = totalInflows - totalOutflows;

    const activeLoans = loans.filter((l) => l.status === 'active');
    const activeLoansPrincipal = activeLoans.reduce(
      (sum, l) => sum + Math.max(0, l.principalAmount - (l.principalPaid || 0)),
      0
    );

    const totalUnpaidAccruedInterest = activeLoans.reduce((sum, l) => {
      const summary = calculateLoanSummary(l);
      return sum + summary.unpaidInterest;
    }, 0);

    const pendingApps = applications.filter((a) => a.status === 'pending');

    const recentLedgerEntries = [...fundEntries]
      .sort((a, b) => b.date.localeCompare(a.date))
      .slice(0, 5);

    const liquidPositive = Math.max(0, netLiquidFundPool);
    const totalAssets = liquidPositive + activeLoansPrincipal + totalUnpaidAccruedInterest;
    const liquidPct = totalAssets > 0 ? Math.round((liquidPositive / totalAssets) * 100) : 0;
    const deployedPct = totalAssets > 0 ? Math.round((activeLoansPrincipal / totalAssets) * 100) : 0;
    const interestPct = totalAssets > 0 ? Math.max(0, 100 - liquidPct - deployedPct) : 0;

    return {
      netLiquidFundPool,
      activeLoansPrincipal,
      activeLoansCount: activeLoans.length,
      totalUnpaidAccruedInterest,
      pendingAppsCount: pendingApps.length,
      pendingAppsQueue: pendingApps.slice(0, 5),
      recentLedgerEntries,
      paymentAlerts: getPaymentAlerts(loans),
      liquidPct,
      deployedPct,
      interestPct,
      totalAssets,
    };
  }, [fundEntries, loans, applications]);

  if (!isTreasurer) {
    return <MemberDashboard />;
  }

  return (
    <div className="space-y-6" data-testid="dashboard-page">
      <PageHeader
        title="Executive Cockpit"
        description="Real-time cooperative liquidity, active lending portfolio, and approval queue."
        badge={
          <Badge variant="emerald" size="sm" dot>
            Treasurer
          </Badge>
        }
        actions={
          <>
            <Link to="/shares">
              <Button variant="outline" size="sm" icon={<Wallet className="w-3.5 h-3.5" />}>
                Manage Funds
              </Button>
            </Link>
            <Link to="/loans?tab=applications">
              <Button variant="primary" size="sm" icon={<ClipboardList className="w-3.5 h-3.5" />}>
                Review Applications
              </Button>
            </Link>
          </>
        }
      />

      <div className="space-y-6" data-testid="treasurer-dashboard">
        {/* Flat Horizontal Accounting Strip + Proportional Pool Allocation Bar */}
        <section
          aria-label="Treasury summary"
          className="rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 overflow-hidden"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-zinc-200 dark:divide-zinc-800">
            <div className="p-4 sm:p-5" data-testid="stat-fund-pool">
              <div className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
                Net Liquid Fund Pool
              </div>
              <div
                className={cn(
                  'mt-1.5 text-2xl font-semibold font-mono tabular-nums tracking-[-0.02em]',
                  treasurerMetrics.netLiquidFundPool >= 0
                    ? 'text-zinc-950 dark:text-zinc-50'
                    : 'text-rose-700 dark:text-rose-400'
                )}
              >
                {formatCurrency(treasurerMetrics.netLiquidFundPool, currency)}
              </div>
              <div className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                Available cash balance
              </div>
            </div>

            <div className="p-4 sm:p-5" data-testid="stat-active-loans-principal">
              <div className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
                Active Loans Principal
              </div>
              <div className="mt-1.5 text-2xl font-semibold font-mono tabular-nums tracking-[-0.02em] text-zinc-950 dark:text-zinc-50">
                {formatCurrency(treasurerMetrics.activeLoansPrincipal, currency)}
              </div>
              <div className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                {treasurerMetrics.activeLoansCount} active loans disbursed
              </div>
            </div>

            <div className="p-4 sm:p-5" data-testid="stat-unpaid-interest">
              <div className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
                Total Unpaid Accrued Interest
              </div>
              <div className="mt-1.5 text-2xl font-semibold font-mono tabular-nums tracking-[-0.02em] text-zinc-950 dark:text-zinc-50">
                {formatCurrency(treasurerMetrics.totalUnpaidAccruedInterest, currency)}
              </div>
              <div className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                Accruing at {formatPercent(settings.defaultMonthlyInterestRate)}/mo
              </div>
            </div>

            <Link
              to="/loans?tab=applications"
              className="group block p-4 sm:p-5 hover:bg-zinc-50 dark:hover:bg-zinc-850 transition-colors"
              data-testid="stat-pending-applications"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
                  Pending Loan Applications
                </span>
                {treasurerMetrics.pendingAppsCount > 0 && (
                  <Badge variant="amber" size="sm">
                    Action Required
                  </Badge>
                )}
              </div>
              <div className="mt-1.5 flex items-baseline justify-between gap-2">
                <span className="text-2xl font-semibold font-mono tabular-nums tracking-[-0.02em] text-zinc-950 dark:text-zinc-50">
                  {treasurerMetrics.pendingAppsCount}
                </span>
                <span className="text-xs font-medium text-emerald-700 dark:text-emerald-400 group-hover:underline">
                  Review &rarr;
                </span>
              </div>
              <div className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                Awaiting treasurer review
              </div>
            </Link>
          </div>

          {/* Operate Signature Move: Proportional Pool Allocation Strip */}
          <div className="px-4 sm:px-5 py-3 border-t border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-850/60 flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="flex-1 min-w-0 space-y-1.5">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-zinc-600 dark:text-zinc-400">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-sm bg-emerald-600 shrink-0" aria-hidden="true" />
                  <span>Liquid Cash</span>
                  <span className="font-mono tabular-nums font-medium text-zinc-900 dark:text-zinc-100">
                    {treasurerMetrics.liquidPct}%
                  </span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-sm bg-zinc-700 dark:bg-zinc-400 shrink-0" aria-hidden="true" />
                  <span>Active Principal</span>
                  <span className="font-mono tabular-nums font-medium text-zinc-900 dark:text-zinc-100">
                    {treasurerMetrics.deployedPct}%
                  </span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-sm bg-amber-500 shrink-0" aria-hidden="true" />
                  <span>Unpaid Interest</span>
                  <span className="font-mono tabular-nums font-medium text-zinc-900 dark:text-zinc-100">
                    {treasurerMetrics.interestPct}%
                  </span>
                </span>
              </div>
              <div
                className="h-1.5 w-full rounded-full bg-zinc-200 dark:bg-zinc-800 overflow-hidden flex"
                role="img"
                aria-label={`Pool allocation: ${treasurerMetrics.liquidPct}% liquid cash, ${treasurerMetrics.deployedPct}% active principal, ${treasurerMetrics.interestPct}% unpaid interest`}
              >
                {treasurerMetrics.liquidPct > 0 && (
                  <div
                    className="h-full bg-emerald-600 transition-all duration-300"
                    style={{ width: `${treasurerMetrics.liquidPct}%` }}
                  />
                )}
                {treasurerMetrics.deployedPct > 0 && (
                  <div
                    className="h-full bg-zinc-700 dark:bg-zinc-400 transition-all duration-300"
                    style={{ width: `${treasurerMetrics.deployedPct}%` }}
                  />
                )}
                {treasurerMetrics.interestPct > 0 && (
                  <div
                    className="h-full bg-amber-500 transition-all duration-300"
                    style={{ width: `${treasurerMetrics.interestPct}%` }}
                  />
                )}
              </div>
            </div>

            <div className="flex items-center gap-3 text-xs shrink-0">
              <Link
                to="/loans"
                className="inline-flex items-center gap-1 font-medium text-zinc-700 hover:text-zinc-950 dark:text-zinc-300 dark:hover:text-zinc-50"
              >
                <HandCoins className="w-3.5 h-3.5 text-zinc-400" aria-hidden="true" />
                <span>Manage Loans ({treasurerMetrics.activeLoansCount})</span>
              </Link>
              <span className="text-zinc-300 dark:text-zinc-700" aria-hidden="true">|</span>
              <Link
                to="/members"
                className="inline-flex items-center gap-0.5 font-medium text-emerald-700 hover:text-emerald-800 dark:text-emerald-400"
              >
                <span>Member Directory</span>
                <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
              </Link>
            </div>
          </div>
        </section>

        {/* Pending Member Share Payment Verifications (Treasurer Notification) */}
        <PendingShareRequestsPanel compact />

        {/* Payment Alerts & Due Reminders */}
        <PaymentAlertsBanner
          alerts={treasurerMetrics.paymentAlerts}
          mode="treasurer"
          currency={currency}
        />

        {/* Working Panels: Pending Queue + Recent Ledger */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <Card className="lg:col-span-5 flex flex-col">
            <CardHeader className="flex flex-row items-start justify-between pb-3.5 border-b border-zinc-200 dark:border-zinc-800">
              <div>
                <CardTitle>Pending Applications Queue</CardTitle>
                <CardDescription>
                  Incoming loan requests waiting for verification
                </CardDescription>
              </div>
              <Link
                to="/loans?tab=applications"
                className="text-xs font-medium text-emerald-700 dark:text-emerald-400 hover:underline shrink-0 pt-0.5"
              >
                View All &rarr;
              </Link>
            </CardHeader>
            <CardContent className="flex-1 pt-1">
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
                      className="py-3 flex items-center justify-between gap-3 text-sm"
                    >
                      <div className="min-w-0">
                        <div className="font-semibold text-zinc-950 dark:text-zinc-100 truncate">
                          {app.borrowerName}
                        </div>
                        <div className="text-xs text-zinc-500 dark:text-zinc-400 truncate mt-0.5">
                          {app.purpose} · {formatDate(app.appliedDate)}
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
                          <Button variant="outline" size="sm">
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

          <Card className="lg:col-span-7 flex flex-col">
            <CardHeader className="flex flex-row items-start justify-between pb-3.5 border-b border-zinc-200 dark:border-zinc-800">
              <div>
                <CardTitle>Recent Treasury Ledger</CardTitle>
                <CardDescription>
                  Latest fund inflows, disbursements, and expenses
                </CardDescription>
              </div>
              <Link
                to="/shares"
                className="text-xs font-medium text-emerald-700 dark:text-emerald-400 hover:underline shrink-0 pt-0.5"
              >
                Full Ledger &rarr;
              </Link>
            </CardHeader>
            <CardContent className="flex-1 pt-1">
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
                        className="py-3 flex items-center justify-between gap-4 text-sm"
                      >
                        <div className="min-w-0">
                          <div className="font-medium text-zinc-950 dark:text-zinc-100 truncate flex items-center gap-2">
                            <span className="truncate">{entry.description}</span>
                            <Badge variant="zinc" size="sm" className="capitalize text-[10px] shrink-0">
                              {entry.type.replace('_', ' ')}
                            </Badge>
                          </div>
                          <div className="text-xs text-zinc-500 dark:text-zinc-400 truncate mt-0.5">
                            {formatDate(entry.date)} · {entry.memberName || entry.recordedBy}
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
      </div>
    </div>
  );
};
