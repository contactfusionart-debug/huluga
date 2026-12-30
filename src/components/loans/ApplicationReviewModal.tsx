import React, { useState, useEffect, useMemo } from 'react';
import {
  ShieldAlert,
  ShieldCheck,
  CheckCircle2,
  XCircle,
  Coins,
  AlertTriangle,
  User,
  PiggyBank,
  HandCoins,
  Wallet,
  Banknote,
  Smartphone,
} from 'lucide-react';
import { Modal } from '../common/Modal';
import { Button } from '../common/Button';
import { Badge, type BadgeVariant } from '../common/Badge';
import { PaymentDateField } from '../common/PaymentDateField';
import { useAuth } from '../../context/AuthContext';
import { useData } from '../../context/DataContext';
import { useToast } from '../../context/ToastContext';
import { formatCurrency, formatDate, formatPercent, toISODateString } from '../../utils/formatters';
import { validatePaymentDate } from '../../utils/shareEntry';
import { getMemberCreditSummary } from '../../utils/creditLimit';
import { calculateCreditScore } from '../../utils/creditScore';
import { CreditScoreBadge } from '../common/CreditScoreBadge';
import type { LoanApplication, ApplicationStatus, DisbursementMethod } from '../../types';
import { cn } from '../../utils/cn';

export interface ApplicationReviewModalProps {
  application: LoanApplication | null;
  isOpen: boolean;
  onClose: () => void;
  onSuccess?: () => void;
}

const statusBadgeConfig: Record<
  ApplicationStatus,
  { variant: BadgeVariant; label: string; dot: boolean }
> = {
  pending: { variant: 'amber', label: 'Pending Review', dot: true },
  approved: { variant: 'indigo', label: 'Approved', dot: true },
  disbursed: { variant: 'emerald', label: 'Disbursed', dot: true },
  rejected: { variant: 'rose', label: 'Rejected', dot: true },
  cancelled: { variant: 'zinc', label: 'Cancelled', dot: false },
};

