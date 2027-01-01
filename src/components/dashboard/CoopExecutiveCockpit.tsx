import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Landmark,
  PiggyBank,
  HandCoins,
  AlertTriangle,
  Plus,
  ClipboardCopy,
  Check,
  CalendarDays,
  ArrowUpRight,
  ArrowDownLeft,
  Users,
  FileSpreadsheet,
} from 'lucide-react';
import { useData } from '../../context/DataContext';
import { useToast } from '../../context/ToastContext';
import { buildCoopReconciliation } from '../../services/coopAccounting';
import { calculateLoanSummary } from '../../services/interestEngine';
import { reconcileBooks } from '../../utils/reconciliation';
import { formatCurrency, formatDate, toISODateString } from '../../utils/formatters';
import { addMoney, sumMoney } from '../../utils/money';
import { PageHeader } from '../common/PageHeader';
import { Badge } from '../common/Badge';
import { Button } from '../common/Button';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '../common/Card';
import { EmptyState } from '../common/EmptyState';
import { BooksHealthBanner } from './BooksHealthBanner';
import { PendingShareRequestsPanel } from '../funds/PendingShareRequestsPanel';
import { AnnouncementsBoard } from '../common/AnnouncementsBoard';
import { CoopTransactionModal } from '../funds/CoopTransactionModal';
import { LoanApplicationModal } from '../loans/LoanApplicationModal';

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

