import React, { useContext, useState } from 'react';
import { Link, useInRouterContext } from 'react-router-dom';
import { Wallet, PiggyBank, HandCoins, Receipt, CalendarClock, ArrowRight, ChevronDown, ChevronUp } from 'lucide-react';
import { DataContext } from '../../context/DataContext';
import { StatCard } from '../common/StatCard';
import { Badge } from '../common/Badge';
import { ProgressBar } from '../common/ProgressBar';
import {
  formatCurrency,
  DEFAULT_SHARE_VALUE,
  calculateShares,
  formatShares,
} from '../../utils/formatters';
import { isShareInterestEntry } from '../../services/shareInterestEngine';
import { buildCoopReconciliation } from '../../services/coopAccounting';
import type { FundEntry, Loan, UserProfile } from '../../types';
import { cn } from '../../utils/cn';

export interface FundSummaryStatsProps {
  fundEntries?: FundEntry[];
  loans?: Loan[];
  members?: UserProfile[];
  className?: string;
}

export const FundSummaryStats: React.FC<FundSummaryStatsProps> = ({
  fundEntries: propFundEntries,
  loans: propLoans,
  members: propMembers,
  className,
}) => {
  const data = useContext(DataContext);
  const inRouter = useInRouterContext();
  const [showReconciliation, setShowReconciliation] = useState(false);

  const entries: FundEntry[] = propFundEntries ?? data?.fundEntries ?? [];
  const loans: Loan[] = propLoans ?? data?.loans ?? [];
  const members: UserProfile[] = propMembers ?? data?.members ?? [];

  // Inflows & Outflows
  const totalInflows = entries
    .filter((e) => e.direction === 'inflow')
    .reduce((sum, e) => sum + e.amount, 0);

  const totalOutflows = entries
    .filter((e) => e.direction === 'outflow')
    .reduce((sum, e) => sum + e.amount, 0);

  // Net Liquid Fund Pool: totalInflows - totalOutflows (available cash to lend)
  const netLiquidPool = totalInflows - totalOutflows;

  const shareValue = data?.settings?.shareValue || DEFAULT_SHARE_VALUE;
  const currency = data?.settings?.currencySymbol || '₱';
  const isCoop = data?.settings?.groupType === 'coop';
  const coopSummary = isCoop ? buildCoopReconciliation(members, entries) : null;

  // Member Capital Contributed: sum of 'contribution' entries
  const contributionEntries = entries.filter((e) => e.type === 'contribution');
  const memberCapitalContributed = contributionEntries.reduce((sum, e) => sum + e.amount, 0);
  const totalShares = contributionEntries.reduce(
    (sum, e) => sum + (e.sharesCount ?? calculateShares(e.amount, shareValue)),
    0
  );

  // Active Capital Loaned: sum of active loans principal remaining
  const activeLoans = loans.filter((l) => l.status === 'active');
  const activeCapitalLoaned = activeLoans.reduce((sum, l) => {
    const remaining = Math.max(0, l.principalAmount - (l.principalPaid || 0));
    return sum + remaining;
  }, 0);

  // Total Repayments Collected: sum of principal + interest repaid
  const repaymentsFromFunds = entries
    .filter((e) => e.type === 'loan_repayment')
    .reduce((sum, e) => sum + e.amount, 0);
  const repaymentsFromLoans = loans.reduce(
    (sum, l) => sum + (l.principalPaid || 0) + (l.interestPaid || 0),
    0
  );
  const totalRepayments = repaymentsFromFunds > 0 ? repaymentsFromFunds : repaymentsFromLoans;
  const shareInterestInflows = entries
    .filter(isShareInterestEntry)
    .reduce((sum, e) => sum + e.amount, 0);
  const otherDepositsInflows = entries
    .filter(
      (e) =>
        e.direction === 'inflow' &&
        e.type !== 'contribution' &&
        e.type !== 'loan_repayment' &&
        !isShareInterestEntry(e)
    )
    .reduce((sum, e) => sum + e.amount, 0);
  const loanDisbursementsOutflow = entries
    .filter((e) => e.type === 'loan_disbursement' && e.direction === 'outflow')
    .reduce((sum, e) => sum + e.amount, 0);
  const otherOutflows = Math.max(0, totalOutflows - loanDisbursementsOutflow);

  const totalPoolCapital = Math.max(netLiquidPool + activeCapitalLoaned, memberCapitalContributed, 1);

  // Committed Share Capital (Unpaid Receivable — explicitly excluded from Cash On Hand)
  const monthlyRate = data?.settings?.defaultMonthlyInterestRate ?? 10.0;
  const committedMembers = members.filter((m) => (m.committedShares || 0) > 0);
  const totalCommittedShares =
    Math.round(committedMembers.reduce((sum, m) => sum + (m.committedShares || 0), 0) * 100) / 100;
  const totalCommittedCapital =
    Math.round(
      committedMembers.reduce(
        (sum, m) => sum + (m.committedCapital || (m.committedShares || 0) * shareValue),
        0
      ) * 100
    ) / 100;
  const monthlyCommittedInterest =
    Math.round(totalCommittedCapital * (monthlyRate / 100) * 100) / 100;

  return (
    <div className={cn('space-y-4', className)} data-testid="fund-summary-stats">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard
          title="Net Liquid Fund Pool"
          value={formatCurrency(netLiquidPool, currency)}
          subtitle="Cash on hand (excludes committed)"
          change={netLiquidPool >= 0 ? 'Healthy Liquidity' : 'Pool Deficit'}
          changeType={netLiquidPool >= 0 ? 'positive' : 'negative'}
          icon={<Wallet className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />}
        />

        <StatCard
          title="Member Capital Contributed"
          value={formatCurrency(memberCapitalContributed, currency)}
          subtitle={`${formatShares(totalShares)} (${formatCurrency(shareValue, currency)}/share)`}
          icon={<PiggyBank className="w-4 h-4 text-blue-600 dark:text-blue-400" />}
        />

        <StatCard
          title="Active Capital Loaned"
          value={formatCurrency(activeCapitalLoaned, currency)}
          subtitle={`${activeLoans.length} active loan${activeLoans.length === 1 ? '' : 's'}`}
          icon={<HandCoins className="w-4 h-4 text-amber-600 dark:text-amber-400" />}
        />

        <StatCard
          title="Total Repayments Collected"
          value={formatCurrency(totalRepayments, currency)}
          subtitle="Principal + interest collected"
          icon={<Receipt className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />}
        />
      </div>

      {/* Cooperative Capital Share & Savings Breakdown OR Huluga Committed Share Strip */}
      {isCoop && coopSummary ? (
        <div
          data-testid="coop-capital-savings-card"
          className="rounded-xl border border-sky-200/80 dark:border-sky-900/60 bg-sky-50/40 dark:bg-sky-950/20 p-4 space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="text-sm font-semibold text-zinc-950 dark:text-zinc-100">
                Cooperative Share Capital &amp; Member Savings
              </span>
              <Badge variant="sky" size="sm">
                Coop Mode
              </Badge>
            </div>
            <div className="text-xs font-mono tabular-nums font-bold text-emerald-800 dark:text-emerald-300">
              Total Equity &amp; Savings: {formatCurrency(coopSummary.grandTotalEquity, currency)}
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2 text-xs">
            <div className="rounded-lg bg-white/80 dark:bg-zinc-900/70 border border-zinc-200/70 dark:border-zinc-800 p-2.5">
              <span className="text-[10px] text-zinc-500 block">Initial / Prior Share</span>
              <span className="font-mono font-semibold text-zinc-900 dark:text-zinc-100 tabular-nums">
                {formatCurrency(coopSummary.totalInitialShare, currency)}
              </span>
            </div>
            <div className="rounded-lg bg-white/80 dark:bg-zinc-900/70 border border-zinc-200/70 dark:border-zinc-800 p-2.5">
              <span className="text-[10px] text-zinc-500 block">Additional Share</span>
              <span className="font-mono font-semibold text-zinc-900 dark:text-zinc-100 tabular-nums">
                {formatCurrency(coopSummary.totalAdditionalShare, currency)}
              </span>
            </div>
            <div className="rounded-lg bg-white/80 dark:bg-zinc-900/70 border border-zinc-200/70 dark:border-zinc-800 p-2.5">
              <span className="text-[10px] text-zinc-500 block">Subs Capital</span>
              <span className="font-mono font-semibold text-zinc-900 dark:text-zinc-100 tabular-nums">
                {formatCurrency(coopSummary.totalSubsCapital, currency)}
              </span>
            </div>
            <div className="rounded-lg bg-white/80 dark:bg-zinc-900/70 border border-zinc-200/70 dark:border-zinc-800 p-2.5">
              <span className="text-[10px] text-zinc-500 block">CBU</span>
              <span className="font-mono font-semibold text-zinc-900 dark:text-zinc-100 tabular-nums">
                {formatCurrency(coopSummary.totalCbu, currency)}
              </span>
            </div>
            <div className="rounded-lg bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200/70 dark:border-emerald-900/60 p-2.5">
              <span className="text-[10px] text-emerald-800 dark:text-emerald-300 block">Total Share Capital</span>
              <span className="font-mono font-bold text-emerald-800 dark:text-emerald-300 tabular-nums">
                {formatCurrency(coopSummary.totalShareCapital, currency)}
              </span>
            </div>
            <div className="rounded-lg bg-white/80 dark:bg-zinc-900/70 border border-zinc-200/70 dark:border-zinc-800 p-2.5">
              <span className="text-[10px] text-zinc-500 block">Savings / Wdrawn</span>
              <span className="font-mono font-semibold text-zinc-900 dark:text-zinc-100 tabular-nums">
                {formatCurrency(coopSummary.totalSavingsDeposited, currency)} / −{formatCurrency(coopSummary.totalSavingsWithdrawn, currency)}
              </span>
            </div>
            <div className="rounded-lg bg-sky-50/80 dark:bg-sky-950/30 border border-sky-200/80 dark:border-sky-900/60 p-2.5">
              <span className="text-[10px] text-sky-800 dark:text-sky-300 block">Net Member Savings</span>
              <span
                data-testid="coop-net-savings-value"
                className="font-mono font-bold text-sky-800 dark:text-sky-300 tabular-nums"
              >
                {formatCurrency(coopSummary.totalNetSavings, currency)}
              </span>
            </div>
          </div>
        </div>
      ) : (
        <div
          data-testid="committed-capital-accounting-card"
          className="rounded-xl border border-amber-200/80 dark:border-amber-900/60 bg-amber-50/40 dark:bg-amber-950/20 p-4 flex flex-col md:flex-row md:items-center justify-between gap-4"
        >
          <div className="flex items-start gap-3 min-w-0">
            <span className="w-9 h-9 rounded-full bg-amber-100 dark:bg-amber-950/70 text-amber-700 dark:text-amber-400 flex items-center justify-center shrink-0">
              <CalendarClock className="w-4 h-4" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-semibold text-zinc-950 dark:text-zinc-100">
                  Committed Share Capital (Unpaid Receivable)
                </span>
                <Badge variant="amber" size="sm">
                  Not Cash On Hand
                </Badge>
              </div>
              <p className="text-xs text-zinc-600 dark:text-zinc-400 mt-0.5">
                Unpaid share commitments are excluded from Net Liquid Cash until settled into paid-up capital.{' '}
                {inRouter && (
                  <Link
                    to="/committed-shares"
                    className="inline-flex items-center gap-0.5 font-semibold text-amber-800 dark:text-amber-300 hover:underline"
                  >
                    Open Committed Shares
                    <ArrowRight className="w-3 h-3" aria-hidden="true" />
                  </Link>
                )}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-5 shrink-0 border-t md:border-t-0 md:border-l border-amber-200/70 dark:border-amber-900/50 pt-3 md:pt-0 md:pl-5 text-xs">
            <div>
              <div className="text-zinc-500 dark:text-zinc-400">Committed (Unpaid)</div>
              <div
                data-testid="committed-capital-total-value"
                className="font-mono font-bold text-amber-700 dark:text-amber-400 tabular-nums text-sm mt-0.5"
              >
                {formatCurrency(totalCommittedCapital, currency)}
              </div>
              <div className="text-[11px] text-zinc-500 dark:text-zinc-400 font-mono">
                {formatShares(totalCommittedShares)} · {committedMembers.length} member{committedMembers.length === 1 ? '' : 's'}
              </div>
            </div>
            <div>
              <div className="text-zinc-500 dark:text-zinc-400">Monthly Interest ({monthlyRate}%)</div>
              <div className="font-mono font-semibold text-zinc-900 dark:text-zinc-100 tabular-nums text-sm mt-0.5">
                {formatCurrency(monthlyCommittedInterest, currency)}/mo
              </div>
              <div className="text-[11px] text-zinc-500 dark:text-zinc-400">
                Until settled to paid
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Fund Utilization & Collapsible Cash Reconciliation */}
      <div className="p-3.5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 shadow-subtle space-y-3">
        <ProgressBar
          label="Fund Pool Utilization (Active Loans vs Total Pool)"
          value={activeCapitalLoaned}
          max={totalPoolCapital}
          valueLabel={`${formatCurrency(activeCapitalLoaned, currency)} deployed`}
          showPercentage
          variant="indigo"
          size="md"
        />

        <div className="pt-2 border-t border-zinc-100 dark:border-zinc-800">
          <button
            type="button"
            onClick={() => setShowReconciliation((prev) => !prev)}
            data-testid="cash-reconciliation-toggle"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-600 hover:text-zinc-950 dark:text-zinc-400 dark:hover:text-zinc-100 transition-colors cursor-pointer"
          >
            {showReconciliation ? (
              <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
            )}
            <span>How Net Liquid Cash On Hand is calculated</span>
          </button>

          {showReconciliation && (
            <div
              data-testid="cash-reconciliation-panel"
              className="mt-2.5 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 text-xs"
            >
              <div className="rounded-lg bg-zinc-50 dark:bg-zinc-850 border border-zinc-200/70 dark:border-zinc-800 p-2.5">
                <span className="text-[10px] text-zinc-500 block">+ Paid Shares</span>
                <span className="font-mono font-semibold text-emerald-700 dark:text-emerald-400">
                  {formatCurrency(memberCapitalContributed, currency)}
                </span>
              </div>
              <div className="rounded-lg bg-zinc-50 dark:bg-zinc-850 border border-zinc-200/70 dark:border-zinc-800 p-2.5">
                <span className="text-[10px] text-zinc-500 block">+ Share Interest</span>
                <span className="font-mono font-semibold text-emerald-700 dark:text-emerald-400">
                  {formatCurrency(shareInterestInflows + otherDepositsInflows, currency)}
                </span>
              </div>
              <div className="rounded-lg bg-zinc-50 dark:bg-zinc-850 border border-zinc-200/70 dark:border-zinc-800 p-2.5">
                <span className="text-[10px] text-zinc-500 block">+ Loan Repayments</span>
                <span className="font-mono font-semibold text-emerald-700 dark:text-emerald-400">
                  {formatCurrency(repaymentsFromFunds, currency)}
                </span>
              </div>
              <div className="rounded-lg bg-zinc-50 dark:bg-zinc-850 border border-zinc-200/70 dark:border-zinc-800 p-2.5">
                <span className="text-[10px] text-zinc-500 block">− Loans Disbursed</span>
                <span className="font-mono font-semibold text-rose-700 dark:text-rose-400">
                  {formatCurrency(loanDisbursementsOutflow, currency)}
                </span>
              </div>
              <div className="rounded-lg bg-zinc-50 dark:bg-zinc-850 border border-zinc-200/70 dark:border-zinc-800 p-2.5">
                <span className="text-[10px] text-zinc-500 block">− Expenses &amp; Adj.</span>
                <span className="font-mono font-semibold text-rose-700 dark:text-rose-400">
                  {formatCurrency(otherOutflows, currency)}
                </span>
              </div>
              <div className="rounded-lg bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200/80 dark:border-emerald-900/60 p-2.5">
                <span className="text-[10px] font-medium text-emerald-800 dark:text-emerald-300 block">
                  = Net Cash On Hand
                </span>
                <span className="font-mono font-bold text-emerald-800 dark:text-emerald-300">
                  {formatCurrency(netLiquidPool, currency)}
                </span>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