export const ApplicationReviewModal: React.FC<ApplicationReviewModalProps> = ({
  application,
  isOpen,
  onClose,
  onSuccess,
}) => {
  const { isTreasurer } = useAuth();
  const { fundEntries, loans, applications, members, settings, updateApplicationStatus, disburseLoan } = useData();
  const { showToast } = useToast();

  const [reviewNotes, setReviewNotes] = useState<string>('');
  const [disbursementMethod, setDisbursementMethod] = useState<DisbursementMethod>('cash');
  const [disbursementRefNo, setDisbursementRefNo] = useState<string>('');
  const [disbursementDate, setDisbursementDate] = useState<string>(() => toISODateString(new Date()));
  const [bypassShareRequirement, setBypassShareRequirement] = useState<boolean>(false);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [activeAction, setActiveAction] = useState<'approve' | 'reject' | 'disburse' | null>(null);
  const [confirmAction, setConfirmAction] = useState<'approve' | 'reject' | 'disburse' | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => {
    if (application && isOpen) {
      setReviewNotes(application.reviewNotes || '');
      setDisbursementMethod('cash');
      setDisbursementRefNo('');
      setDisbursementDate(toISODateString(new Date()));
      setBypassShareRequirement(false);
      setIsSubmitting(false);
      setActiveAction(null);
      setConfirmAction(null);
      setActionError(null);
    }
  }, [application, isOpen]);

  // Borrower's total capital contribution
  const borrowerTotalContributions = useMemo(() => {
    if (!application) return 0;
    return fundEntries
      .filter(
        (e) =>
          e.type === 'contribution' &&
          (e.memberId === application.borrowerId ||
            (e.memberName &&
              e.memberName.toLowerCase().trim() ===
                application.borrowerName.toLowerCase().trim()))
      )
      .reduce((sum, e) => sum + e.amount, 0);
  }, [fundEntries, application]);

  // Borrower's active loan balance
  const borrowerActiveLoanBalance = useMemo(() => {
    if (!application) return 0;
    return loans
      .filter(
        (l) =>
          l.status === 'active' &&
          (l.borrowerId === application.borrowerId ||
            (l.borrowerName &&
              l.borrowerName.toLowerCase().trim() ===
                application.borrowerName.toLowerCase().trim()))
      )
      .reduce((sum, l) => sum + Math.max(0, l.principalAmount - (l.principalPaid || 0)), 0);
  }, [loans, application]);

  // Available Liquid Pool in Treasury
  const netLiquidPool = useMemo(() => {
    const totalInflows = fundEntries
      .filter((e) => e.direction === 'inflow')
      .reduce((sum, e) => sum + e.amount, 0);
    const totalOutflows = fundEntries
      .filter((e) => e.direction === 'outflow')
      .reduce((sum, e) => sum + e.amount, 0);
    return totalInflows - totalOutflows;
  }, [fundEntries]);

  if (!application) return null;

  const statusConfig = statusBadgeConfig[application.status] || {
    variant: 'zinc',
    label: application.status,
    dot: false,
  };

  const monthlyRate = application.monthlyInterestRate ?? 5.0;
  const monthlyInterest = Math.round(application.requestedAmount * (monthlyRate / 100) * 100) / 100;
  const borrower = members.find((m) => m.id === application.borrowerId);
  const otherApps = applications.filter((a) => a.id !== application.id);
  const baseCreditSummary = getMemberCreditSummary(
    borrower,
    loans,
    otherApps,
    settings?.memberLoanLimit,
    { fundEntries, settings, netLiquidPool }
  );
  const creditSummary = getMemberCreditSummary(
    borrower,
    loans,
    otherApps,
    settings?.memberLoanLimit,
    { fundEntries, settings, netLiquidPool, bypassShareRequirement: isTreasurer && bypassShareRequirement }
  );
  const creditScore = calculateCreditScore(borrower, loans, fundEntries, []);
  const hasSufficientFunds = creditSummary.availableFund >= application.requestedAmount;
  const isFinalized =
    application.status === 'disbursed' ||
    application.status === 'rejected' ||
    application.status === 'cancelled';

  // Open final confirmation dialogs (validate Disburse inputs first)
  const requestApprove = () => {
    if (!isTreasurer) return;
    setActionError(null);
    setConfirmAction('approve');
  };

  const requestReject = () => {
    if (!isTreasurer) return;
    setActionError(null);
    setConfirmAction('reject');
  };

  const requestDisburse = () => {
    if (!isTreasurer) return;
    if (!hasSufficientFunds) {
      setActionError(
        `Insufficient available lending funds to disburse this loan. Available after reserve: ${formatCurrency(
          creditSummary.availableFund
        )}, Required: ${formatCurrency(application.requestedAmount)}.`
      );
      return;
    }

    const trimmedRef = disbursementRefNo.trim();
    if (disbursementMethod === 'e-wallet' && !trimmedRef) {
      setActionError('Please enter the E-Wallet reference number before disbursing.');
      return;
    }

    const dateErr = validatePaymentDate(disbursementDate);
    if (dateErr) {
      setActionError(dateErr);
      return;
    }

    setActionError(null);
    setConfirmAction('disburse');
  };

  // Approve application
  const handleApprove = async () => {
    if (!isTreasurer) return;
    setIsSubmitting(true);
    setActiveAction('approve');
    setActionError(null);

    try {
      const notes = reviewNotes.trim() || 'Approved by Treasurer';
      await updateApplicationStatus(application.id, 'approved', notes, {
        bypassShareRequirement,
      });
      showToast(
        `Loan application #${application.id} for ${application.borrowerName} has been approved.`,
        'success'
      );
      setConfirmAction(null);
      onSuccess?.();
      onClose();
    } catch (err: any) {
      const msg = err?.message || 'Failed to approve application.';
      setActionError(msg);
      showToast(msg, 'error');
      setConfirmAction(null);
    } finally {
      setIsSubmitting(false);
      setActiveAction(null);
    }
  };

  // Reject application
  const handleReject = async () => {
    if (!isTreasurer) return;
    setIsSubmitting(true);
    setActiveAction('reject');
    setActionError(null);

    try {
      const notes = reviewNotes.trim() || 'Rejected by Treasurer';
      await updateApplicationStatus(application.id, 'rejected', notes);
      showToast(
        `Loan application #${application.id} for ${application.borrowerName} was rejected.`,
        'info'
      );
      setConfirmAction(null);
      onSuccess?.();
      onClose();
    } catch (err: any) {
      const msg = err?.message || 'Failed to reject application.';
      setActionError(msg);
      showToast(msg, 'error');
      setConfirmAction(null);
    } finally {
      setIsSubmitting(false);
      setActiveAction(null);
    }
  };

  // Disburse Loan
  const handleDisburse = async () => {
    if (!isTreasurer) return;
    if (!hasSufficientFunds) {
      setActionError(
        `Insufficient available lending funds to disburse this loan. Available after reserve: ${formatCurrency(
          creditSummary.availableFund
        )}, Required: ${formatCurrency(application.requestedAmount)}.`
      );
      setConfirmAction(null);
      return;
    }

    const trimmedRef = disbursementRefNo.trim();
    if (disbursementMethod === 'e-wallet' && !trimmedRef) {
      setActionError('Please enter the E-Wallet reference number before disbursing.');
      setConfirmAction(null);
      return;
    }

    setIsSubmitting(true);
    setActiveAction('disburse');
    setActionError(null);

    try {
      await disburseLoan(application.id, {
        method: disbursementMethod,
        referenceNo: trimmedRef || undefined,
        loanDate: disbursementDate,
        bypassShareRequirement,
      });
      const methodNote =
        disbursementMethod === 'e-wallet'
          ? `via E-Wallet (Ref: ${trimmedRef})`
          : 'via Cash';
      showToast(
        `Loan of ${formatCurrency(
          application.requestedAmount
        )} has been disbursed ${methodNote} to ${application.borrowerName}. Active loan created and recorded in treasury.`,
        'success'
      );
      setConfirmAction(null);
      onSuccess?.();
      onClose();
    } catch (err: any) {
      const msg = err?.message || 'Failed to disburse loan.';
      setActionError(msg);
      showToast(msg, 'error');
      setConfirmAction(null);
    } finally {
      setIsSubmitting(false);
      setActiveAction(null);
    }
  };

  const handleConfirmAction = async () => {
    if (confirmAction === 'approve') {
      await handleApprove();
    } else if (confirmAction === 'disburse') {
      await handleDisburse();
    } else if (confirmAction === 'reject') {
      await handleReject();
    }
  };

  return (
    <>
    <Modal
      isOpen={isOpen}
      onClose={() => {
        if (!confirmAction && !isSubmitting) onClose();
      }}
      title="Review Loan Application"
      description={`Application ID: ${application.id} • Submitted on ${formatDate(
        application.appliedDate
      )}`}
      size="lg"
      footer={
        <div className="flex flex-col sm:flex-row items-center justify-between gap-3 w-full">
          <Button
            variant="outline"
            size="md"
            onClick={onClose}
            disabled={isSubmitting}
            className="w-full sm:w-auto"
          >
            Close
          </Button>

          {isTreasurer && !isFinalized ? (
            <div className="flex flex-wrap items-center justify-end gap-2.5 w-full sm:w-auto">
              {/* Reject Button */}
              <Button
                variant="danger"
                size="md"
                onClick={requestReject}
                isLoading={isSubmitting && activeAction === 'reject'}
                disabled={isSubmitting}
                icon={<XCircle className="w-4 h-4" />}
                data-testid="reject-application-button"
              >
                Reject
              </Button>

              {/* Approve Button (when pending) */}
              {application.status === 'pending' && (
                <Button
                  variant="secondary"
                  size="md"
                  onClick={requestApprove}
                  isLoading={isSubmitting && activeAction === 'approve'}
                  disabled={
                    isSubmitting ||
                    (application.coMakerRequired && application.coMakerStatus !== 'accepted')
                  }
                  icon={<CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />}
                  data-testid="approve-application-button"
                  title={
                    application.coMakerRequired && application.coMakerStatus !== 'accepted'
                      ? 'Cannot approve: Nominated co-maker has not yet accepted endorsement.'
                      : undefined
                  }
                >
                  Approve Application
                </Button>
              )}

              {/* Disburse Loan Button */}
              <Button
                variant="primary"
                size="md"
                onClick={requestDisburse}
                isLoading={isSubmitting && activeAction === 'disburse'}
                disabled={
                  isSubmitting ||
                  !hasSufficientFunds ||
                  (application.coMakerRequired && application.coMakerStatus !== 'accepted')
                }
                icon={<Coins className="w-4 h-4" />}
                className="bg-emerald-600 hover:bg-emerald-700 active:bg-emerald-800 text-white"
                data-testid="disburse-loan-button"
                title={
                  application.coMakerRequired && application.coMakerStatus !== 'accepted'
                    ? 'Cannot disburse: Nominated co-maker has not yet accepted endorsement.'
                    : !hasSufficientFunds
                    ? 'Cannot disburse: insufficient liquidity in fund pool'
                    : 'Disburse principal to borrower and generate active loan'
                }
              >
                Disburse Loan
              </Button>
            </div>
          ) : (
            <div className="text-xs text-zinc-500 dark:text-zinc-400">
              {isFinalized
                ? `Application is ${application.status}. No further actions can be taken.`
                : 'Treasurer authorization required to take review actions.'}
            </div>
          )}
        </div>
      }
    >
      <div className="space-y-5" data-testid="application-review-details">
        {/* Action Error Banner */}
        {actionError && (
          <div
            role="alert"
            className="flex items-start gap-2.5 p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 dark:bg-rose-950/40 dark:border-rose-800/80 dark:text-rose-300 text-xs"
            data-testid="action-error-alert"
          >
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{actionError}</span>
          </div>
        )}

        {/* Insufficient Liquidity Warning */}
        {!hasSufficientFunds && !isFinalized && (
          <div
            role="alert"
            className="flex items-start gap-2.5 p-3 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 dark:bg-amber-950/40 dark:border-amber-800/80 dark:text-amber-200 text-xs"
            data-testid="insufficient-funds-warning"
          >
            <ShieldAlert className="w-4 h-4 shrink-0 text-amber-600 dark:text-amber-400 mt-0.5" />
            <div>
              <span className="font-semibold">Insufficient Treasury Liquidity: </span>
              Requested {formatCurrency(application.requestedAmount)}, but only{' '}
              <strong className="font-mono tabular-nums">{formatCurrency(creditSummary.availableFund)}</strong> is
              currently lendable after reserves (Net Pool: {formatCurrency(netLiquidPool)}). More member contributions or repayments are required before disbursement.
            </div>
          </div>
        )}

        {/* Primary Details Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 p-4 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/60 dark:bg-zinc-800/40">
          <div>
            <span className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400 uppercase tracking-wider block mb-1">
              Borrower
            </span>
            <div className="flex items-center gap-2">
              <div className="w-7 h-7 rounded-full bg-zinc-200 dark:bg-zinc-700 flex items-center justify-center text-xs font-semibold text-zinc-700 dark:text-zinc-200">
                <User className="w-3.5 h-3.5" />
              </div>
              <div>
                <span className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 block">
                  {application.borrowerName}
                </span>
                <span className="text-xs text-zinc-500 dark:text-zinc-400 font-mono">
                  ID: {application.borrowerId}
                </span>
              </div>
            </div>
          </div>

          <div>
            <span className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400 uppercase tracking-wider block mb-1">
              Current Status
            </span>
            <Badge
              variant={statusConfig.variant}
              size="md"
              dot={statusConfig.dot}
              className="capitalize"
              data-testid="application-status-badge"
            >
              {statusConfig.label}
            </Badge>
          </div>

          <div>
            <span className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400 uppercase tracking-wider block mb-1">
              Requested Principal
            </span>
            <span className="text-xl font-bold font-mono tabular-nums text-zinc-900 dark:text-zinc-100">
              {formatCurrency(application.requestedAmount)}
            </span>
          </div>

          <div>
            <span className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400 uppercase tracking-wider block mb-1">
              Monthly Fixed Interest ({formatPercent(monthlyRate)})
            </span>
            <span className="text-lg font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
              {formatCurrency(monthlyInterest)}
              <span className="text-xs font-normal text-zinc-500 ml-1">/ mo</span>
            </span>
          </div>

          <div className="sm:col-span-2">
            <span className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400 uppercase tracking-wider block mb-1">
              Stated Purpose
            </span>
            <p className="text-sm text-zinc-800 dark:text-zinc-200 bg-white dark:bg-zinc-900 p-2.5 rounded-lg border border-zinc-200/80 dark:border-zinc-800">
              {application.purpose}
            </p>
          </div>
        </div>

        {/* Co-Maker Guarantee Status Card */}
        {application.coMakerRequired && (
          <div
            className={cn(
              'rounded-xl border p-4 space-y-2',
              application.coMakerStatus === 'accepted'
                ? 'border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/50 dark:bg-emerald-950/20'
                : application.coMakerStatus === 'declined'
                ? 'border-rose-200 dark:border-rose-900/60 bg-rose-50/50 dark:bg-rose-950/20'
                : 'border-amber-200 dark:border-amber-900/60 bg-amber-50/50 dark:bg-amber-950/20'
            )}
            data-testid="application-co-maker-card"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <ShieldCheck
                  className={cn(
                    'w-4 h-4',
                    application.coMakerStatus === 'accepted'
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : application.coMakerStatus === 'declined'
                      ? 'text-rose-600 dark:text-rose-400'
                      : 'text-amber-600 dark:text-amber-400'
                  )}
                />
                <span className="text-xs font-semibold uppercase tracking-wider text-zinc-900 dark:text-zinc-100">
                  Co-Maker Guarantee: {application.coMakerName || 'Nominated Member'}
                </span>
              </div>
              <Badge
                variant={
                  application.coMakerStatus === 'accepted'
                    ? 'emerald'
                    : application.coMakerStatus === 'declined'
                    ? 'rose'
                    : 'amber'
                }
                size="sm"
                data-testid="co-maker-status-badge"
              >
                {application.coMakerStatus === 'accepted'
                  ? '✓ Endorsed'
                  : application.coMakerStatus === 'declined'
                  ? '✕ Declined'
                  : '⏳ Awaiting Acceptance'}
              </Badge>
            </div>

            <p className="text-xs text-zinc-600 dark:text-zinc-400">
              {application.coMakerStatus === 'accepted'
                ? `Nominated co-maker ${application.coMakerName} has accepted joint and solidary liability for this loan.`
                : application.coMakerStatus === 'declined'
                ? `Nominated co-maker ${application.coMakerName} declined this endorsement request. This application cannot be approved.`
                : `Nominated co-maker ${application.coMakerName} must review and accept the joint liability agreement in their dashboard before this loan can be approved or disbursed.`}
            </p>
          </div>
        )}

        {/* Borrower Credit Score Card */}
        {borrower && (
          <CreditScoreBadge creditScore={creditScore} showDetails={true} />
        )}

        {/* Borrower Financial Context Card */}
        <div
          className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4 space-y-3"
          data-testid="borrower-context-card"
        >
          <div className="flex items-center justify-between border-b border-zinc-100 dark:border-zinc-800 pb-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-zinc-600 dark:text-zinc-300">
              Borrower Financial Standing
            </span>
            <span className="text-xs text-zinc-400 font-mono">Community Co-op Profile</span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="p-3 rounded-lg bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200/70 dark:border-zinc-800">
              <div className="flex items-center gap-1.5 text-zinc-500 dark:text-zinc-400 mb-1">
                <PiggyBank className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                <span className="text-[11px] font-medium uppercase tracking-wider">
                  Capital Equity
                </span>
              </div>
              <span className="text-base font-bold font-mono tabular-nums text-zinc-900 dark:text-zinc-100">
                {formatCurrency(borrowerTotalContributions)}
              </span>
              <span className="text-[10px] text-zinc-500 block mt-0.5">Total contributed to date</span>
            </div>

            <div className="p-3 rounded-lg bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200/70 dark:border-zinc-800">
              <div className="flex items-center gap-1.5 text-zinc-500 dark:text-zinc-400 mb-1">
                <HandCoins className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                <span className="text-[11px] font-medium uppercase tracking-wider">
                  Active Loan Bal.
                </span>
              </div>
              <span className="text-base font-bold font-mono tabular-nums text-zinc-900 dark:text-zinc-100">
                {formatCurrency(borrowerActiveLoanBalance)}
              </span>
              <span className="text-[10px] text-zinc-500 block mt-0.5">
                {borrowerActiveLoanBalance > 0 ? 'Outstanding principal' : 'No existing loans'}
              </span>
            </div>

            <div className="p-3 rounded-lg bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200/70 dark:border-zinc-800">
              <div className="flex items-center gap-1.5 text-zinc-500 dark:text-zinc-400 mb-1">
                <Wallet className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                <span className="text-[11px] font-medium uppercase tracking-wider">
                  Net Pool Liquid
                </span>
              </div>
              <span
                className={cn(
                  'text-base font-bold font-mono tabular-nums',
                  hasSufficientFunds ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-600'
                )}
              >
                {formatCurrency(netLiquidPool)}
              </span>
              <span className="text-[10px] text-zinc-500 block mt-0.5">
                {hasSufficientFunds ? 'Liquidity available' : 'Shortfall for loan'}
              </span>
            </div>
          </div>
        </div>

        {/* Disbursement Method Selector (Treasurer only, before disbursement) */}
        {isTreasurer && !isFinalized && (
          <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-800/40 p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-zinc-700 dark:text-zinc-300">
                Disbursement Method
              </span>
              <span className="text-[11px] text-zinc-500 dark:text-zinc-400">
                Required when releasing funds
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => {
                  setDisbursementMethod('cash');
                  setActionError(null);
                }}
                data-testid="disbursement-method-cash"
                className={cn(
                  'flex items-center justify-center gap-2 px-3 py-2.5 rounded-lg border text-sm font-medium transition-colors',
                  disbursementMethod === 'cash'
                    ? 'border-emerald-600 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
                    : 'border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-800'
                )}
              >
                <Banknote className="w-4 h-4" />
                Cash
              </button>

              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => {
                  setDisbursementMethod('e-wallet');
                  setActionError(null);
                }}
                data-testid="disbursement-method-ewallet"
                className={cn(
                  'flex items-center justify-center gap-2 px-3 py-2.5 rounded-lg border text-sm font-medium transition-colors',
                  disbursementMethod === 'e-wallet'
                    ? 'border-emerald-600 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
                    : 'border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-800'
                )}
              >
                <Smartphone className="w-4 h-4" />
                E-Wallet
              </button>
            </div>

            {disbursementMethod === 'e-wallet' && (
              <div>
                <label
                  htmlFor="disbursement-ref-no"
                  className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1"
                >
                  E-Wallet Reference No. <span className="text-rose-500">*</span>
                </label>
                <input
                  id="disbursement-ref-no"
                  type="text"
                  placeholder="e.g. GCash Ref # 1234-5678-90"
                  value={disbursementRefNo}
                  onChange={(e) => {
                    setDisbursementRefNo(e.target.value);
                    setActionError(null);
                  }}
                  disabled={isSubmitting}
                  data-testid="disbursement-reference-input"
                  className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 font-mono transition-colors focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>
            )}

            <PaymentDateField
              id="review-disbursement-date"
              label="Loan Start / Disbursement Date"
              value={disbursementDate}
              onChange={(val) => {
                setDisbursementDate(val);
                setActionError(null);
              }}
              error={validatePaymentDate(disbursementDate)}
              testId="review-disbursement-date-input"
            />

            {(baseCreditSummary.paidUpCapital <= 0 || baseCreditSummary.blockReason || application.requestedAmount > baseCreditSummary.availableCredit) && (
              <label className="flex items-start gap-2.5 cursor-pointer select-none rounded-lg border border-amber-200 dark:border-amber-800/80 bg-amber-50/70 dark:bg-amber-950/30 p-2.5">
                <input
                  type="checkbox"
                  checked={bypassShareRequirement}
                  disabled={isSubmitting}
                  onChange={(e) => {
                    setBypassShareRequirement(e.target.checked);
                    setActionError(null);
                  }}
                  data-testid="review-bypass-share-checkbox"
                  className="mt-0.5 h-4 w-4 rounded border-zinc-300 dark:border-zinc-700 text-emerald-600 focus:ring-emerald-500 cursor-pointer"
                />
                <span className="text-xs text-zinc-700 dark:text-zinc-300 leading-snug">
                  <strong className="text-zinc-900 dark:text-zinc-100">
                    Treasurer override: Bypass paid-up share / credit limit check
                  </strong>{' '}
                  for approving or disbursing this application (treasury pool limit still applies).
                </span>
              </label>
            )}
          </div>
        )}

        {/* Review Notes Textarea */}
        <div>
          <label
            htmlFor="review-notes"
            className="block text-xs font-medium text-zinc-700 dark:text-zinc-300 mb-1"
          >
            Treasurer Review Notes
          </label>
          <textarea
            id="review-notes"
            rows={3}
            placeholder={
              isTreasurer && !isFinalized
                ? 'Add notes regarding approval, collateral verification, repayment discussion, or rejection reasoning...'
                : 'No notes provided.'
            }
            value={reviewNotes}
            onChange={(e) => setReviewNotes(e.target.value)}
            disabled={!isTreasurer || isFinalized || isSubmitting}
            className="w-full px-3 py-2 text-sm rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100 transition-colors focus:outline-none focus:ring-2 focus:ring-zinc-950 dark:focus:ring-zinc-300 resize-none disabled:bg-zinc-100 dark:disabled:bg-zinc-900 disabled:text-zinc-500"
            data-testid="review-notes-input"
          />
          {application.reviewedBy && application.reviewedAt && (
            <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
              Last reviewed by {application.reviewedBy} on {formatDate(application.reviewedAt)}
            </p>
          )}
        </div>
      </div>
    </Modal>

    <Modal
      isOpen={Boolean(confirmAction)}
      onClose={() => {
        if (!isSubmitting) setConfirmAction(null);
      }}
      title={
        confirmAction === 'approve'
          ? 'Confirm Loan Approval'
          : confirmAction === 'disburse'
          ? 'Confirm Loan Disbursement'
          : 'Confirm Loan Rejection'
      }
      description="Final confirmation required to avoid accidental approval or release."
      size="sm"
      footer={
        confirmAction ? (
          <div className="flex items-center justify-end gap-2 w-full">
            <Button
              variant="outline"
              size="sm"
              disabled={isSubmitting}
              onClick={() => setConfirmAction(null)}
              data-testid="cancel-loan-approval-confirm-btn"
            >
              Go Back
            </Button>
            <Button
              variant={confirmAction === 'reject' ? 'danger' : 'primary'}
              size="sm"
              isLoading={isSubmitting}
              onClick={handleConfirmAction}
              data-testid="confirm-loan-approval-btn"
              className={
                confirmAction === 'disburse'
                  ? 'bg-emerald-600 hover:bg-emerald-700 active:bg-emerald-800 text-white'
                  : undefined
              }
            >
              {confirmAction === 'approve'
                ? 'Confirm Approval'
                : confirmAction === 'disburse'
                ? 'Confirm Disbursement'
                : 'Confirm Rejection'}
            </Button>
          </div>
        ) : undefined
      }
    >
      {confirmAction && (
        <div className="space-y-4" data-testid="loan-approval-confirm-modal">
          <div
            className={cn(
              'flex items-start gap-2.5 p-3 rounded-xl border text-xs',
              confirmAction === 'reject'
                ? 'bg-rose-50/80 border-rose-200 text-rose-900 dark:bg-rose-950/40 dark:border-rose-800/80 dark:text-rose-200'
                : 'bg-amber-50/80 border-amber-200 text-amber-900 dark:bg-amber-950/40 dark:border-amber-800/80 dark:text-amber-200'
            )}
          >
            {confirmAction === 'reject' ? (
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600 dark:text-rose-400" />
            ) : (
              <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
            )}
            <span>
              {confirmAction === 'approve'
                ? `Please verify the borrower details and amount before approving. Approval marks this application ready for disbursement.`
                : confirmAction === 'disburse'
                ? `Double-check all figures before confirming. This will immediately release ${formatCurrency(application.requestedAmount)} from the treasury pool and create an active loan for ${application.borrowerName}.`
                : `This application for ${application.borrowerName} will be marked rejected and cannot be disbursed.`}
            </span>
          </div>

          <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-800/40 p-3.5 space-y-2 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="text-zinc-500 dark:text-zinc-400">Borrower</span>
              <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                {application.borrowerName}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-zinc-500 dark:text-zinc-400">Requested Principal</span>
              <span className="font-mono text-sm font-bold tabular-nums text-zinc-900 dark:text-zinc-100">
                {formatCurrency(application.requestedAmount)}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-zinc-500 dark:text-zinc-400">
                Monthly Interest ({formatPercent(monthlyRate)})
              </span>
              <span className="font-mono font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
                {formatCurrency(monthlyInterest)} / mo
              </span>
            </div>
            {confirmAction === 'disburse' && (
              <div className="flex items-center justify-between gap-2 pt-2 border-t border-zinc-200/80 dark:border-zinc-700/70">
                <span className="text-zinc-500 dark:text-zinc-400">Disbursement Method</span>
                <span className="font-mono font-semibold text-zinc-900 dark:text-zinc-100">
                  {disbursementMethod === 'e-wallet'
                    ? `E-Wallet (${disbursementRefNo.trim()})`
                    : 'Cash'}
                </span>
              </div>
            )}
            {reviewNotes.trim() && (
              <div className="pt-2 border-t border-zinc-200/80 dark:border-zinc-700/70">
                <span className="text-zinc-500 dark:text-zinc-400 block mb-0.5">Review Notes</span>
                <span className="text-zinc-800 dark:text-zinc-200">{reviewNotes.trim()}</span>
              </div>
            )}
          </div>
        </div>
      )}
    </Modal>
    </>
  );
};
