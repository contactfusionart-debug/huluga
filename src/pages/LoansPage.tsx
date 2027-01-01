import React, { useState, useMemo, useEffect } from 'react';
import {
  HandCoins,
  Plus,
  Search,
  Coins,
  Percent,
  CheckCircle2,
  Wallet,
  Eye,
  EyeOff,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useData } from '../context/DataContext';
import { Button } from '../components/common/Button';
import { PageHeader } from '../components/common/PageHeader';
import { EmptyState } from '../components/common/EmptyState';
import { LoanCard } from '../components/loans/LoanCard';
import { CoopStatementOfAccountTable } from '../components/loans/CoopStatementOfAccountTable';
import { LoanApplicationModal } from '../components/loans/LoanApplicationModal';
import { RecordPaymentModal } from '../components/loans/RecordPaymentModal';
import { LoanLedgerView } from '../components/loans/LoanLedgerView';
import { EditLoanModal } from '../components/loans/EditLoanModal';
import { VoidLoanModal } from '../components/loans/VoidLoanModal';
import { calculateLoanSummary } from '../services/interestEngine';
import { formatCurrency, formatPercent } from '../utils/formatters';
import type { Loan } from '../types';
import { cn } from '../utils/cn';

export interface LoansPageProps {
  className?: string;
}

export type LoanTab = 'soa' | 'active' | 'paid';

