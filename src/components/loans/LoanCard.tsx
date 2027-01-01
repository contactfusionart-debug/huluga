import React, { useState, useMemo } from 'react';
import { Banknote, History, Calendar, Clock, ChevronDown, ChevronUp, Pencil, Ban } from 'lucide-react';
import { Card } from '../common/Card';
import { Badge } from '../common/Badge';
import { Button } from '../common/Button';
import { ProgressBar } from '../common/ProgressBar';
import { calculateLoanSummary } from '../../services/interestEngine';
import { formatCurrency, formatDate, formatPercent } from '../../utils/formatters';
import type { Loan } from '../../types';
import { cn } from '../../utils/cn';

export interface LoanCardProps {
  loan: Loan;
  asOfDate?: Date;
  isTreasurer?: boolean;
  isNonMember?: boolean;
  sponsorMemberName?: string;
  onRecordPayment?: (loan: Loan) => void;
  onViewLedger?: (loan: Loan) => void;
  onEditLoan?: (loan: Loan) => void;
  onVoidLoan?: (loan: Loan) => void;
  className?: string;
}

export const LoanCard: React.FC<LoanCardProps> = ({
  loan,
  asOfDate,
  isTreasurer = false,
  isNonMember = false,
  sponsorMemberName,
  onRecordPayment,
  onViewLedger,
  onEditLoan,
  onVoidLoan,
  className,
}) => {
  const [showDetails, setShowDetails] = useState(false);

  const summary = useMemo(() => {
    return calculateLoanSummary(loan, asOfDate || new Date());
  }, [loan, asOfDate]);

  const isPaid = loan.status === 'paid' || summary.isFullyPaid;
  const advanceInterest = Math.max(0, summary.totalInterestPaid - summary.totalInterestIncurred);

  return (
    <Card
      data-testid={`loan-card-${loan.id}`}
      className={cn(
        'flex flex-col justify-between p-5 transition-colors hover:border-zinc-300 dark:hover:border-zinc-700 bg-white dark:bg-zinc-900',
        isPaid && 'bg-zinc-50/70 dark:bg-zinc-900/60',
        className
      )}
    >
      <div>
        <div className="flex items-start justify-between gap-3 pb-3 border-b border-zinc-200/80 dark:border-zinc-800">
          <div>
            <div className="flex items-center flex-wrap gap-2">
              <h3
                className={cn(
                  'text-base font-semibold text-zinc-950 dark:text-zinc-50 tracking-[-0.01em]',
                  loan.voided && 'line-through text-zinc-400 dark:text-zinc-500'
                )}
              >
                {loan.borrowerName}
              </h3>
              {loan.loanType && (
                <Badge variant="zinc" size="sm" className="capitalize">
                  {loan.loanType}
                </Badge>
              )}
              {isNonMember && (
                <Badge variant="zinc" size="sm" data-testid={`non-member-loan-badge-${loan.id}`}>
                  Non-Member
                </Badge>
              )}
              {isNonMember && sponsorMemberName && (
                <span className="text-xs text-zinc-500 dark:text-zinc-400">
                  Vouched by {sponsorMemberName}
                </span>
              )}
              <span className="text-[11px] font-mono text-zinc-400 dark:text-zinc-500">
                {loan.applicationNo ? `App #${loan.applicationNo}` : loan.id}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 mt-1 text-xs text-zinc-500 dark:text-zinc-400">
              <span className="flex items-center gap-1">
                <Calendar className="w-3.5 h-3.5 text-zinc-400" aria-hidden="true" />
                Started {formatDate(loan.startDate)}
              </span>
              {loan.dueDate ? (
                <span className="flex items-center gap-1 font-mono tabular-nums">
                  <Clock className="w-3.5 h-3.5 text-zinc-400" aria-hidden="true" />
                  Due {formatDate(loan.dueDate)}
                </span>
              ) : (
                <span className="flex items-center gap-1 font-mono tabular-nums">
                  <Clock className="w-3.5 h-3.5 text-zinc-400" aria-hidden="true" />
                  {summary.monthsElapsed} mo{summary.monthsElapsed === 1 ? '' : 's'}
                </span>
              )}
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            {loan.voided ? (
              <Badge variant="zinc" size="sm">
                Voided
              </Badge>
            ) : isPaid ? (
              <Badge variant="emerald" size="sm">
                Fully Paid
              </Badge>
            ) : loan.status === 'defaulted' ? (
              <Badge variant="rose" size="sm">
                Defaulted
              </Badge>
            ) : (
              <Badge variant="amber" size="sm">
                Active Loan
              </Badge>
            )}
          </div>
        </div>

        <div className="py-3.5 border-b border-zinc-200/80 dark:border-zinc-800 flex flex-wrap items-baseline justify-between gap-4">
          <div>
            <span className="text-xs text-zinc-500 dark:text-zinc-400 block">
              Amount still owed
            </span>
            <span
              className={cn(
                'text-2xl font-semibold font-mono tabular-nums tracking-[-0.02em] mt-0.5 block',
                isPaid
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : 'text-zinc-950 dark:text-zinc-50'
              )}
            >
              {formatCurrency(summary.totalPayoffAmount)}
            </span>
          </div>

          <div className="flex items-center gap-5 text-right">
            <div>
              <span className="text-xs text-zinc-500 dark:text-zinc-400 block">
                Original loan
              </span>
              <span className="text-sm font-semibold font-mono tabular-nums text-zinc-800 dark:text-zinc-200 mt-0.5 block">
                {formatCurrency(loan.principalAmount)}
              </span>
            </div>
            <div>
              <span className="text-xs text-zinc-500 dark:text-zinc-400 block">
                {loan.interestMode === 'fixed' ? 'Scheduled interest' : 'Interest rate'}
              </span>
              {loan.interestMode === 'fixed' ? (
                <>
                  <span className="text-sm font-semibold font-mono tabular-nums text-zinc-800 dark:text-zinc-200 mt-0.5 block">
                    {formatCurrency(summary.totalInterestIncurred)}
                  </span>
                  <span className="text-[11px] text-zinc-400 block">
                    Fixed schedule
                  </span>
                </>
              ) : (
                <>
                  <span className="text-sm font-semibold font-mono tabular-nums text-zinc-800 dark:text-zinc-200 mt-0.5 block">
                    {formatPercent(summary.monthlyInterestRate)}/mo
                  </span>
                  <span className="text-[11px] text-zinc-400 block font-mono tabular-nums">
                    {formatCurrency(summary.monthlyInterestAmount)}/mo
                  </span>
                </>
              )}
            </div>
          </div>
        </div>

        <div className="py-3.5 space-y-3">
          <ProgressBar
            label="Principal Paid"
            value={isPaid ? loan.principalAmount : loan.principalPaid || 0}
            max={loan.principalAmount}
            valueLabel={`${formatCurrency(loan.principalPaid || 0)} / ${formatCurrency(loan.principalAmount)}`}
            showPercentage
            variant="emerald"
            size="md"
          />

          <div className="space-y-1">
            <ProgressBar
              label="Interest Settled"
              value={Math.min(summary.totalInterestPaid, summary.totalInterestIncurred)}
              max={Math.max(summary.totalInterestIncurred, 1)}
              valueLabel={`${formatCurrency(Math.min(summary.totalInterestPaid, summary.totalInterestIncurred))} / ${formatCurrency(summary.totalInterestIncurred)}`}
              showPercentage
              variant={summary.unpaidInterest === 0 ? 'emerald' : 'amber'}
              size="sm"
            />
            <div className="flex items-center justify-between text-xs text-zinc-500 dark:text-zinc-400">
              <span>
                {summary.unpaidInterest > 0 ? (
                  <span className="text-amber-700 dark:text-amber-400 font-medium font-mono tabular-nums">
                    {formatCurrency(summary.unpaidInterest)} unpaid interest
                  </span>
                ) : (
                  <span className="text-emerald-700 dark:text-emerald-400 font-medium">
                    Interest up to date
                  </span>
                )}
              </span>
              {advanceInterest > 0 && (
                <span className="text-emerald-700 dark:text-emerald-400 font-mono tabular-nums">
                  +{formatCurrency(advanceInterest)} advance paid
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="pt-1 pb-2 space-y-2">
          {loan.notes && (
            <p className="text-xs text-zinc-500 dark:text-zinc-400 line-clamp-2">
              Purpose: <span className="italic">&ldquo;{loan.notes}&rdquo;</span>
            </p>
          )}
          {loan.voided && loan.voidReason && (
            <p className="text-[11px] text-rose-600 dark:text-rose-400">
              Voided{loan.voidedBy ? ` by ${loan.voidedBy}` : ''} · {loan.voidReason}
            </p>
          )}
          {!loan.voided && loan.editReason && (
            <p className="text-[11px] text-amber-600 dark:text-amber-400">
              Edited{loan.editedBy ? ` by ${loan.editedBy}` : ''} · {loan.editReason}
            </p>
          )}

          <button
            type="button"
            onClick={() => setShowDetails((prev) => !prev)}
            className="inline-flex items-center gap-1 text-xs font-medium text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 transition-colors cursor-pointer"
          >
            {showDetails ? (
              <>
                <ChevronUp className="w-3.5 h-3.5" />
                Hide breakdown
              </>
            ) : (
              <>
                <ChevronDown className="w-3.5 h-3.5" />
                Show breakdown
              </>
            )}
          </button>

          {showDetails && (
            <div className="grid grid-cols-2 gap-x-4 gap-y-2 pt-2.5 border-t border-zinc-200/75 dark:border-zinc-800 text-xs">
              <div className="flex justify-between">
                <span className="text-zinc-500 dark:text-zinc-400">Remaining principal</span>
                <span className="font-mono tabular-nums font-medium text-zinc-900 dark:text-zinc-100">
                  {formatCurrency(summary.remainingPrincipal)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-zinc-500 dark:text-zinc-400">Unpaid interest</span>
                <span className="font-mono tabular-nums font-medium text-zinc-900 dark:text-zinc-100">
                  {formatCurrency(summary.unpaidInterest)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-zinc-500 dark:text-zinc-400">Total interest billed</span>
                <span className="font-mono tabular-nums font-medium text-zinc-900 dark:text-zinc-100">
                  {formatCurrency(summary.totalInterestIncurred)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-zinc-500 dark:text-zinc-400">Total interest paid</span>
                <span className="font-mono tabular-nums font-medium text-zinc-900 dark:text-zinc-100">
                  {formatCurrency(summary.totalInterestPaid)}
                </span>
              </div>
              <div
                data-testid={`loan-formula-${loan.id}`}
                className="col-span-2 pt-2 mt-1 border-t border-zinc-100 dark:border-zinc-800/80 text-[11px] text-zinc-500 dark:text-zinc-400 font-mono"
              >
                {loan.interestMode === 'fixed'
                  ? `Fixed Coop schedule: Scheduled Interest ${formatCurrency(summary.totalInterestIncurred)} − Paid ${formatCurrency(summary.totalInterestPaid)} = ${formatCurrency(summary.unpaidInterest)} unpaid · Payoff = Principal + Unpaid Interest`
                  : `Formula: ${formatCurrency(summary.monthlyInterestAmount)}/mo (${formatPercent(summary.monthlyInterestRate)} of ${formatCurrency(summary.remainingPrincipal)}) · ${summary.monthsElapsed} mo${summary.monthsElapsed === 1 ? '' : 's'} elapsed · Payoff = Principal + Unpaid Interest`}
              </div>
            </div>
          )}
        </div>
      </div>

      <div className="flex items-center justify-between gap-2 pt-3 border-t border-zinc-200/80 dark:border-zinc-800 mt-2">
        <div className="flex items-center gap-1.5">
          <Button
            variant="outline"
            size="sm"
            onClick={() => onViewLedger?.(loan)}
            icon={<History className="w-3.5 h-3.5" />}
            data-testid={`view-ledger-button-${loan.id}`}
          >
            View Ledger / History
          </Button>

          {isTreasurer && !loan.voided && onEditLoan && (
            <button
              type="button"
              onClick={() => onEditLoan(loan)}
              aria-label={`Edit loan ${loan.id}`}
              title="Edit loan notes or terms"
              data-testid={`edit-loan-${loan.id}`}
              className="p-1.5 rounded-md text-zinc-400 hover:text-emerald-700 hover:bg-emerald-50 dark:hover:text-emerald-400 dark:hover:bg-emerald-950/40 transition-colors"
            >
              <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          )}

          {isTreasurer && !loan.voided && onVoidLoan && (
            <button
              type="button"
              onClick={() => onVoidLoan(loan)}
              aria-label={`Void loan ${loan.id}`}
              title="Void erroneous loan (blocked if payments exist)"
              data-testid={`void-loan-${loan.id}`}
              className="p-1.5 rounded-md text-zinc-400 hover:text-rose-700 hover:bg-rose-50 dark:hover:text-rose-400 dark:hover:bg-rose-950/40 transition-colors"
            >
              <Ban className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          )}
        </div>

        {isTreasurer && !loan.voided && !isPaid && (
          <Button
            variant="primary"
            size="sm"
            onClick={() => onRecordPayment?.(loan)}
            icon={<Banknote className="w-3.5 h-3.5" />}
            data-testid={`record-payment-button-${loan.id}`}
          >
            Record Payment
          </Button>
        )}
      </div>
    </Card>
  );
};