export const CoopExecutiveCockpit: React.FC = () => {
  const { fundEntries, shareRequests = [], loans, applications, members, settings } = useData();
  const { showToast } = useToast();

  const [isCoopTxOpen, setIsCoopTxOpen] = useState(false);
  const [coopTxMode, setCoopTxMode] = useState<'share' | 'savings'>('share');
  const [isNewLoanOpen, setIsNewLoanOpen] = useState(false);
  const [copiedReport, setCopiedReport] = useState(false);

  const currency = settings.currencySymbol || '₱';
  const orgName = settings.organizationName || 'Credit Cooperative';
  const todayKey = toISODateString(new Date());

  const coopReconciliation = useMemo(
    () => buildCoopReconciliation(members, fundEntries),
    [members, fundEntries]
  );

  const metrics = useMemo(() => {
    const activeLoans = loans.filter((l) => l.status === 'active' && !l.voided);
    const paidLoans = loans.filter((l) => l.status === 'paid' && !l.voided);

    let activePrincipal = 0;
    let activeScheduledInterest = 0;
    let pastMaturityCount = 0;
    let pastMaturityBalance = 0;

    const byType = new Map<string, { count: number; balance: number }>();

    for (const loan of activeLoans) {
      const summary = calculateLoanSummary(loan);
      activePrincipal = addMoney(activePrincipal, summary.remainingPrincipal);
      activeScheduledInterest = addMoney(activeScheduledInterest, summary.unpaidInterest);

      const isPastMaturity =
        loan.interestMode === 'fixed'
          ? Boolean(loan.dueDate && loan.dueDate < todayKey)
          : summary.unpaidInterest > 0;

      if (isPastMaturity) {
        pastMaturityCount += 1;
        pastMaturityBalance = addMoney(pastMaturityBalance, summary.totalPayoffAmount);
      }

      const typeKey = (loan.loanType || 'Regular').trim().toLowerCase();
      const curr = byType.get(typeKey) || { count: 0, balance: 0 };
      curr.count += 1;
      curr.balance = addMoney(curr.balance, summary.totalPayoffAmount);
      byType.set(typeKey, curr);
    }

    const totalLoanReceivable = addMoney(activePrincipal, activeScheduledInterest);
    const totalInterestCollected = sumMoney(loans.filter((l) => !l.voided).map((l) => l.interestPaid || 0));
    const totalPrincipalCollected = sumMoney(loans.filter((l) => !l.voided).map((l) => l.principalPaid || 0));
    const pendingAppsCount = applications.filter((a) => a.status === 'pending').length;
    const pendingShareReqsCount = shareRequests.filter((r) => r.status === 'pending').length;

    const topLoanTypes = Array.from(byType.entries())
      .map(([type, data]) => ({ type, ...data }))
      .sort((a, b) => b.balance - a.balance)
      .slice(0, 6);

    const recentLedgerEntries = [...fundEntries]
      .sort((a, b) => b.date.localeCompare(a.date))
      .slice(0, 6);

    const totalMembersCount = members.filter((m) => !m.isNonMember).length;

    return {
      activeLoansCount: activeLoans.length,
      paidLoansCount: paidLoans.length,
      activePrincipal,
      activeScheduledInterest,
      totalLoanReceivable,
      pastMaturityCount,
      pastMaturityBalance,
      totalInterestCollected,
      totalPrincipalCollected,
      pendingAppsCount,
      pendingShareReqsCount,
      topLoanTypes,
      recentLedgerEntries,
      totalMembersCount,
    };
  }, [loans, applications, shareRequests, fundEntries, members, todayKey]);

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

  const handleCopyBoardReport = async () => {
    const today = formatDate(todayKey);
    const lines = [
      `=== ${orgName.toUpperCase()} ===`,
      `COOPERATIVE FINANCIAL OVERVIEW (${today})`,
      ``,
      `MEMBER EQUITY & SAVINGS`,
      `- Total Paid-Up Share Capital: ${formatCurrency(coopReconciliation.totalShareCapital, currency)}`,
      `  (Initial: ${formatCurrency(coopReconciliation.totalInitialShare, currency)} | Add'l: ${formatCurrency(coopReconciliation.totalAdditionalShare, currency)} | Subs: ${formatCurrency(coopReconciliation.totalSubsCapital, currency)} | CBU: ${formatCurrency(coopReconciliation.totalCbu, currency)})`,
      `- Net Member Savings Deposits: ${formatCurrency(coopReconciliation.totalNetSavings, currency)}`,
      `  (Deposited: ${formatCurrency(coopReconciliation.totalSavingsDeposited, currency)} | Withdrawn: ${formatCurrency(coopReconciliation.totalSavingsWithdrawn, currency)})`,
      `- Total Member Equity & Savings: ${formatCurrency(coopReconciliation.grandTotalEquity, currency)}`,
      ``,
      `LOAN PORTFOLIO (STATEMENT OF ACCOUNT)`,
      `- Active Loans: ${metrics.activeLoansCount} (${metrics.paidLoansCount} fully paid)`,
      `- Active Loan Principal: ${formatCurrency(metrics.activePrincipal, currency)}`,
      `- Active Scheduled Interest: ${formatCurrency(metrics.activeScheduledInterest, currency)}`,
      `- Total Loan Receivables: ${formatCurrency(metrics.totalLoanReceivable, currency)}`,
      `- Past-Maturity Accounts: ${metrics.pastMaturityCount} (${formatCurrency(metrics.pastMaturityBalance, currency)})`,
      `- Total Loan Interest Collected: ${formatCurrency(metrics.totalInterestCollected, currency)}`,
      `- Active Members: ${metrics.totalMembersCount}`,
    ];

    const ok = await copyText(lines.join('\n'));
    if (ok) {
      setCopiedReport(true);
      showToast('Cooperative board report copied to clipboard.', 'success');
      window.setTimeout(() => setCopiedReport(false), 2500);
    } else {
      showToast('Could not copy report automatically.', 'error');
    }
  };

  return (
    <div className="space-y-5 sm:space-y-6" data-testid="coop-executive-cockpit">
      <PageHeader
        title="Cooperative Overview"
        description="Member share capital, savings deposits, loan receivables, and payroll collections."
        badge={
          <div className="flex items-center gap-1.5">
            <Badge variant="emerald" size="sm">
              Treasurer
            </Badge>
            <Badge variant="sky" size="sm">
              Cooperative Mode
            </Badge>
          </div>
        }
        actions={
          <div className="hidden sm:flex items-center gap-2">
            <Link
              to="/payroll"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-emerald-300 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/30 hover:bg-emerald-100/70 text-xs font-semibold text-emerald-800 dark:text-emerald-300 transition-colors"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" aria-hidden="true" />
              General Payroll
            </Link>
            <Link
              to="/calendar"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-transparent hover:bg-zinc-50 dark:hover:bg-zinc-800 text-xs font-medium text-zinc-800 dark:text-zinc-200 transition-colors"
            >
              <CalendarDays className="w-3.5 h-3.5" aria-hidden="true" />
              Batch Payroll
            </Link>
            <Button
              variant="outline"
              size="sm"
              className="rounded-xl"
              onClick={handleCopyBoardReport}
              data-testid="coop-copy-board-report-btn"
              icon={
                copiedReport ? (
                  <Check className="w-3.5 h-3.5 text-emerald-600" />
                ) : (
                  <ClipboardCopy className="w-3.5 h-3.5" />
                )
              }
            >
              {copiedReport ? 'Copied' : 'Copy Board Report'}
            </Button>
            <Button
              variant="primary"
              size="sm"
              className="rounded-xl"
              onClick={() => setIsNewLoanOpen(true)}
              data-testid="coop-new-loan-btn"
              icon={<Plus className="w-3.5 h-3.5" />}
            >
              New Coop Loan
            </Button>
          </div>
        }
      />

      {/* Primary Cooperative Balance Sheet Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        <Card className="border-zinc-200/80 dark:border-zinc-800" data-testid="coop-kpi-share-capital">
          <CardContent className="p-4 space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
                Total Share Capital
              </span>
              <Landmark className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            </div>
            <p className="text-2xl font-bold font-mono tabular-nums text-zinc-950 dark:text-zinc-50">
              {formatCurrency(coopReconciliation.totalShareCapital, currency)}
            </p>
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400 font-mono tabular-nums">
              CBU {formatCurrency(coopReconciliation.totalCbu, currency)} · Subs{' '}
              {formatCurrency(coopReconciliation.totalSubsCapital, currency)}
            </p>
          </CardContent>
        </Card>

        <Card className="border-zinc-200/80 dark:border-zinc-800" data-testid="coop-kpi-net-savings">
          <CardContent className="p-4 space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
                Net Member Savings
              </span>
              <PiggyBank className="w-4 h-4 text-sky-600 dark:text-sky-400" />
            </div>
            <p className="text-2xl font-bold font-mono tabular-nums text-zinc-950 dark:text-zinc-50">
              {formatCurrency(coopReconciliation.totalNetSavings, currency)}
            </p>
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400 font-mono tabular-nums">
              Equity + Savings: {formatCurrency(coopReconciliation.grandTotalEquity, currency)}
            </p>
          </CardContent>
        </Card>

        <Card className="border-zinc-200/80 dark:border-zinc-800" data-testid="coop-kpi-loans-receivable">
          <CardContent className="p-4 space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
                Active Loans Receivable
              </span>
              <HandCoins className="w-4 h-4 text-amber-600 dark:text-amber-400" />
            </div>
            <p className="text-2xl font-bold font-mono tabular-nums text-zinc-950 dark:text-zinc-50">
              {formatCurrency(metrics.totalLoanReceivable, currency)}
            </p>
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400 font-mono tabular-nums">
              {metrics.activeLoansCount} active · Prin {formatCurrency(metrics.activePrincipal, currency)}
            </p>
          </CardContent>
        </Card>

        <Card className="border-zinc-200/80 dark:border-zinc-800" data-testid="coop-kpi-past-maturity">
          <CardContent className="p-4 space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
                Past-Maturity Loans
              </span>
              <AlertTriangle
                className={
                  metrics.pastMaturityCount > 0
                    ? 'w-4 h-4 text-rose-600 dark:text-rose-400'
                    : 'w-4 h-4 text-emerald-600 dark:text-emerald-400'
                }
              />
            </div>
            <p className="text-2xl font-bold font-mono tabular-nums text-zinc-950 dark:text-zinc-50">
              {metrics.pastMaturityCount}
            </p>
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400 font-mono tabular-nums">
              {metrics.pastMaturityCount > 0
                ? `${formatCurrency(metrics.pastMaturityBalance, currency)} past due date`
                : 'All active accounts within maturity'}
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Cooperative Quick Actions */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
        <button
          type="button"
          onClick={() => {
            setCoopTxMode('share');
            setIsCoopTxOpen(true);
          }}
          data-testid="coop-quick-share-btn"
          className="flex items-center gap-2.5 px-3.5 py-3 rounded-xl border border-zinc-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-900 hover:bg-zinc-50 dark:hover:bg-zinc-800/70 transition-colors text-left cursor-pointer"
        >
          <div className="w-8 h-8 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-400 flex items-center justify-center shrink-0">
            <Landmark className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-semibold text-zinc-900 dark:text-zinc-100 truncate">
              Record Share / CBU
            </p>
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
              Initial, Add&apos;l, Subs, CBU
            </p>
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            setCoopTxMode('savings');
            setIsCoopTxOpen(true);
          }}
          data-testid="coop-quick-savings-btn"
          className="flex items-center gap-2.5 px-3.5 py-3 rounded-xl border border-zinc-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-900 hover:bg-zinc-50 dark:hover:bg-zinc-800/70 transition-colors text-left cursor-pointer"
        >
          <div className="w-8 h-8 rounded-lg bg-sky-50 dark:bg-sky-950/50 text-sky-700 dark:text-sky-400 flex items-center justify-center shrink-0">
            <PiggyBank className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-semibold text-zinc-900 dark:text-zinc-100 truncate">
              Savings Deposit / Out
            </p>
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
              Member passbook cash
            </p>
          </div>
        </button>

        <button
          type="button"
          onClick={() => setIsNewLoanOpen(true)}
          data-testid="coop-quick-loan-btn"
          className="flex items-center gap-2.5 px-3.5 py-3 rounded-xl border border-zinc-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-900 hover:bg-zinc-50 dark:hover:bg-zinc-800/70 transition-colors text-left cursor-pointer"
        >
          <div className="w-8 h-8 rounded-lg bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-400 flex items-center justify-center shrink-0">
            <HandCoins className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-semibold text-zinc-900 dark:text-zinc-100 truncate">
              New Coop Loan
            </p>
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
              Fixed schedule + due date
            </p>
          </div>
        </button>

        <Link
          to="/loans"
          className="flex items-center gap-2.5 px-3.5 py-3 rounded-xl border border-zinc-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-900 hover:bg-zinc-50 dark:hover:bg-zinc-800/70 transition-colors text-left"
        >
          <div className="w-8 h-8 rounded-lg bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300 flex items-center justify-center shrink-0">
            <FileSpreadsheet className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-semibold text-zinc-900 dark:text-zinc-100 truncate">
              Statement of Account
            </p>
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
              {metrics.activeLoansCount} active loans
            </p>
          </div>
        </Link>
      </div>

      {/* Books Health & Pending Share Verifications */}
      <BooksHealthBanner result={booksHealth} currency={currency} />
      {metrics.pendingShareReqsCount > 0 && <PendingShareRequestsPanel />}

      {/* Portfolio Breakdown + Recent Ledger */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card className="border-zinc-200/80 dark:border-zinc-800">
          <CardHeader className="pb-2">
            <div className="flex items-center justify-between gap-2">
              <div>
                <CardTitle className="text-sm">Active Loan Portfolio by Product</CardTitle>
                <CardDescription>
                  Total Principal {formatCurrency(metrics.activePrincipal, currency)} + Scheduled Interest{' '}
                  {formatCurrency(metrics.activeScheduledInterest, currency)}
                </CardDescription>
              </div>
              <Link
                to="/loans"
                className="text-xs font-medium text-emerald-700 dark:text-emerald-400 hover:underline"
              >
                Open SOA →
              </Link>
            </div>
          </CardHeader>
          <CardContent>
            {metrics.topLoanTypes.length === 0 ? (
              <EmptyState
                icon={<HandCoins className="w-6 h-6" />}
                title="No active cooperative loans"
                description="Register a cooperative loan to track balances and maturity dates."
              />
            ) : (
              <div className="divide-y divide-zinc-200/70 dark:divide-zinc-800/80">
                {metrics.topLoanTypes.map((row) => (
                  <div key={row.type} className="py-2.5 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="text-xs font-semibold capitalize text-zinc-900 dark:text-zinc-100 truncate">
                        {row.type}
                      </span>
                      <Badge variant="zinc" size="sm">
                        {row.count}
                      </Badge>
                    </div>
                    <span className="text-xs font-mono tabular-nums font-semibold text-zinc-900 dark:text-zinc-100">
                      {formatCurrency(row.balance, currency)}
                    </span>
                  </div>
                ))}
              </div>
            )}
            <div className="mt-3 pt-3 border-t border-zinc-200/70 dark:border-zinc-800 flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-500 dark:text-zinc-400">
              <span className="inline-flex items-center gap-1.5">
                <Users className="w-3.5 h-3.5" />
                {metrics.totalMembersCount} enrolled members
              </span>
              <span className="font-mono tabular-nums">
                Interest Collected: <strong className="text-emerald-700 dark:text-emerald-400">{formatCurrency(metrics.totalInterestCollected, currency)}</strong>
              </span>
            </div>
          </CardContent>
        </Card>

        <Card className="border-zinc-200/80 dark:border-zinc-800">
          <CardHeader className="pb-2">
            <div className="flex items-center justify-between gap-2">
              <div>
                <CardTitle className="text-sm">Recent Cooperative Entries</CardTitle>
                <CardDescription>Latest share capital, savings, and loan transactions</CardDescription>
              </div>
              <Link
                to="/shares"
                className="text-xs font-medium text-emerald-700 dark:text-emerald-400 hover:underline"
              >
                Full Ledger →
              </Link>
            </div>
          </CardHeader>
          <CardContent>
            {metrics.recentLedgerEntries.length === 0 ? (
              <EmptyState
                icon={<Landmark className="w-6 h-6" />}
                title="No ledger entries yet"
                description="Record share capital, savings deposits, or loan amortizations to populate the ledger."
              />
            ) : (
              <div className="divide-y divide-zinc-200/70 dark:divide-zinc-800/80">
                {metrics.recentLedgerEntries.map((entry) => {
                  const isInflow = entry.direction === 'inflow';
                  return (
                    <div key={entry.id} className="py-2.5 flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div
                          className={
                            isInflow
                              ? 'w-7 h-7 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 flex items-center justify-center shrink-0'
                              : 'w-7 h-7 rounded-lg bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-400 flex items-center justify-center shrink-0'
                          }
                        >
                          {isInflow ? (
                            <ArrowDownLeft className="w-3.5 h-3.5" />
                          ) : (
                            <ArrowUpRight className="w-3.5 h-3.5" />
                          )}
                        </div>
                        <div className="min-w-0">
                          <p className="text-xs font-medium text-zinc-900 dark:text-zinc-100 truncate">
                            {entry.memberName || entry.description}
                          </p>
                          <p className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
                            {formatDate(entry.date)} · {entry.description}
                          </p>
                        </div>
                      </div>
                      <span
                        className={
                          isInflow
                            ? 'text-xs font-mono tabular-nums font-semibold text-emerald-700 dark:text-emerald-400 shrink-0'
                            : 'text-xs font-mono tabular-nums font-semibold text-rose-700 dark:text-rose-400 shrink-0'
                        }
                      >
                        {isInflow ? '+' : '−'}
                        {formatCurrency(entry.amount, currency)}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Notices */}
      <AnnouncementsBoard mode="treasurer" />

      {/* Modals */}
      <CoopTransactionModal
        isOpen={isCoopTxOpen}
        onClose={() => setIsCoopTxOpen(false)}
        defaultCategory={coopTxMode === 'savings' ? 'coop_savings_deposit' : 'coop_additional_share'}
      />
      <LoanApplicationModal
        isOpen={isNewLoanOpen}
        onClose={() => setIsNewLoanOpen(false)}
        defaultDisburseNow
      />
    </div>
  );
};
