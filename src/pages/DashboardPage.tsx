import React, { useMemo } from 'react';
import { Link } from 'react-router-dom';
import {
  Wallet,
  HandCoins,
  ClipboardList,
  Percent,
  FileCheck2,
  ArrowUpRight,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useData } from '../context/DataContext';
import { calculateLoanSummary } from '../services/interestEngine';
import { getPaymentAlerts } from '../utils/paymentAlerts';
import { PaymentAlertsBanner } from '../components/loans/PaymentAlertsBanner';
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

  // ==========================================
  // Treasurer Metrics (hooks called unconditionally before role branch)
  // ==========================================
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

    return {
      netLiquidFundPool,
      activeLoansPrincipal,
      activeLoansCount: activeLoans.length,
      totalUnpaidAccruedInterest,
      pendingAppsCount: pendingApps.length,
      pendingAppsQueue: pendingApps.slice(0, 5),
      recentLedgerEntries,
      paymentAlerts: getPaymentAlerts(loans),
    };
  }, [fundEntries, loans, applications]);

  if (!isTreasurer) {
    return <MemberDashboard />;
  }

  return (
    <div className="space-y-6 sm:space-y-7" data-testid="dashboard-page">
      {/* ======================================================== */}
      {/* Page Header */}
      {/* ======================================================== */}
      <PageHeader
        title="Executive Cockpit"
        description="Real-time cooperative treasury liquidity, active lending book, and pending member requests."
        badge={
          <Badge variant="emerald" size="sm" dot className="font-semibold">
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

      {/* ======================================================== */}
      {/* TREASURER DASHBOARD */}
      {/* ======================================================== */}
      <div className="space-y-6" data-testid="treasurer-dashboard">
        {/* Featured Treasury Position Sheet (Hero Balance + Ruled 3-Col Ledger Strip) */}
        <section
          aria-label="Treasury position summary"
          className="rounded-xl border border-zinc-200 dark:border-zinc-800 overflow-hidden shadow-card bg-paper dark:bg-zinc-900"
        >
          {/* Primary Liquid Pool Hero Band */}
          <div
            data-testid="stat-fund-pool"
            className="relative bg-emerald-900 dark:bg-emerald-950 text-paper px-5 py-6 sm:px-7 sm:py-7 overflow-hidden"
          >
            <div className="absolute inset-0 ledger-grid-pattern pointer-events-none" aria-hidden="true" />
            <div className="relative z-10 flex flex-col md:flex-row md:items-end justify-between gap-6">
              <div className="space-y-1.5">
                <div className="inline-flex items-center gap-2 text-[11px] font-mono uppercase tracking-[0.12em] text-emerald-200/90">
                  <Wallet className="w-3.5 h-3.5 text-amber-300" aria-hidden="true" />
                  <span>Net Liquid Fund Pool</span>
                </div>
                <div className="text-3xl sm:text-4xl lg:text-[42px] font-mono font-semibold tabular-nums tracking-[-0.03em] text-paper leading-none pt-1">
                  {formatCurrency(treasurerMetrics.netLiquidFundPool, currency)}
                </div>
                <p className="text-xs text-emerald-100/75 pt-1">
                  Available cash balance ready for lending &amp; operations
                </p>
              </div>

              {/* Integrated Ledger Links (replaces generic detached grey bar) */}
              <div className="flex flex-wrap items-center gap-2 pt-3 md:pt-0 border-t md:border-t-0 border-paper/15">
                <Link
                  to="/loans"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium bg-paper/10 hover:bg-paper/20 text-paper border border-paper/15 transition-colors"
                >
                  <HandCoins className="w-3.5 h-3.5 text-amber-300" aria-hidden="true" />
                  <span>Manage Loans ({treasurerMetrics.activeLoansCount})</span>
                </Link>
                <Link
                  to="/members"
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-md text-xs font-medium bg-paper/10 hover:bg-paper/20 text-paper border border-paper/15 transition-colors"
                >
                  <span>Member Directory</span>
                  <ArrowUpRight className="w-3.5 h-3.5 opacity-80" aria-hidden="true" />
                </Link>
              </div>
            </div>
          </div>

          {/* Ruled 3-Column Supporting Ledger Strip */}
          <div className="grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-zinc-200/90 dark:divide-zinc-800">
            <div className="p-4 sm:p-5" data-testid="stat-active-loans-principal">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.07em] text-zinc-500 dark:text-zinc-400">
                <HandCoins className="w-3.5 h-3.5 text-zinc-400 shrink-0" aria-hidden="true" />
                <span>Active Loans Principal</span>
              </div>
              <div className="mt-2 text-2xl font-mono font-semibold tabular-nums tracking-[-0.02em] text-zinc-900 dark:text-zinc-50">
                {formatCurrency(treasurerMetrics.activeLoansPrincipal, currency)}
              </div>
              <div className="mt-1.5 text-xs text-zinc-500 dark:text-zinc-400">
                {treasurerMetrics.activeLoansCount} active loans disbursed
              </div>
            </div>

            <div className="p-4 sm:p-5" data-testid="stat-unpaid-interest">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.07em] text-zinc-500 dark:text-zinc-400">
                <Percent className="w-3.5 h-3.5 text-zinc-400 shrink-0" aria-hidden="true" />
                <span>Total Unpaid Accrued Interest</span>
              </div>
              <div className="mt-2 text-2xl font-mono font-semibold tabular-nums tracking-[-0.02em] text-zinc-900 dark:text-zinc-50">
                {formatCurrency(treasurerMetrics.totalUnpaidAccruedInterest, currency)}
              </div>
              <div className="mt-1.5 text-xs text-zinc-500 dark:text-zinc-400">
                Accruing at {formatPercent(settings.defaultMonthlyInterestRate)}/mo
              </div>
            </div>

            <Link
              to="/loans?tab=applications"
              className="group block p-4 sm:p-5 hover:bg-zinc-50/90 dark:hover:bg-zinc-800/40 transition-colors"
              data-testid="stat-pending-applications"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.07em] text-zinc-500 dark:text-zinc-400">
                  <ClipboardList className="w-3.5 h-3.5 text-zinc-400 shrink-0" aria-hidden="true" />
                  <span>Pending Loan Applications</span>
                </div>
                {treasurerMetrics.pendingAppsCount > 0 && (
                  <Badge variant="amber" size="sm">
                    Action Required
                  </Badge>
                )}
              </div>
              <div className="mt-2 flex items-baseline justify-between gap-2">
                <span className="text-2xl font-mono font-semibold tabular-nums tracking-[-0.02em] text-zinc-900 dark:text-zinc-50">
                  {treasurerMetrics.pendingAppsCount}
                </span>
                <span className="text-xs font-medium text-emerald-700 dark:text-emerald-400 group-hover:underline">
                  Open queue &rarr;
                </span>
              </div>
              <div className="mt-1.5 text-xs text-zinc-500 dark:text-zinc-400">
                Awaiting treasurer review
              </div>
            </Link>
          </div>
        </section>

        {/* Payment Alerts & Due Reminders */}
        <PaymentAlertsBanner
          alerts={treasurerMetrics.paymentAlerts}
          mode="treasurer"
          currency={currency}
        />

        {/* Two-Column Asymmetric Ledger Grid (5:7 balance on large screens) */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Column 1: Pending Applications Queue */}
          <Card className="lg:col-span-5 flex flex-col">
            <CardHeader className="flex flex-row items-start justify-between pb-4 border-b border-zinc-200/75 dark:border-zinc-800">
              <div>
                <CardTitle>Pending Applications Queue</CardTitle>
                <CardDescription>
                  Incoming loan requests waiting for verification
                </CardDescription>
              </div>
              <Link
                to="/loans?tab=applications"
                className="text-xs font-medium text-emerald-700 dark:text-emerald-400 hover:underline shrink-0 pt-1"
              >
                View All &rarr;
              </Link>
            </CardHeader>
            <CardContent className="flex-1 pt-2">
              {treasurerMetrics.pendingAppsQueue.length === 0 ? (
                <div className="py-4">
                  <EmptyState
                    icon={<FileCheck2 className="w-5 h-5 text-zinc-400" />}
                    title="Queue is Clear"
                    description="There are currently no pending loan applications awaiting review."
                  />
                </div>
              ) : (
                <div className="divide-y divide-zinc-200/70 dark:divide-zinc-800">
                  {treasurerMetrics.pendingAppsQueue.map((app) => (
                    <div
                      key={app.id}
                      className="py-3.5 flex items-center justify-between gap-3 text-sm"
                    >
                      <div className="min-w-0">
                        <div className="font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                          {app.borrowerName}
                        </div>
                        <div className="text-xs text-zinc-500 dark:text-zinc-400 truncate mt-0.5">
                          {app.purpose} &bull; {formatDate(app.appliedDate)}
                        </div>
                      </div>

                      <div className="flex items-center gap-3 shrink-0">
                        <div className="text-right">
                          <div className="font-mono font-semibold text-zinc-900 dark:text-zinc-100 tabular-nums">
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

          {/* Column 2: Recent Treasury Ledger */}
          <Card className="lg:col-span-7 flex flex-col">
            <CardHeader className="flex flex-row items-start justify-between pb-4 border-b border-zinc-200/75 dark:border-zinc-800">
              <div>
                <CardTitle>Recent Treasury Ledger</CardTitle>
                <CardDescription>
                  Latest fund inflows, disbursements, and cooperative expenses
                </CardDescription>
              </div>
              <Link
                to="/shares"
                className="text-xs font-medium text-emerald-700 dark:text-emerald-400 hover:underline shrink-0 pt-1"
              >
                Full Ledger &rarr;
              </Link>
            </CardHeader>
            <CardContent className="flex-1 pt-2">
              {treasurerMetrics.recentLedgerEntries.length === 0 ? (
                <div className="py-4">
                  <EmptyState
                    icon={<Wallet className="w-5 h-5 text-zinc-400" />}
                    title="No Entries"
                    description="No treasury transactions recorded yet."
                  />
                </div>
              ) : (
                <div className="divide-y divide-zinc-200/70 dark:divide-zinc-800">
                  {treasurerMetrics.recentLedgerEntries.map((entry) => {
                    const isInflow = entry.direction === 'inflow';
                    return (
                      <div
                        key={entry.id}
                        className="py-3.5 flex items-center justify-between gap-4 text-sm"
                      >
                        <div className="min-w-0">
                          <div className="font-medium text-zinc-900 dark:text-zinc-100 truncate flex items-center gap-2">
                            <span className="truncate">{entry.description}</span>
                            <Badge variant="zinc" size="sm" className="capitalize text-[10px] shrink-0">
                              {entry.type.replace('_', ' ')}
                            </Badge>
                          </div>
                          <div className="text-xs text-zinc-500 dark:text-zinc-400 truncate mt-0.5">
                            {formatDate(entry.date)} &middot; {entry.memberName || entry.recordedBy}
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