export const LoansPage: React.FC<LoansPageProps> = ({ className }) => {
  const { isTreasurer } = useAuth();
  const { loans, voidedLoans = [], members, settings } = useData();
  const isCoopGroup = settings?.groupType === 'coop';
  const defaultRate = settings?.defaultMonthlyInterestRate ?? 5.0;
  const rateLabel = formatPercent(defaultRate);

  const nonMemberById = useMemo(() => {
    const map = new Map<string, { sponsorMemberName?: string }>();
    members.forEach((m) => {
      if (m.isNonMember) {
        map.set(m.id, { sponsorMemberName: m.sponsorMemberName });
      }
    });
    return map;
  }, [members]);

  const [activeTab, setActiveTab] = useState<LoanTab>(isCoopGroup ? 'soa' : 'active');
  useEffect(() => {
    setActiveTab((prev) => {
      if (isCoopGroup) return 'soa';
      return prev === 'soa' ? 'active' : prev;
    });
  }, [isCoopGroup]);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [showVoided, setShowVoided] = useState<boolean>(false);
  const [selectedLoan, setSelectedLoan] = useState<Loan | null>(null);
  const [editingLoan, setEditingLoan] = useState<Loan | null>(null);
  const [voidingLoan, setVoidingLoan] = useState<Loan | null>(null);
  const [isRecordPaymentModalOpen, setIsRecordPaymentModalOpen] = useState<boolean>(false);
  const [isLedgerModalOpen, setIsLedgerModalOpen] = useState<boolean>(false);
  const [isNewLoanModalOpen, setIsNewLoanModalOpen] = useState<boolean>(false);

  const scopedLoans = loans;

  // Portfolio-level financial calculations
  const portfolioStats = useMemo(() => {
    let activePrincipal = 0;
    let unpaidInterest = 0;
    let totalRepayments = 0;
    let completedLoansCount = 0;

    scopedLoans.forEach((l) => {
      const summary = calculateLoanSummary(l);
      totalRepayments += (l.principalPaid || 0) + (l.interestPaid || 0);

      if (l.status === 'paid' || summary.isFullyPaid) {
        completedLoansCount += 1;
      } else {
        activePrincipal += summary.remainingPrincipal;
        unpaidInterest += summary.unpaidInterest;
      }
    });

    return {
      activePrincipal,
      unpaidInterest,
      totalRepayments,
      completedLoansCount,
    };
  }, [scopedLoans]);

  // Partition loans into Active and Paid
  const { activeLoans, paidLoans } = useMemo(() => {
    const active: Loan[] = [];
    const paid: Loan[] = [];

    scopedLoans.forEach((l) => {
      const summary = calculateLoanSummary(l);
      if (l.status === 'paid' || summary.isFullyPaid) {
        paid.push(l);
      } else {
        active.push(l);
      }
    });

    return { activeLoans: active, paidLoans: paid };
  }, [scopedLoans]);

  // Filter according to search query
  const filteredLoans = useMemo(() => {
    const baseList = activeTab === 'active' ? activeLoans : paidLoans;
    const targetList =
      showVoided && activeTab === 'active' ? [...baseList, ...voidedLoans] : baseList;
    if (!searchQuery.trim()) return targetList;

    const q = searchQuery.toLowerCase().trim();
    return targetList.filter(
      (l) =>
        l.borrowerName.toLowerCase().includes(q) ||
        l.id.toLowerCase().includes(q) ||
        (l.applicationNo && l.applicationNo.toLowerCase().includes(q)) ||
        (l.loanType && l.loanType.toLowerCase().includes(q)) ||
        (l.notes && l.notes.toLowerCase().includes(q))
    );
  }, [activeTab, activeLoans, paidLoans, voidedLoans, showVoided, searchQuery]);

  const handleOpenRecordPayment = (loan: Loan) => {
    setSelectedLoan(loan);
    setIsRecordPaymentModalOpen(true);
  };

  const handleOpenLedger = (loan: Loan) => {
    setSelectedLoan(loan);
    setIsLedgerModalOpen(true);
  };

  return (
    <div className={cn('space-y-6', className)} data-testid="loans-page">
      {/* Page Header */}
      <PageHeader
        title={isCoopGroup ? 'Cooperative Loans & Statement of Account' : 'Loan Management & Repayment Ledger'}
        description={
          isCoopGroup
            ? 'Track member loan balances, fixed scheduled interest, amortization payments, and cooperative Statements of Account.'
            : `Manage member loan portfolios with automatic ${rateLabel} monthly interest calculations and waterfall repayment tracking.`
        }
        actions={
          isTreasurer ? (
            <Button
              variant="primary"
              size="md"
              onClick={() => setIsNewLoanModalOpen(true)}
              icon={<Plus className="w-4 h-4" />}
              data-testid="new-loan-button"
            >
              New Loan
            </Button>
          ) : undefined
        }
      />

      {/* Unified Hairline-Divided Portfolio Summary Strip */}
      <section
        aria-label="Loan portfolio summary"
        className="rounded-xl border border-zinc-200/90 dark:border-zinc-800 bg-white dark:bg-zinc-900 shadow-2xs overflow-hidden"
      >
        <div className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-zinc-200/80 dark:divide-zinc-800">
          <div className="p-4 sm:p-5 border-r lg:border-r-0 border-zinc-200/80 dark:border-zinc-800" data-testid="stat-active-principal">
            <div className="flex items-center gap-1.5 text-xs font-medium text-zinc-500 dark:text-zinc-400">
              <Coins className="w-3.5 h-3.5 text-zinc-400 shrink-0" aria-hidden="true" />
              <span>Active Loan Principal</span>
            </div>
            <div className="mt-1.5 text-xl sm:text-2xl font-semibold font-mono tabular-nums tracking-[-0.02em] text-zinc-950 dark:text-zinc-50 truncate">
              {formatCurrency(portfolioStats.activePrincipal)}
            </div>
            <div className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
              {activeLoans.length} active loan{activeLoans.length === 1 ? '' : 's'}
            </div>
          </div>

          <div className="p-4 sm:p-5" data-testid="stat-unpaid-interest">
            <div className="flex items-center gap-1.5 text-xs font-medium text-zinc-500 dark:text-zinc-400">
              <Percent className="w-3.5 h-3.5 text-zinc-400 shrink-0 stroke-[1.7]" aria-hidden="true" />
              <span>{isCoopGroup ? 'Scheduled Unpaid Interest' : 'Accrued Unpaid Interest'}</span>
            </div>
            <div className="mt-1.5 text-xl sm:text-2xl font-semibold tabular-nums tracking-[-0.02em] text-zinc-950 dark:text-zinc-50 truncate">
              {formatCurrency(portfolioStats.unpaidInterest)}
            </div>
            <div className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
              {isCoopGroup ? 'Fixed pre-computed schedule' : `Fixed ${rateLabel} monthly accrual`}
            </div>
          </div>

          <div className="p-4 sm:p-5 border-r lg:border-r-0 border-zinc-200/80 dark:border-zinc-800" data-testid="stat-total-collected">
            <div className="flex items-center gap-1.5 text-xs font-medium text-zinc-500 dark:text-zinc-400">
              <Wallet className="w-3.5 h-3.5 text-zinc-400 shrink-0 stroke-[1.7]" aria-hidden="true" />
              <span>Total Repayments Collected</span>
            </div>
            <div className="mt-1.5 text-xl sm:text-2xl font-semibold tabular-nums tracking-[-0.02em] text-zinc-950 dark:text-zinc-50 truncate">
              {formatCurrency(portfolioStats.totalRepayments)}
            </div>
            <div className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
              Principal + Interest collected
            </div>
          </div>

          <div className="p-4 sm:p-5" data-testid="stat-completed-loans">
            <div className="flex items-center gap-1.5 text-xs font-medium text-zinc-500 dark:text-zinc-400">
              <CheckCircle2 className="w-3.5 h-3.5 text-zinc-400 shrink-0" aria-hidden="true" />
              <span>Completed / Paid Loans</span>
            </div>
            <div className="mt-1.5 text-xl sm:text-2xl font-semibold font-mono tabular-nums tracking-[-0.02em] text-zinc-950 dark:text-zinc-50 truncate">
              {portfolioStats.completedLoansCount}
            </div>
            <div className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
              Fully settled loan contracts
            </div>
          </div>
        </div>
      </section>

      {/* Controls Bar: Tabs & Search Filter */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-1">
        {/* Navigation Tabs */}
        <div className="flex items-center gap-1 p-1 rounded-xl bg-zinc-100 dark:bg-zinc-800/80 border border-zinc-200/80 dark:border-zinc-700/80">
          {isCoopGroup && (
            <button
              type="button"
              onClick={() => setActiveTab('soa')}
              data-testid="tab-coop-soa"
              className={cn(
                'flex items-center gap-2 px-3.5 py-1.5 text-xs font-medium rounded-lg transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 cursor-pointer',
                activeTab === 'soa'
                  ? 'bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-50 shadow-2xs font-semibold'
                  : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
              )}
            >
              <span>Statement of Account</span>
              <span
                className={cn(
                  'px-1.5 py-0.5 rounded-md text-[10px] font-mono tabular-nums',
                  activeTab === 'soa'
                    ? 'bg-zinc-100 dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100'
                    : 'bg-zinc-200/70 dark:bg-zinc-700 text-zinc-600 dark:text-zinc-400'
                )}
              >
                {scopedLoans.length}
              </span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setActiveTab('active')}
            data-testid="tab-active-loans"
            className={cn(
              'flex items-center gap-2 px-3.5 py-1.5 text-xs font-medium rounded-lg transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 cursor-pointer',
              activeTab === 'active'
                ? 'bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-50 shadow-2xs font-semibold'
                : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
            )}
          >
            <span>Active Loans</span>
            <span
              className={cn(
                'px-1.5 py-0.5 rounded-md text-[10px] font-mono tabular-nums',
                activeTab === 'active'
                  ? 'bg-zinc-100 dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100'
                  : 'bg-zinc-200/70 dark:bg-zinc-700 text-zinc-600 dark:text-zinc-400'
              )}
            >
              {activeLoans.length}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('paid')}
            data-testid="tab-paid-loans"
            className={cn(
              'flex items-center gap-2 px-3.5 py-1.5 text-xs font-medium rounded-lg transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 cursor-pointer',
              activeTab === 'paid'
                ? 'bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-50 shadow-2xs font-semibold'
                : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
            )}
          >
            <span>Completed / Paid Loans</span>
            <span
              className={cn(
                'px-1.5 py-0.5 rounded-md text-[10px] font-mono tabular-nums',
                activeTab === 'paid'
                  ? 'bg-zinc-100 dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100'
                  : 'bg-zinc-200/70 dark:bg-zinc-700 text-zinc-600 dark:text-zinc-400'
              )}
            >
              {paidLoans.length}
            </span>
          </button>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center gap-2 w-full sm:w-auto">
          {voidedLoans.length > 0 && (
            <button
              type="button"
              onClick={() => setShowVoided((prev) => !prev)}
              aria-pressed={showVoided}
              data-testid="toggle-voided-loans"
              className={cn(
                'inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap',
                showVoided
                  ? 'border-zinc-400 bg-zinc-100 text-zinc-900 dark:border-zinc-600 dark:bg-zinc-800 dark:text-zinc-100'
                  : 'border-zinc-200 bg-white text-zinc-600 hover:text-zinc-900 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100'
              )}
            >
              {showVoided ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              {showVoided ? 'Hide' : 'Show'} voided ({voidedLoans.length})
            </button>
          )}

          {/* Search Input */}
          <div className="relative w-full sm:w-72">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-zinc-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search by borrower or ID..."
              data-testid="search-loans-input"
              className="w-full pl-9 pr-3 py-1.5 text-xs rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-50 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500"
            />
          </div>
        </div>
      </div>

      {/* Coop Statement of Account Table OR Loans Grid */}
      {isCoopGroup && activeTab === 'soa' ? (
        <CoopStatementOfAccountTable
          orgName={settings?.organizationName || 'Cooperative'}
          loans={scopedLoans}
          isTreasurer={isTreasurer}
          onRecordPayment={handleOpenRecordPayment}
          onViewLedger={handleOpenLedger}
        />
      ) : filteredLoans.length === 0 ? (
        <EmptyState
          icon={<HandCoins className="w-6 h-6" />}
          title={
            searchQuery
              ? 'No matching loans found'
              : activeTab === 'active'
              ? 'No active loans'
              : 'No completed loans'
          }
          description={
            searchQuery
              ? `No loan records matched "${searchQuery}". Try searching by another keyword.`
              : activeTab === 'active'
              ? 'There are currently no active loans in the portfolio.'
              : 'Loans that have been fully paid off will appear here.'
          }
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filteredLoans.map((loan) => (
            <LoanCard
              key={loan.id}
              loan={loan}
              isTreasurer
              isNonMember={nonMemberById.has(loan.borrowerId)}
              sponsorMemberName={nonMemberById.get(loan.borrowerId)?.sponsorMemberName}
              onRecordPayment={handleOpenRecordPayment}
              onViewLedger={handleOpenLedger}
              onEditLoan={isTreasurer ? setEditingLoan : undefined}
              onVoidLoan={isTreasurer ? setVoidingLoan : undefined}
            />
          ))}
        </div>
      )}

      {/* Record Payment Modal */}
      <RecordPaymentModal
        isOpen={isRecordPaymentModalOpen}
        onClose={() => {
          setIsRecordPaymentModalOpen(false);
          setSelectedLoan(null);
        }}
        loan={selectedLoan}
      />

      {/* Loan Ledger / Payment History Modal */}
      <LoanLedgerView
        isOpen={isLedgerModalOpen}
        onClose={() => {
          setIsLedgerModalOpen(false);
          setSelectedLoan(null);
        }}
        loan={selectedLoan}
      />

      <EditLoanModal loan={editingLoan} onClose={() => setEditingLoan(null)} />
      <VoidLoanModal loan={voidingLoan} onClose={() => setVoidingLoan(null)} />

      {/* Treasurer New / Direct Loan Modal */}
      <LoanApplicationModal
        isOpen={isNewLoanModalOpen}
        onClose={() => setIsNewLoanModalOpen(false)}
        defaultDisburseNow
      />
    </div>
  );
};
